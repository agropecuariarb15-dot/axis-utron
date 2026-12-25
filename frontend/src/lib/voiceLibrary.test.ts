import { describe, expect, it } from 'vitest';
import { AI_VOICE_LIBRARY, resolveVoiceProfile } from './voiceLibrary';

describe('voiceLibrary', () => {
  it('exposes a single natural, fluid male AI voice without robotic DSP', () => {
    expect(AI_VOICE_LIBRARY).toHaveLength(1);
    const v = AI_VOICE_LIBRARY[0];
    expect(v.id).toBe('axis_natural');
    expect(v.name).toBe('AXIS Natural');
    expect(v.male).toBe(true);
    expect(v.dspMode).toBe('clean');
    expect(v.ultronFx).toBe(0);
  });

  it('maps any legacy voice ID cleanly to AXIS Natural', () => {
    expect(resolveVoiceProfile('axis_natural').id).toBe('axis_natural');
    expect(resolveVoiceProfile('axis_prime').id).toBe('axis_natural');
    expect(resolveVoiceProfile('ultron_neural').id).toBe('axis_natural');
    expect(resolveVoiceProfile('nova_natural').id).toBe('axis_natural');
  });
});
