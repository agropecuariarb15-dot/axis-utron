/**
 * Bridge to native Android AxisLivePlugin ("axislive"):
 * Full-duplex realistic voice via Google Gemini Live (gemini-live-1 / gemini-4-live)
 * or OpenAI Realtime (gpt-realtime-2.1) with hardware AEC, instant barge-in, and live tool calls.
 */
import { invoke } from '@tauri-apps/api/core';
import type { PhoneLink } from './phone';

export type AxisLiveStatus = {
  active: boolean;
  state: 'idle' | 'connecting' | 'listening' | 'speaking' | 'tool' | 'error';
  provider: '' | 'gemini' | 'openai';
  transcript: string;
  error: string;
};

export function pickLiveCredentials(link: PhoneLink): { provider: 'gemini' | 'openai'; apiKey: string; defaultVoice: string } | null {
  if (link.google) return { provider: 'gemini', apiKey: link.google, defaultVoice: 'Charon' };
  if (link.openai) return { provider: 'openai', apiKey: link.openai, defaultVoice: 'ash' };
  return null;
}

export const startAxisLive = (opts: {
  provider: 'gemini' | 'openai';
  apiKey: string;
  voice?: string;
  lang?: string;
  callMe?: string;
  systemContext?: string;
}): Promise<AxisLiveStatus> =>
  invoke<AxisLiveStatus>('plugin:axislive|start', {
    provider: opts.provider,
    apiKey: opts.apiKey,
    voice: opts.voice ?? (opts.provider === 'openai' ? 'ash' : 'Charon'),
    lang: opts.lang ?? 'es-419',
    callMe: opts.callMe ?? 'Eduardo',
    systemContext: opts.systemContext ?? '',
  });

export const stopAxisLive = (): Promise<AxisLiveStatus | null> =>
  invoke<AxisLiveStatus>('plugin:axislive|stop').catch(() => null);

export const axisLiveStatus = (): Promise<AxisLiveStatus | null> =>
  invoke<AxisLiveStatus>('plugin:axislive|status').catch(() => null);

export const sendAxisLiveText = (text: string): Promise<boolean> =>
  invoke<{ ok?: boolean }>('plugin:axislive|sendText', { text })
    .then((r) => !!r?.ok)
    .catch(() => false);
