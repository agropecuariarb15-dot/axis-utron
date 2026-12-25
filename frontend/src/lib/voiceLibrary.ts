/**
 * Modern AI Voice Library for AXIS (Open-Axis · Android).
 * Combines natural studio-grade AI voices, AXIS resonant DSP, direct OpenAI 24 kHz PCM streaming,
 * Google Gemini Live realistic voices, and installed Android/Google HD Neural device voices.
 */

export type AiVoiceProfileId =
  | 'axis_natural'
  | 'axis_neural'
  | 'axis_prime'
  | 'nova_natural'
  | 'orion_pro'
  | 'aria_fluid'
  | 'sentinel_calm'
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
  openAiVoice: 'onyx' | 'ash' | 'echo' | 'nova' | 'coral' | 'sage' | 'alloy' | 'shimmer';
  geminiVoice: 'Charon' | 'Fenrir' | 'Puck' | 'Aoede' | 'Kore' | 'Orus';
};

export const AI_VOICE_LIBRARY: readonly AiVoiceProfile[] = [
  {
    id: 'axis_natural',
    name: 'AXIS Natural',
    tag: 'Realista moderna · M',
    descEs: 'Voz masculina moderna ultra natural con calidez de estudio y flujo conversacional IA.',
    descEn: 'Modern warm natural male AI voice with studio vocal polish and smooth flow.',
    male: true,
    dspMode: 'axis_studio',
    ultronFx: 0,
    pitch: 0.96,
    rateScale: 1.02,
    openAiVoice: 'ash',
    geminiVoice: 'Charon',
  },
  {
    id: 'axis_neural',
    name: 'AXIS Neural',
    tag: 'Resonancia profunda · IA',
    descEs: 'Voz grave masculina con firma sintética profunda (118 Hz + sub-bajo + doble capa).',
    descEn: 'Deep male AI voice with signature resonant harmonic DSP (118 Hz + sub-bass + chorus).',
    male: true,
    dspMode: 'ultron',
    ultronFx: 1.0,
    pitch: 0.78,
    rateScale: 0.96,
    openAiVoice: 'onyx',
    geminiVoice: 'Fenrir',
  },
  {
    id: 'axis_prime',
    name: 'AXIS Prime',
    tag: 'Metal cinematográfico',
    descEs: 'Resonancia sintética intensa con máxima profundidad de cine.',
    descEn: 'Heavy cinematic synthetic resonance with deep chest harmonics.',
    male: true,
    dspMode: 'ultron',
    ultronFx: 1.6,
    pitch: 0.72,
    rateScale: 0.92,
    openAiVoice: 'onyx',
    geminiVoice: 'Fenrir',
  },
  {
    id: 'nova_natural',
    name: 'Nova Neural',
    tag: 'Realista moderna · F',
    descEs: 'Voz femenina cálida, expresiva y moderna diseñada para asistentes IA de nueva generación.',
    descEn: 'Warm, expressive modern female AI voice tuned for conversational assistants.',
    male: false,
    dspMode: 'axis_studio',
    ultronFx: 0,
    pitch: 1.02,
    rateScale: 1.02,
    openAiVoice: 'nova',
    geminiVoice: 'Aoede',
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
    geminiVoice: 'Orus',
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
    geminiVoice: 'Kore',
  },
  {
    id: 'sentinel_calm',
    name: 'Sentinel Calm',
    tag: 'Táctica serena · M',
    descEs: 'Voz masculina serena y autoritaria con armónico sutil de alta precisión.',
    descEn: 'Calm authoritative male voice with subtle tactical harmonic.',
    male: true,
    dspMode: 'ultron',
    ultronFx: 0.45,
    pitch: 0.88,
    rateScale: 1.0,
    openAiVoice: 'sage',
    geminiVoice: 'Puck',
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
    geminiVoice: 'Charon',
  },
];

const LEGACY_MAP: Record<string, AiVoiceProfileId> = {
  ultron_neural: 'axis_neural',
  ultron_prime: 'axis_prime',
  jarvis_studio: 'sentinel_calm',
};

export function resolveVoiceProfile(id?: string, fallbackEngine?: string, fallbackFx?: number, fallbackMale = true): AiVoiceProfile {
  const mapped = id ? LEGACY_MAP[id] ?? id : undefined;
  const hit = AI_VOICE_LIBRARY.find((v) => v.id === mapped);
  if (hit) return hit;
  if (fallbackEngine === 'browser') {
    return AI_VOICE_LIBRARY.find((v) => v.id === (fallbackMale ? 'axis_natural' : 'nova_natural'))!;
  }
  if (typeof fallbackFx === 'number' && fallbackFx >= 1.4) {
    return AI_VOICE_LIBRARY.find((v) => v.id === 'axis_prime')!;
  }
  if (typeof fallbackFx === 'number' && fallbackFx === 0) {
    return AI_VOICE_LIBRARY.find((v) => v.id === (fallbackMale ? 'axis_natural' : 'nova_natural'))!;
  }
  return AI_VOICE_LIBRARY[0]; // axis_natural default (realistic modern voice!)
}
