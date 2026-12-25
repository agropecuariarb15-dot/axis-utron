/**
 * Instant phone & Android System Agent commands, understood here without an AI: they work at once,
 * offline and with no key (English + Spanish). Each pattern must cover the whole sentence;
 * anything longer goes to the AI or to Pilot.
 * CommandPlugin.kt and SystemAgentPlugin.kt execute them on Android / Xiaomi HyperOS 4.0.
 */
import { invoke } from '@tauri-apps/api/core';
import { openHyperOsSetting, systemControl, type HyperOsTarget } from './systemAgent';

export type Command = { action: string; text?: string; number?: number; hour?: number; minute?: number; lang?: string };

/** "7", "7:30 am", "19:05", "noon": the next time the clock shows that. */
export function nextClock(text: string, now: Date, morning = false): Date | null {
  const t = text.trim().toLowerCase().replace(/\./g, '').replace(/\s*o'?clock/, '');
  let h: number, mi = 0, half = '';
  if (t === 'noon' || t === 'midnight' || t === 'mediodía' || t === 'mediodia' || t === 'medianoche') {
    h = t === 'noon' || t.startsWith('mediod') ? 12 : 0;
  } else {
    const m = t.match(/^(\d{1,2})(?:[: ](\d{2}))?\s*(am|pm)?$/);
    if (!m) return null;
    h = Number(m[1]);
    mi = Number(m[2] ?? 0);
    half = m[3] ?? '';
    if (h > 23 || mi > 59 || (half && (h < 1 || h > 12))) return null;
    if (half) h = (h % 12) + (half === 'pm' ? 12 : 0);
  }
  const at = new Date(now);
  at.setHours(h, mi, 0, 0);
  // A bare "7" may mean the evening, whichever comes first; "wake me at 7" never does.
  const vague = !half && h >= 1 && h <= 12 && t !== 'noon' && !t.startsWith('mediod') && !morning;
  while (at <= now) at.setTime(at.getTime() + (vague ? 12 : 24) * 3600_000);
  return at;
}

const UNIT: Record<string, number> = { s: 1, m: 60, h: 3600 };
const WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30,
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cinco: 5, diez: 10, quince: 15, veinte: 20, treinta: 30,
};
const SPAN = String.raw`(\d{1,4}|an?|one|two|three|five|ten|fifteen|twenty|thirty|una?|uno|dos|tres|cinco|diez|quince|veinte|treinta)\s*-?\s*(seconds?|secs?|segundos?|segs?|minutes?|mins?|minutos?|hours?|hrs?|horas?)`;
const seconds = (n: string, unit: string) => (WORDS[n.toLowerCase()] ?? Number(n)) * UNIT[unit[0].toLowerCase()];
const CLOCK = String.raw`([\d:. ]+(?:[ap]\.?m\.?)?|noon|midnight|mediod[ií]a|medianoche)`;
const NAME = String.raw`([\p{L}\p{M}\p{N} .'&+-]{1,40}?)(?: app)?`;
const PIECE = String.raw`(?:(?:the|this|my|la|el|esta|mi) )?(?:song|track|music|video|playback|audio|canci[oó]n|m[uú]sica|reproducci[oó]n)`;

const alarm = (at: Date | null, text = ''): Command | null =>
  at && { action: 'alarm', hour: at.getHours(), minute: at.getMinutes(), text: text.trim() };
// A reminder is an alarm or timer with your words on it: the clock app rings on time, also after a restart.
// ponytail: so it reaches 24 hours ahead; later days need the calendar.
const DAY = 24 * 3600_000;
const remindIn = (what: string, s: number): Command => (s >= 1 && s * 1000 <= DAY ? { action: 'remindin', number: s, text: what.trim() } : { action: 'toofar' });
function remindAt(what: string, clock: string, tomorrow: boolean, now: Date): Command | null {
  // "tomorrow at 9" is its morning; read it from midnight.
  const from = tomorrow ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, -1) : now;
  const at = nextClock(clock, from, tomorrow);
  if (!at) return null;
  return at.getTime() - now.getTime() > DAY ? { action: 'toofar' } : { action: 'remindat', hour: at.getHours(), minute: at.getMinutes(), text: what.trim() };
}
const torch = (how: string): Command => ({ action: 'torch', number: /on|enable|enciende|encender|prende|prender|activa|activar/i.test(how) ? 1 : 0 });
const LIGHT = String.raw`(?:the |my |la |el )?(?:flash ?light|torch(?: ?light)?|linterna|flash)`;

/** Android settings pages, by what people call them (EN + ES). CommandPlugin.kt has the same names. */
const PAGES: Record<string, string> = {
  '': 'main', phone: 'main', sistema: 'main', generales: 'main',
  wifi: 'wifi', 'wi-fi': 'wifi', bluetooth: 'bluetooth',
  display: 'display', screen: 'display', pantalla: 'display',
  sound: 'sound', volume: 'sound', sonido: 'sound', volumen: 'sound',
  battery: 'battery', bateria: 'battery', 'batería': 'battery',
  storage: 'storage', almacenamiento: 'storage', memoria: 'storage',
  apps: 'apps', app: 'apps', aplicaciones: 'apps',
  location: 'location', ubicacion: 'location', 'ubicación': 'location', gps: 'location',
  notification: 'notifications', notifications: 'notifications', notificaciones: 'notifications',
  accessibility: 'accessibility', accesibilidad: 'accessibility',
  developer: 'developer', desarrollador: 'developer',
  security: 'security', seguridad: 'security',
  network: 'network', red: 'network', redes: 'network',
  nfc: 'nfc', dnd: 'dnd', about: 'about',
};

const HYPEROS_SHORTCUTS: Record<string, HyperOsTarget> = {
  autostart: 'autostart',
  'auto start': 'autostart',
  'inicio automatico': 'autostart',
  'inicio automático': 'autostart',
  'hyperos permissions': 'hyperos_permissions',
  'otros permisos': 'hyperos_permissions',
  'permisos hyperos': 'hyperos_permissions',
  'battery optimization': 'battery_saver',
  'optimizacion de bateria': 'battery_saver',
  'optimización de batería': 'battery_saver',
  'ahorro de bateria hyperos': 'hyperos_battery',
  'ahorro de batería hyperos': 'hyperos_battery',
  'game turbo': 'game_turbo',
  'cleaner': 'cleaner',
  'limpiador': 'cleaner',
  'seguridad hyperos': 'security',
  'hyperos security': 'security',
  'default assistant': 'default_assistant',
  'asistente predeterminado': 'default_assistant',
  'panel wifi': 'wifi_panel',
  'wifi panel': 'wifi_panel',
  'panel de internet': 'internet_panel',
  'internet panel': 'internet_panel',
  'panel de volumen': 'volume_panel',
  'volume panel': 'volume_panel',
  'restricted settings': 'app_info',
  'ajustes restringidos': 'app_info',
};

type Rule = [string, (m: RegExpMatchArray, now: Date) => Command | null];
const RULES: Rule[] = [
  // ---- Personal Android System Agent & Xiaomi HyperOS 4.0 commands (EN + ES) ----
  [
    '(?:system|device|phone) (?:status|diagnostics?|health|info|report)|(?:estado|diagn[oó]stico|resumen|salud|info)(?: del)? (?:sistema|tel[eé]fono|celular|dispositivo|poco|hyperos)|c[oó]mo est[aá] (?:mi |el )?(?:sistema|tel[eé]fono|celular|poco)|(?:cu[aá]nta )?(?:memoria )?ram(?: libre| tengo)?|(?:cu[aá]nto )?almacenamiento(?: libre| tengo)?|check (?:ram|storage|system)',
    (m) => ({ action: 'sys_summary', lang: /[áéíóúñ]|estado|diagn|sistema|tel|celular|poco|cu[aá]nt|almacenamiento|memoria/i.test(m[0]) ? 'es' : 'en' }),
  ],
  [
    '(?:set (?:the |my )?|put (?:the |my )?)?(?:screen )?brightness (?:to |at )?(\\d{1,3})\\s*(?:%|percent)?|(?:pon|ajusta|cambia|sube|baja)(?: el)? brillo(?: de(?: la)? pantalla)?(?: al| a)? (\\d{1,3})\\s*(?:%|por ciento)?|brillo(?: al| a)? (\\d{1,3})\\s*(?:%|por ciento)?',
    (m) => {
      const n = Number(m[1] ?? m[2] ?? m[3]);
      return n <= 100 ? { action: 'sys_brightness', number: n, lang: /brillo/i.test(m[0]) ? 'es' : 'en' } : null;
    },
  ],
  [
    '(?:enable |turn on |set )?auto(?:matic)? brightness|(?:activa|activar|pon|poner)(?: el)? brillo autom[aá]tico|brillo autom[aá]tico',
    (m) => ({ action: 'sys_brightness_auto', lang: /brillo/i.test(m[0]) ? 'es' : 'en' }),
  ],
  [
    '(?:enable |turn on |switch to |set )?(silent|vibrate|normal) mode|(?:pon|poner|activa|activar|cambia a)(?: el)? modo (silencio|vibraci[oó]n|vibrar|normal|sonido)|modo (silencio|vibraci[oó]n|vibrar|normal)',
    (m) => {
      const raw = (m[1] ?? m[2] ?? m[3] ?? 'normal').toLowerCase();
      const mode = raw.startsWith('sil') ? 'silent' : raw.startsWith('vib') ? 'vibrate' : 'normal';
      return { action: 'sys_ringer', text: mode, lang: /modo|silencio|vibr/i.test(m[0]) ? 'es' : 'en' };
    },
  ],
  [
    '(?:(turn on|enable|turn off|disable|toggle) )?(?:do not disturb|dnd)|(?:(activa|activar|enciende|desactiva|desactivar|apaga|pon|quita)(?: el)? )?(?:modo )?no molestar',
    (m) => {
      const verb = (m[1] ?? m[2] ?? '').toLowerCase();
      const val = /off|disable|desact|apaga|quita/.test(verb) ? 'off' : /on|enable|activa|enciende|pon/.test(verb) ? 'on' : 'toggle';
      return { action: 'sys_dnd', text: val, lang: /molestar|activa|desact|pon|quita/i.test(m[0]) ? 'es' : 'en' };
    },
  ],
  [
    '(?:take (?:a )?)?screenshot|(?:toma(?:r)? |haz(?:me)? |hacer )?(?:una )?captura(?: de pantalla)?',
    (m) => ({ action: 'sys_global', text: 'screenshot', lang: /captura/i.test(m[0]) ? 'es' : 'en' }),
  ],
  [
    'lock (?:the |my )?(?:screen|phone|device)|bloquea(?:r)?(?: la pantalla| el tel[eé]fono| el celular)?',
    (m) => ({ action: 'sys_global', text: 'lock', lang: /bloquea/i.test(m[0]) ? 'es' : 'en' }),
  ],
  [
    '(?:open |show )?(?:quick settings|control center)|(?:abre|abrir|muestra)(?: el)? (?:centro de control|ajustes r[aá]pidos)',
    (m) => ({ action: 'sys_global', text: 'quick_settings', lang: /centro|ajustes|abre/i.test(m[0]) ? 'es' : 'en' }),
  ],
  [
    '(?:open |show )?(?:recent apps|recents)|(?:abre|abrir|muestra)(?: las)? (?:apps |aplicaciones )?recientes',
    (m) => ({ action: 'sys_global', text: 'recents', lang: /recientes|abre/i.test(m[0]) ? 'es' : 'en' }),
  ],
  [
    '(?:open |show )?(?:power menu|power dialog)|(?:abre|abrir)(?: el)? men[uú] de apagado',
    (m) => ({ action: 'sys_global', text: 'power_dialog', lang: /men[uú]|apagado|abre/i.test(m[0]) ? 'es' : 'en' }),
  ],
  [
    '(?:what(?:\'?s| is) on my screen|read (?:my |the )?screen)|(?:qu[eé] hay en mi pantalla|lee(?:r)?(?: mi| la)? pantalla)',
    (m) => ({ action: 'sys_read_screen', lang: /pantalla|lee/i.test(m[0]) ? 'es' : 'en' }),
  ],
  [
    '(?:read|show|what(?:\'?s| is) in)(?: my| the)? clipboard|(?:lee(?:r)?|muestra|qu[eé] hay en)(?: mi| el)? portapapeles',
    (m) => ({ action: 'sys_clipboard', lang: /portapapeles|lee/i.test(m[0]) ? 'es' : 'en' }),
  ],
  [
    '(?:read|check|show)(?: my)? notifications|what notifications do i have|(?:lee(?:r)?|revisa(?:r)?|muestra|qu[eé])(?: mis| las)? notificaciones(?: tengo)?',
    (m) => ({ action: 'sys_notif_read', lang: /notificaciones|lee|revisa|qu[eé]/i.test(m[0]) ? 'es' : 'en' }),
  ],
  [
    '(?:clear|dismiss|delete)(?: all)?(?: my)? notifications|(?:borra(?:r)?|limpia(?:r)?|elimina(?:r)?)(?: todas)?(?: mis| las)? notificaciones',
    (m) => ({ action: 'sys_notif_clear', lang: /notificaciones|borra|limpia|elimina/i.test(m[0]) ? 'es' : 'en' }),
  ],
  [
    '(?:start|enable|activate|stop|disable) (?:the )?(?:background agent|agent service|axis agent)|(?:activa|activar|inicia|iniciar|det[eé]n|detener|apaga|apagar|desactiva)(?: el)? agente(?: axis)?(?: en segundo plano)?',
    (m) => ({
      action: 'sys_agent_bg',
      text: /stop|disable|det[eé]n|detener|apaga|desactiva/i.test(m[0]) ? 'stop' : 'start',
      lang: /agente|activa|inicia|det|apaga/i.test(m[0]) ? 'es' : 'en',
    }),
  ],
  [
    '(?:open|show|go to|abre|abrir|ir a) (?:the |my |el |la |los )?(autostart|auto start|inicio autom[aá]tico|hyperos permissions|otros permisos|permisos hyperos|battery optimization|optimizaci[oó]n de bater[ií]a|ahorro de bater[ií]a hyperos|game turbo|cleaner|limpiador|seguridad hyperos|hyperos security|default assistant|asistente predeterminado|panel wifi|wifi panel|panel de internet|internet panel|panel de volumen|volume panel|restricted settings|ajustes restringidos)',
    (m) => {
      const key = m[1].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const exact = HYPEROS_SHORTCUTS[m[1].toLowerCase()] ?? HYPEROS_SHORTCUTS[key];
      return exact ? { action: 'sys_hyperos', text: exact } : null;
    },
  ],

  // ---- Instant media, volume, flashlight, alarms, timers, reminders, settings, apps (EN + ES) ----
  [`(?:pause|stop|halt|pausa|pausar|det[eé]n)(?: playing)? ${PIECE}|pause|stop playing|pausa|pausar`, () => ({ action: 'pause' })],
  [`(?:resume|continue|unpause|reanuda|reanudar|reproduce|reproducir)(?: playing)? ${PIECE}|play (?:some |the |my )?music|pon(?:er)? m[uú]sica`, () => ({ action: 'play' })],
  ['(?:(?:play|skip to|go to) )?(?:the )?next (?:song|track|video)|skip (?:this |the )?(?:song|track|video)|(?:siguiente|pr[oó]xima) (?:canci[oó]n|pista|video)|pasa(?:r)?(?: de)? canci[oó]n', () => ({ action: 'next' })],
  ['(?:(?:play|go (?:back )?to) )?(?:the )?(?:previous|last) (?:song|track|video)|(?:canci[oó]n|pista|video) anterior|anterior canci[oó]n', () => ({ action: 'previous' })],
  ['(?:turn )?(?:the )?volume (up|down)|turn (up|down) (?:the )?volume|(?:make it |play it )?(louder|quieter)|(sube|subir|baja|bajar)(?: el)? volumen', (m) => ({ action: /up|louder|sub/i.test(m[1] ?? m[2] ?? m[3] ?? m[4]) ? 'louder' : 'quieter' })],
  ['(?:set (?:the |my )?|turn (?:the |my )?|pon(?:er)?(?: el)? |ajusta(?:r)?(?: el)? )?volum(?:e|en) (?:to |at |al |a )?(\\d{1,3})\\s*(?:%|percent|por ciento)?', (m) => (Number(m[1]) <= 100 ? { action: 'volume', number: Number(m[1]) } : null)],
  ['mute(?: (?:the )?(?:sound|volume|music|phone))?|silencia(?:r)?(?: el)?(?: sonido| volumen| m[uú]sica| tel[eé]fono)?', () => ({ action: 'volume', number: 0 })],
  [`(?:turn|switch) (on|off) ${LIGHT}|(enable|disable) ${LIGHT}|(?:turn |switch )?${LIGHT} (on|off)|(enciende|encender|prende|prender|activa|activar|apaga|apagar|desactiva|desactivar) ${LIGHT}`, (m) => torch(m[1] ?? m[2] ?? m[3] ?? m[4])],
  [`(?:set|create|make|pon|poner|crea|crear|programa|programar) (?:an |my |una |mi )?alarm(?:a)? (?:for |at |a las |para las |a la )?${CLOCK}(?: (?:called|named|for|to|llamada|para) (.{1,60}))?`, (m, now) => alarm(nextClock(m[1], now), m[2])],
  [`(?:wake me(?: up)? at|despi[eé]rtame a las?) ${CLOCK}`, (m, now) => alarm(nextClock(m[1], now, true), 'Wake up')],
  [
    `(?:(?:set|start|pon|poner|inicia|iniciar) (?:a |an |un )?)?(?:(?:timer|temporizador) (?:for |of |de |por )?${SPAN}|${SPAN} (?:timer|temporizador))`,
    (m) => {
      const s = seconds(m[1] ?? m[3], m[2] ?? m[4]);
      return s >= 1 && s <= 86400 ? { action: 'timer', number: s } : null;
    },
  ],
  [`remind me (?:in|after) ${SPAN} (?:to|about|that) (.{2,100})`, (m) => remindIn(m[3], seconds(m[1], m[2]))],
  [`remind me (?:to|about|that) (.{2,100}?) (?:in|after) ${SPAN}`, (m) => remindIn(m[1], seconds(m[2], m[3]))],
  [`recu[eé]rdame en ${SPAN} (?:que )?(.{2,100})`, (m) => remindIn(m[3], seconds(m[1], m[2]))],
  [`remind me (tomorrow )?at ${CLOCK}( tomorrow)? (?:to|about|that) (.{2,100})`, (m, now) => remindAt(m[4], m[2], !!(m[1] || m[3]), now)],
  [`remind me (tomorrow )?(?:to|about|that) (.{2,100}?)( tomorrow)? at ${CLOCK}( tomorrow)?`, (m, now) => remindAt(m[2], m[4], !!(m[1] || m[3] || m[5]), now)],
  [`recu[eé]rdame (ma[ñn]ana )?a las? ${CLOCK}( ma[ñn]ana)? (?:que )?(.{2,100})`, (m, now) => remindAt(m[4], m[2], !!(m[1] || m[3]), now)],
  ["what(?:'?s| is) (?:my |the )?battery(?: level| status| percentage)?|how much battery (?:do i have|is left)(?: left)?|(?:my )?battery (?:level|status|percentage)|(?:cu[aá]nta )?bater[ií]a(?: tengo| queda| me queda)?|nivel de bater[ií]a", () => ({ action: 'battery' })],
  ['(?:open|show|go to) (?:the |my )?(?:([\\p{L}-]+) )?settings', (m) => {
    const page = PAGES[(m[1] ?? '').toLowerCase()];
    return page ? { action: 'settings', text: page } : null;
  }],
  ['(?:abre|abrir|muestra|ir a) (?:los |mis )?(?:ajustes|configuraci[oó]n)(?: de(?: la| el| las| los)? ([\\p{L}-]+))?', (m) => {
    const page = PAGES[(m[1] ?? '').toLowerCase()];
    return page ? { action: 'settings', text: page } : null;
  }],
  // A number only: names need the contacts permission, which comes later.
  ['(?:call|dial|phone|llama(?:r)?(?: al| a)?|marca(?:r)?) (\\+?[\\d ()-]{3,20})', (m) => ({ action: 'call', text: m[1].replace(/[^\d+]/g, '') })],
  ['play (?!(?:me |a |an |the |some |any |my )*(?:games?|quiz|chess|cards|trivia|music|songs?|videos?|something|anything|along|with|it|that|this|them|one|store)$)(?!.*\\b(?:game|quiz|chess|with me|and then)\\b)(.{2,80})', (m) => {
    const what = m[1].replace(/^(?:me )?(?:(?:a|the|this|some) )?(?:(?:song|track|video)s? (?:called|named|of|by) )?/i, '').trim();
    const on = what.match(/^(.{2,}) (?:on|in|with) (youtube|spotify)$/i);
    return what.split(/\s+/).length > 10 ? null : { action: 'playthis', text: on ? on[1] : what };
  }],
  // Last, and only when the phone really has such an app: "open the door" goes to the AI.
  [`(?:open|launch|start|abre|abrir|inicia|iniciar|lanza|lanzar) (?:the |my |la app(?: de)? |el |la |mi )?${NAME}`, (m) => ({ action: 'open', text: m[1].trim() })],
];

// Not \W: that also strips Hindi letters and vowel signs.
const FILLER = /^[^\p{L}\p{M}\p{N}+]*((hey|ok|okay|oye|hola)\s+)?((?:axis|ultron)[\s,.!]+)?((please|can you|could you|por favor|puedes)\s+)*|([\s,]+(please|por favor|axis|ultron|sir|se[ñn]or))*[^\p{L}\p{M}\p{N}%]*$/giu;
const ON_PHONE = /\s+(?:(?:on|in) (?:my |the |this )?(?:phone|mobile)|en (?:mi |el |este )?(?:tel[eé]fono|celular|m[oó]vil|poco))$/i;

/** The command *said* is, or null when it is for the AI. *linked*: the PC does these, unless you say "on my phone". */
export function parseCommand(said: string, linked = false, now = new Date()): Command | null {
  const words = said.trim().replace(FILLER, '');
  if (linked && !ON_PHONE.test(words)) return null;
  const text = words.replace(ON_PHONE, '').trim();
  for (const [pattern, act] of RULES) {
    const m = text.match(new RegExp(`^(?:${pattern})$`, 'iu'));
    const command = m && act(m, now);
    if (command) return command;
  }
  return null;
}

/** Does it. What Ultron says, or null when the phone can't (no such app): then the AI gets the sentence. */
export async function runCommand(c: Command): Promise<string | null> {
  if (c.action === 'toofar') return 'I can set reminders up to 24 hours ahead for now.';
  const lang = c.lang ?? 'es';
  if (c.action === 'sys_summary') return (await systemControl('speak_summary', { lang }))?.said ?? null;
  if (c.action === 'sys_brightness') return (await systemControl('brightness', { number: c.number, lang }))?.said ?? null;
  if (c.action === 'sys_brightness_auto') return (await systemControl('brightness', { value: 'auto', lang }))?.said ?? null;
  if (c.action === 'sys_ringer') return (await systemControl('ringer', { value: c.text, lang }))?.said ?? null;
  if (c.action === 'sys_dnd') return (await systemControl('dnd', { value: c.text, lang }))?.said ?? null;
  if (c.action === 'sys_global') return (await systemControl('global_action', { value: c.text, lang }))?.said ?? null;
  if (c.action === 'sys_read_screen') {
    const r = await systemControl('read_screen', { lang });
    if (!r) return null;
    return r.ok && r.data ? r.data.slice(0, 420) : r.said;
  }
  if (c.action === 'sys_clipboard') return (await systemControl('clipboard_get', { lang }))?.said ?? null;
  if (c.action === 'sys_notif_read') return (await systemControl('notifications_summary', { lang }))?.said ?? null;
  if (c.action === 'sys_notif_clear') return (await systemControl('dismiss_all_notifications', { lang }))?.said ?? null;
  if (c.action === 'sys_agent_bg') return (await systemControl('background_agent', { value: c.text, lang }))?.said ?? null;
  if (c.action === 'sys_hyperos' && c.text) return (await openHyperOsSetting(c.text as HyperOsTarget))?.said ?? null;
  return invoke<{ said?: string }>('plugin:ultroncommand|run', c).then((r) => r.said || null, () => null);
}
