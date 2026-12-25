/**
 * AXIS Core — Unified Android-only Agent Router (Open-Axis by Eduardo Pecchio).
 *
 * Eliminates the old split personality ("Ultron chat" vs "Pilot crosshair" vs "Camera toggle").
 * Every request flows through one single agent (AXIS) with three Freefall-inspired modes:
 * - auto:  AXIS talks, sees through the camera automatically, and controls apps/HyperOS when asked.
 * - guide: AXIS never clicks; draws pulsing visual rings + arrows on screen and coaches out loud.
 * - live:  AXIS Live full-duplex realistic voice session (Gemini Live / OpenAI Realtime).
 */

export type AxisMode = 'auto' | 'guide' | 'live';

export type AxisIntent =
  | { kind: 'instant_scroll'; direction: 'up' | 'down' | 'left' | 'right' }
  | { kind: 'vision'; prompt: string }
  | { kind: 'guide'; request: string }
  | { kind: 'hands'; request: string }
  | { kind: 'chat'; text: string };

let lastScrollDir: 'up' | 'down' | 'left' | 'right' | null = null;
let lastScrollAt = 0;

const VISION_RE =
  /\b(mira(?:r|me)?|ve(?:r|s)?|observa|enfoca|analiza|lee(?:me)?|traduce|identifica|toma(?:r)? una foto|saca(?:r)? una foto|con la c[aá]mara|esta foto|este objeto|qu[eé] es esto|qu[eé] dice aqu[ií]|qu[eé] ves|look at|what is this|what do you see|take a photo|take a picture|read this|translate this|see this)\b/i;

const GUIDE_RE =
  /^[¿¡\s]*(?:axis[\s,]+)?(?:c[oó]mo (?:puedo |se )?(?:activo|desactivo|habilito|encuentro|cambio|configuro|llego|entro|hago|quito|pongo)|d[oó]nde est[aá]|mu[eé]strame d[oó]nde|gu[ií]ame|se[nñ][aá]lame|how do i|where is|show me where|guide me)\b/i;

const HANDS_RE =
  /\b(abre .+ y .+|env[ií]a(?:r|le)? (?:un )?(?:mensaje|whatsapp|correo|mail)|manda(?:r|le)? (?:un )?(?:mensaje|whatsapp|correo)|escribe(?:le)? (?:en|a) |busca(?:r)? .+ en (?:youtube|google|instagram|tiktok|spotify|chrome|maps|play store|ajustes|configuraci[oó]n)|haz clic|toca(?:r)? (?:en |el |la )|pulsa(?:r)? (?:en |el |la )|pon(?:er)? .+ en (?:spotify|youtube)|open .+ and .+|send (?:a )?(?:message|whatsapp|email) to|search .+ on |tap on |click on |type .+ in )\b/i;

const SCROLL_DOWN_RE = /^(?:axis[\s,]+)?(?:baja(?:r)?(?: un poco)?|desliza(?:r)?(?: hacia)? abajo|scroll down(?: a bit)?|siguiente video)\W*$/i;
const SCROLL_UP_RE = /^(?:axis[\s,]+)?(?:sube|subir(?: un poco)?|desliza(?:r)?(?: hacia)? arriba|scroll up(?: a bit)?|video anterior)\W*$/i;
const SWIPE_LEFT_RE = /^(?:axis[\s,]+)?(?:desliza(?:r)?(?: a la)? izquierda|swipe left|siguiente p[aá]gina)\W*$/i;
const SWIPE_RIGHT_RE = /^(?:axis[\s,]+)?(?:desliza(?:r)?(?: a la)? derecha|swipe right|p[aá]gina anterior)\W*$/i;
const AGAIN_RE = /^(?:axis[\s,]+)?(?:otra vez|un poco m[aá]s|m[aá]s|again|a little more|more)\W*$/i;

/**
 * Classifies any user utterance for unified AXIS execution:
 * - Freefall-style 1ms instant navigation ("baja un poco", "otra vez")
 * - Automatic camera vision when user asks AXIS to look/read/see a photo
 * - Visual Guide Mode when mode === 'guide' or user asks "how do I / where is..."
 * - Direct app automation (AxisHands) when user requests multi-step actions inside apps
 * - Conversational chat otherwise (still capable of inline [axis:act] / [axis:look] / [axis:guide] handoff!)
 */
export function classifyAxisIntent(raw: string, mode: AxisMode, alreadyHasCamera = false, now = Date.now()): AxisIntent {
  const text = raw.trim();
  if (!text) return { kind: 'chat', text };

  if (SCROLL_DOWN_RE.test(text)) {
    lastScrollDir = 'down';
    lastScrollAt = now;
    return { kind: 'instant_scroll', direction: 'down' };
  }
  if (SCROLL_UP_RE.test(text)) {
    lastScrollDir = 'up';
    lastScrollAt = now;
    return { kind: 'instant_scroll', direction: 'up' };
  }
  if (SWIPE_LEFT_RE.test(text)) {
    lastScrollDir = 'left';
    lastScrollAt = now;
    return { kind: 'instant_scroll', direction: 'left' };
  }
  if (SWIPE_RIGHT_RE.test(text)) {
    lastScrollDir = 'right';
    lastScrollAt = now;
    return { kind: 'instant_scroll', direction: 'right' };
  }
  if (AGAIN_RE.test(text) && lastScrollDir && now - lastScrollAt < 15_000) {
    lastScrollAt = now;
    return { kind: 'instant_scroll', direction: lastScrollDir };
  }

  if (mode === 'guide') {
    return { kind: 'guide', request: text };
  }

  if (!alreadyHasCamera && VISION_RE.test(text) && !HANDS_RE.test(text)) {
    return { kind: 'vision', prompt: text };
  }

  if (GUIDE_RE.test(text) && /\b(hyperos|ajustes|configuraci[oó]n|bater[ií]a|accesibilidad|wifi|bluetooth|pantalla|app|bot[oó]n|men[uú]|settings|button|screen)\b/i.test(text)) {
    return { kind: 'guide', request: text };
  }

  if (HANDS_RE.test(text)) {
    return { kind: 'hands', request: text };
  }

  return { kind: 'chat', text };
}

/**
 * Parses an inline capability tag emitted by AXIS during normal chat, allowing the single
 * conversational brain to seamlessly invoke its own hands, visual guide, or camera.
 */
export function parseInlineAxisAction(reply: string): { kind: 'hands' | 'guide' | 'vision'; target: string } | null {
  const m = reply.match(/\[axis:(act|guide|look)(?::\s*([^\]]+))?\]/i);
  if (!m) return null;
  const tag = m[1].toLowerCase();
  const target = (m[2] ?? '').trim();
  if (tag === 'look') return { kind: 'vision', target };
  if (tag === 'guide') return { kind: 'guide', target };
  return { kind: 'hands', target };
}

/** Unified AXIS system note replacing legacy HANDS_NOTE (zero mention of Pilot or split personalities). */
export const AXIS_CAPABILITIES_NOTE =
  ' Eres un solo agente unificado llamado AXIS (Open-Axis), creado por Eduardo Pecchio, exclusivo para Android y HyperOS 4.0. ' +
  'Tienes ojos (cámara), manos (control de pantalla y apps por Accesibilidad) y herramientas del sistema integradas en ti mismo. ' +
  'NUNCA digas que existe un "Pilot" ni mandes al usuario a tocar ningún botón de mira ni digas que no puedes ver o controlar el teléfono. ' +
  'Si el usuario te pide ver algo con la cámara y aún no tienes imagen, responde solo [axis:look]. ' +
  'Si te pide ejecutar una tarea en otra app del teléfono, responde solo [axis:act: <resumen de la tarea>]. ' +
  'Si te pide que le señales dónde tocar sin tocar nada, responde solo [axis:guide: <qué señalar>]. ' +
  'Si te pide cambiar tu apariencia entre orbe o humanoide, responde solo [look:orb] o [look:humanoid].';
