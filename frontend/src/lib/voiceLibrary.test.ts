import { describe, expect, it } from 'vitest';
import { AI_VOICE_LIBRARY, resolveVoiceProfile } from './voiceLibrary';

describe('AXIS AI Voice Library', () => {
  it('provides curated realistic and deep neural voice profiles with Gemini Live mapping', () => {
    expect(AI_VOICE_LIBRARY.length).toBeGreaterThanOrEqual(8);
    expect(AI_VOICE_LIBRARY.some((v) => v.id === 'axis_natural' && v.dspMode === 'axis_studio' && v.geminiVoice === 'Charon')).toBe(true);
    expect(AI_VOICE_LIBRARY.some((v) => v.id === 'axis_neural' && v.dspMode === 'ultron')).toBe(true);
    expect(AI_VOICE_LIBRARY.some((v) => v.id === 'nova_natural' && !v.male && v.dspMode === 'axis_studio')).toBe(true);
  });

  it('resolves AXIS profiles and migrates legacy voice IDs cleanly', () => {
    expect(resolveVoiceProfile('axis_natural').name).toBe('AXIS Natural');
    expect(resolveVoiceProfile('axis_prime').ultronFx).toBe(1.6);
    expect(resolveVoiceProfile('ultron_neural').id).toBe('axis_neural');
    expect(resolveVoiceProfile('ultron_prime').id).toBe('axis_prime');
    expect(resolveVoiceProfile(undefined, 'browser', 0, false).id).toBe('nova_natural');
    expect(resolveVoiceProfile(undefined, 'browser', 0, true).id).toBe('axis_natural');
  });
});
