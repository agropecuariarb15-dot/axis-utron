/**
 * Optional remote Obscura headless browser connector (Fase 3 · dragonFly Systems).
 *
 * Lets AXIS delegate heavy JS/anti-bot scraping to a user-hosted Obscura server
 * (PC / Docker: `./obscura serve --port 9222 --stealth`) without adding V8/Chromium weight to the APK.
 * Strictly gated by the global Green/Red Internet Bulb (`isInternetEnabled()`).
 */
import { isInternetEnabled } from './axisControlCenter';

const LS_OBSCURA_URL = 'axis.obscura.remote.url';

export function getObscuraUrl(): string {
  try {
    return (localStorage.getItem(LS_OBSCURA_URL) || '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function setObscuraUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) localStorage.setItem(LS_OBSCURA_URL, clean);
    else localStorage.removeItem(LS_OBSCURA_URL);
  } catch {
    /* ignore */
  }
}

export async function fetchViaObscura(targetUrl: string): Promise<string> {
  if (!isInternetEnabled()) throw new Error('Modo offline activo (bombillo rojo).');
  const base = getObscuraUrl();
  if (!base) throw new Error('No hay servidor Obscura remoto configurado.');
  const res = await fetch(`${base}/fetch?url=${encodeURIComponent(targetUrl)}&dump=markdown`);
  if (!res.ok) throw new Error(`Obscura HTTP ${res.status}`);
  return (await res.text()).slice(0, 12_000);
}
