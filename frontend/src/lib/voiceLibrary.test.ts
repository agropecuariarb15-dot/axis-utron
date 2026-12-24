import { describe, expect, it } from 'vitest';
import { AI_VOICE_LIBRARY, resolveVoiceProfile } from './voiceLibrary';

describe('AI Voice Library', () => {
  it('provides curated modern natural and Ultron metallic voice profiles', () => {
    expect(AI_VOICE_LIBRARY.length).toBeGreaterThanOrEqual(8);
    expect(AI_VOICE_LIBRARY.some((v) => v.id === 'ultron_neural' && v.dspMode === 'ultron')).toBe(true);
    expect(AI_VOICE_LIBRARY.some((v) => v.id === 'axis_natural' && v.dspMode === 'axis_studio')).toBe(true);
    expect(AI_VOICE_LIBRARY.some((v) => v.id === 'nova_natural' && !v.male && v.dspMode === 'axis_studio')).toBe(true);
  });

  it('resolves explicit profiles and legacy engine settings cleanly', () => {
    expect(resolveVoiceProfile('axis_natural').name).toBe('Axis Neural');
    expect(resolveVoiceProfile('ultron_prime').ultronFx).toBe(1.6);
    expect(resolveVoiceProfile(undefined, 'browser', 0, false).id).toBe('nova_natural');
    expect(resolveVoiceProfile(undefined, 'ultron', 1, true).id).toBe('ultron_neural');
  });
});
