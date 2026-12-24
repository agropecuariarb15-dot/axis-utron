/**
 * Modern AI Voice Library for Axis Utron (native sentence-level streaming flow).
 * Combines authentic Ultron metallic DSP, modern Axis Studio Natural AI voices,
 * optional OpenAI Neural 24kHz PCM streaming (auto-enabled when an OpenAI key is saved),
 * and full selection of installed Google/Android HD Neural device voices.
 */

export type AiVoiceProfileId =
  | 'ultron_neural'
  | 'ultron_prime'
  | 'axis_natural'
  | 'nova_natural'
  | 'orion_pro'
  | 'aria_fluid'
  | 'jarvis_studio'
  | 'clean_device';

export type AiVoiceProfile = {
  id: AiVoiceProfileId;
  name: string;
  tag: string;
  descEs: string;
  descEn: string;
  male: boolean;
  dspMode: 'ultron' | 'axis_studio' | 'clean';
  ultronFx: number;
  pitch: number;
  rateScale: number;
  /** Mapped OpenAI neural voice used automatically when user has an OpenAI key and enables Cloud HD AI voice. */
  openAiVoice: 'onyx' | 'ash' | 'echo' | 'nova' | 'coral' | 'sage' | 'alloy' | 'shimmer';
};

export const AI_VOICE_LIBRARY: readonly AiVoiceProfile[] = [
  {
    id: 'ultron_neural',
    name: 'Ultron Neural',
    tag: 'Firma metálica · IA',
    descEs: 'Voz grave masculina con resonancia metálica Ultron (118 Hz + sub-bajo + doble capa).',
    descEn: 'Deep male voice with authentic Ultron metallic DSP (118 Hz comb + sub-bass + chorus).',
    male: true,
    dspMode: 'ultron',
    ultronFx: 1.0,
    pitch: 0.78,
    rateScale: 0.96,
    openAiVoice: 'onyx',
  },
  {
    id: 'ultron_prime',
    name: 'Ultron Prime',
    tag: 'Metal pesado · Cine',
    descEs: 'Efecto robótico cinematográfico intenso con máxima profundidad metálica.',
    descEn: 'Heavy cinematic metallic resonance with deep chest harmonics.',
    male: true,
    dspMode: 'ultron',
    ultronFx: 1.6,
    pitch: 0.72,
    rateScale: 0.92,
    openAiVoice: 'onyx',
  },
  {
    id: 'axis_natural',
    name: 'Axis Neural',
    tag: 'Natural moderna · M',
    descEs: 'Voz masculina moderna ultra natural con calidez de estudio y flujo conversacional IA.',
    descEn: 'Modern warm natural male AI voice with studio vocal polish and smooth flow.',
    male: true,
    dspMode: 'axis_studio',
    ultronFx: 0,
    pitch: 0.96,
    rateScale: 1.02,
    openAiVoice: 'ash',
  },
  {
    id: 'nova_natural',
    name: 'Nova Neural',
    tag: 'Natural moderna · F',
    descEs: 'Voz femenina cálida, expresiva y moderna diseñada para asistentes IA de nueva generación.',
    descEn: 'Warm, expressive modern female AI voice tuned for conversational assistants.',
    male: false,
    dspMode: 'axis_studio',
    ultronFx: 0,
    pitch: 1.02,
    rateScale: 1.02,
    openAiVoice: 'nova',
  },
  {
    id: 'orion_pro',
    name: 'Orion Pro',
    tag: 'Ejecutiva ágil · M',
    descEs: 'Tono masculino claro, ágil y preciso para respuestas rápidas de sistema.',
    descEn: 'Crisp, agile male AI voice built for fast technical and system responses.',
    male: true,
    dspMode: 'axis_studio',
    ultronFx: 0,
    pitch: 1.0,
    rateScale: 1.08,
    openAiVoice: 'echo',
  },
  {
    id: 'aria_fluid',
    name: 'Aria Fluid',
    tag: 'Expresiva fluida · F',
    descEs: 'Cadencia femenina natural muy fluida, ideal para diálogos largos y lectura.',
    descEn: 'Fluid, expressive natural female cadence ideal for longer answers and briefings.',
    male: false,
    dspMode: 'axis_studio',
    ultronFx: 0,
    pitch: 1.05,
    rateScale: 1.05,
    openAiVoice: 'coral',
  },
  {
    id: 'jarvis_studio',
    name: 'Sentinel Calm',
    tag: 'Táctica serena · M',
    descEs: 'Voz masculina serena y autoritaria con toque metálico sutil de alta precisión.',
    descEn: 'Calm authoritative male voice with subtle tactical metallic harmonic.',
    male: true,
    dspMode: 'ultron',
    ultronFx: 0.45,
    pitch: 0.88,
    rateScale: 1.0,
    openAiVoice: 'sage',
  },
  {
    id: 'clean_device',
    name: 'Nativa Ultra Rápida',
    tag: 'Latencia cero · Local',
    descEs: 'Voz directa del motor neuronal de Google/Android sin postprocesado para respuesta instantánea.',
    descEn: 'Direct Android/Google neural TTS with zero post-processing latency.',
    male: true,
    dspMode: 'clean',
    ultronFx: 0,
    pitch: 1.0,
    rateScale: 1.0,
    openAiVoice: 'alloy',
  },
];

export function resolveVoiceProfile(id?: string, fallbackEngine?: string, fallbackFx?: number, fallbackMale = true): AiVoiceProfile {
  const hit = AI_VOICE_LIBRARY.find((v) => v.id === id);
  if (hit) return hit;
  if (fallbackEngine === 'browser') {
    return AI_VOICE_LIBRARY.find((v) => v.id === (fallbackMale ? 'axis_natural' : 'nova_natural'))!;
  }
  if (typeof fallbackFx === 'number' && fallbackFx >= 1.4) {
    return AI_VOICE_LIBRARY.find((v) => v.id === 'ultron_prime')!;
  }
  if (typeof fallbackFx === 'number' && fallbackFx === 0) {
    return AI_VOICE_LIBRARY.find((v) => v.id === (fallbackMale ? 'axis_natural' : 'nova_natural'))!;
  }
  return AI_VOICE_LIBRARY[0]; // ultron_neural
}
