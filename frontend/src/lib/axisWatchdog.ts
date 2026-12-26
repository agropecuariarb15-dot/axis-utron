/**
 * AXIS Watchdog / Control Room logger (dragonFly Systems · v3.0.0).
 * Captures system events, API/network errors, and runtime exceptions in a compact ring buffer
 * so the user can inspect or copy diagnostic blocks straight from Settings.
 */

export type AxisLogLevel = 'info' | 'warn' | 'error';

export type AxisLogEntry = {
  id: number;
  ts: string;
  level: AxisLogLevel;
  source: string;
  message: string;
};

const MAX_LOGS = 80;
let seq = 1;
const entries: AxisLogEntry[] = [];
let installed = false;

export function logAxisEvent(source: string, level: AxisLogLevel, message: string): void {
  const ts = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  entries.unshift({
    id: seq++,
    ts,
    level,
    source,
    message: String(message || '').slice(0, 600),
  });
  if (entries.length > MAX_LOGS) entries.length = MAX_LOGS;
  try {
    window.dispatchEvent(new CustomEvent('axis:watchdog-update'));
  } catch {
    /* ignore in SSR/node */
  }
}

export function getAxisLogs(): AxisLogEntry[] {
  return [...entries];
}

export function clearAxisLogs(): void {
  entries.length = 0;
  try {
    window.dispatchEvent(new CustomEvent('axis:watchdog-update'));
  } catch {
    /* ignore */
  }
}

export function formatAxisLogsText(list: AxisLogEntry[] = entries): string {
  if (!list.length) return '[AXIS Watchdog] Sin eventos registrados.';
  return list.map((e) => `[${e.ts}] [${e.level.toUpperCase()}] [${e.source}] ${e.message}`).join('\n');
}

export function installAxisWatchdog(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  logAxisEvent('Watchdog', 'info', 'Sala de control iniciada (AXIS v3.0.0 · dragonFly Systems).');
  window.addEventListener('error', (ev) => {
    logAxisEvent('JS', 'error', ev.message || 'Error de ejecución');
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const r = ev.reason;
    logAxisEvent('Promise', 'error', r instanceof Error ? r.message : String(r ?? 'Rechazo no manejado'));
  });
  window.addEventListener('axis:internet-changed', (ev) => {
    const on = Boolean((ev as CustomEvent).detail);
    logAxisEvent('Red', on ? 'info' : 'warn', on ? 'Bombillo verde: Online' : 'Bombillo rojo: Offline (solo local)');
  });
}
