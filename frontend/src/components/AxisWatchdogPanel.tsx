import { useEffect, useState } from 'react';
import { Check, Copy, Terminal, Trash2 } from 'lucide-react';
import { clearAxisLogs, formatAxisLogsText, getAxisLogs, installAxisWatchdog, type AxisLogEntry } from '../lib/axisWatchdog';

/**
 * Code-style Watchdog / Sala de Control panel for Settings.
 * Displays live system events and errors with one-tap copy for the entire log or individual lines.
 */
export function AxisWatchdogPanel() {
  const [logs, setLogs] = useState<AxisLogEntry[]>(() => {
    installAxisWatchdog();
    return getAxisLogs();
  });
  const [copiedId, setCopiedId] = useState<number | 'all' | null>(null);

  useEffect(() => {
    installAxisWatchdog();
    const sync = () => setLogs(getAxisLogs());
    sync();
    window.addEventListener('axis:watchdog-update', sync);
    return () => window.removeEventListener('axis:watchdog-update', sync);
  }, []);

  const copy = (text: string, id: number | 'all') => {
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
  };

  return (
    <div className="am-card">
      <div className="am-head">
        <Terminal size={17} />
        <div style={{ flex: 1 }}>
          <b>Sala de Control · Watchdog</b>
          <small>Movimientos y errores del sistema en formato código para diagnóstico rápido.</small>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          className="jv-reset jv-go"
          style={{ flex: 1, margin: 0 }}
          onClick={() => copy(formatAxisLogsText(logs), 'all')}
        >
          {copiedId === 'all' ? <Check size={14} /> : <Copy size={14} />}
          {copiedId === 'all' ? 'Copiado' : 'Copiar todo'}
        </button>
        <button type="button" className="jv-reset" style={{ margin: 0 }} onClick={() => clearAxisLogs()}>
          <Trash2 size={14} /> Limpiar
        </button>
      </div>

      <div
        style={{
          maxHeight: 220,
          overflowY: 'auto',
          borderRadius: 12,
          background: '#090c10',
          border: '1px solid rgba(255,255,255,0.1)',
          padding: 10,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: 11,
          lineHeight: 1.45,
        }}
      >
        {logs.length === 0 ? (
          <div style={{ color: '#788392' }}>Sin eventos registrados.</div>
        ) : (
          logs.map((e) => (
            <div
              key={e.id}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 6,
                padding: '4px 0',
                borderBottom: '1px solid rgba(255,255,255,0.05)',
                color: e.level === 'error' ? '#ff7b72' : e.level === 'warn' ? '#f2cc60' : '#a5d6ff',
              }}
            >
              <span style={{ flex: 1, overflowWrap: 'anywhere' }}>
                [{e.ts}] [{e.source}] {e.message}
              </span>
              <button
                type="button"
                aria-label="Copiar línea"
                onClick={() => copy(`[${e.ts}] [${e.level.toUpperCase()}] [${e.source}] ${e.message}`, e.id)}
                style={{ border: 0, background: 'none', color: '#8e99a8', padding: 2, cursor: 'pointer', flex: 'none' }}
              >
                {copiedId === e.id ? <Check size={12} /> : <Copy size={12} />}
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
