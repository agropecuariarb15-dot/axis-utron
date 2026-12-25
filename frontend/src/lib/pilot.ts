/** AXIS Control on Android: reads the screen, guides visually, or executes tasks safely. */
import { invoke } from '@tauri-apps/api/core';
import { errorText, pcKeys, routes } from './brain';
import type { PhoneLink } from './phone';

/** old: Android 10 or earlier. off: not allowed yet in Android's Accessibility settings. */
export const pilotState = (): Promise<'old' | 'off' | 'ready'> =>
  invoke<{ state: 'old' | 'off' | 'ready' }>('plugin:ultronpilot|state').then((r) => r.state, () => 'old');
export const allowPilot = () => invoke('plugin:ultronpilot|allow').catch(() => undefined);
export const clearAxisGuide = () => invoke('plugin:ultronpilot|clearGuide').catch(() => undefined);
export const instantScroll = (direction: 'up' | 'down' | 'left' | 'right'): Promise<boolean> =>
  invoke<{ ok?: boolean }>('plugin:ultronpilot|instantScroll', { direction })
    .then((r) => !!r?.ok)
    .catch(() => false);

/** The clouds that may drive, in your order. Gemma is too slow for it, so it never does. */
export const pilotRoutes = (link: PhoneLink, pc = pcKeys()) =>
  routes(link, pc, [], null, false, { temperature: 0, max_tokens: 400 }, true).flatMap((r) =>
    'url' in r ? [{ url: r.url, key: r.key, body: JSON.stringify(r.body) }] : [],
  );

/** Runs a screen task (mode = 'auto') or visual guide (mode = 'guide'); resolves to what AXIS says at the end. */
export async function fly(request: string, link: PhoneLink, signal: AbortSignal, mode: 'auto' | 'guide' = 'auto'): Promise<string> {
  const ways = pilotRoutes(link);
  if (!ways.length) return 'AXIS necesita una llave de IA para controlar o guiar la pantalla. Agrega una gratuita en Ajustes -> IA y llaves.';
  const halt = () => void invoke('plugin:ultronpilot|halt').catch(() => undefined);
  signal.addEventListener('abort', halt);
  try {
    return (await invoke<{ said: string }>('plugin:ultronpilot|fly', { request, mode, routes: ways })).said;
  } catch (e) {
    return errorText(e) === 'off'
      ? 'Activa AXIS Control en Accesibilidad de Android para que pueda operar o señalar tu pantalla.'
      : 'AXIS no pudo iniciar el control de pantalla. Verifica tu llave de IA en Ajustes.';
  } finally {
    signal.removeEventListener('abort', halt);
  }
}

