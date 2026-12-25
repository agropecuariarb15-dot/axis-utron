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
    tag: 'Fluida · Hombre',
    descEs: 'Única voz masculina natural y fluida del modelo (sin efectos robóticos).',
    descEn: 'Single natural, fluid male AI voice from the model (no robotic DSP).',
    male: true,
    dspMode: 'clean',
    ultronFx: 0,
    pitch: 1.0,
    rateScale: 1.0,
    openAiVoice: 'ash',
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
