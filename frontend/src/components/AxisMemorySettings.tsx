import { useEffect, useState } from 'react';
import { Cloud, CloudDownload, CloudUpload, Copy, Check, Database, FolderDown, ShieldCheck } from 'lucide-react';
import {
  configureDrive,
  exportLocalBackup,
  getDriveStatus,
  restoreDriveNow,
  syncDriveNow,
  type AxisDriveStatus,
} from '../lib/axisMemory';
import { getSecurityMode, setSecurityMode, type AxisSecurityMode } from '../lib/axisTools';
import { AxisWatchdogPanel } from './AxisWatchdogPanel';

const SEC_MODES: [AxisSecurityMode, string, string][] = [
  ['strict', 'Estricto', 'Pide aprobación para todo lo que no sea solo lectura.'],
  ['auto', 'Auto', 'Recomendado: aprueba lo reversible, pregunta lo sensible. Pagos siempre preguntan.'],
  ['off', 'Libre', 'Solo pregunta acciones irreversibles, mensajes o pagos.'],
];

const KEYSTORE_SHA1 = 'DB:AE:E4:00:DB:FA:7E:3C:97:14:60:BA:C6:3F:C2:78:8A:82:36:0F';

/**
 * Settings sub-page for AXIS 3-Tier Persistent Memory ("Cero Olvidos") & Google Drive Backup.
 */
export function AxisMemorySettings() {
  const [status, setStatus] = useState<AxisDriveStatus | null>(null);
  const [clientId, setClientId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [refreshToken, setRefreshToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [copiedSha, setCopiedSha] = useState(false);
  const [secMode, setSecMode] = useState<AxisSecurityMode>('auto');

  const load = async () => {
    try {
      setStatus(await getDriveStatus());
      setSecMode(await getSecurityMode());
    } catch (e) {
      setNote(String((e as Error)?.message ?? e));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNote('');
    try {
      await fn();
    } catch (e) {
      setNote(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const lastSync = status?.lastSyncAt
    ? new Date(status.lastSyncAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : 'Nunca';

  return (
    <div className="am-wrap">
      <style>{CSS}</style>

      <div className="am-card am-hero">
        <div className="am-badge"><Database size={14} /> MEMORIA CERO OLVIDOS · 3 NIVELES</div>
        <div className="am-stats">
          <div><b>{status?.conversations ?? 0}</b><small>Chats</small></div>
          <div><b>{status?.messages ?? 0}</b><small>Mensajes FTS</small></div>
          <div><b>{status?.memories ?? 0}</b><small>MEMORY.md</small></div>
        </div>
        <p className="am-fine">
          Nivel 1: Sesión activa · Nivel 2: <code>core/MEMORY.md</code> + SQLite FTS4 · Nivel 3: <code>historiales/YYYY-MM/*.md</code>.
          Escritura local inmediata (offline-first).
        </p>
        <button
          type="button"
          className="jv-reset jv-go"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const res = await exportLocalBackup();
              setNote(`Respaldo local listo: ${res.exported} archivos exportados en ${res.path}`);
            })
          }
        >
          <FolderDown size={16} /> Exportar respaldo local a Documents/Axis_AI_Memory
        </button>
      </div>

      <div className="am-card">
        <div className="am-head">
          <Cloud size={18} />
          <div>
            <b>Google Workspace (1 sola autorización)</b>
            <small>
              {status?.connected
                ? `Conectado a Drive, Gmail, Calendar, Docs, Sheets y Slides · Sync: ${lastSync}`
                : 'Una sola conexión para todo tu ecosistema Google.'}
            </small>
          </div>
        </div>

        <label className="am-switch">
          <span>
            <b>Auto-Sync en segundo plano</b>
            <small>Respalda MEMORY.md y tus historiales cuando haya conexión.</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={status?.autoSync ?? true}
            onChange={(e) =>
              void run(async () => {
                setStatus(await configureDrive({ autoSync: e.target.checked }));
              })
            }
          />
        </label>

        <label>
          Token único de Google Workspace
          <input
            type="password"
            value={accessToken}
            onChange={(e) => setAccessToken(e.target.value)}
            placeholder={status?.connected ? 'Conectado (pega uno nuevo para actualizar)' : 'Pega tu token OAuth2 de Google'}
            spellCheck={false}
          />
        </label>

        <button
          type="button"
          className="jv-reset jv-go"
          disabled={busy || (!accessToken.trim() && !clientId.trim() && !refreshToken.trim())}
          onClick={() =>
            void run(async () => {
              if (accessToken.trim()) {
                try {
                  localStorage.setItem('axis.google.unified.token', accessToken.trim());
                } catch {
                  /* ignore */
                }
              }
              const next = await configureDrive({
                ...(clientId.trim() ? { clientId: clientId.trim() } : {}),
                ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
                ...(refreshToken.trim() ? { refreshToken: refreshToken.trim() } : {}),
              });
              setStatus(next);
              setAccessToken('');
              setRefreshToken('');
              setNote('Google Workspace autorizado para AXIS (Drive, Gmail, Calendar y Docs).');
            })
          }
        >
          Autorizar Google Workspace
        </button>

        <details style={{ marginTop: 4 }}>
          <summary style={{ fontSize: 12, color: '#cdaea9', cursor: 'pointer' }}>Opciones avanzadas (auto-renovación)</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
            <label>
              OAuth2 Client ID (opcional)
              <input
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder={status?.hasClientId ? 'Guardado' : 'xxxx.apps.googleusercontent.com'}
                spellCheck={false}
              />
            </label>
            <label>
              OAuth2 Refresh Token (opcional)
              <input
                type="password"
                value={refreshToken}
                onChange={(e) => setRefreshToken(e.target.value)}
                placeholder={status?.hasRefreshToken ? 'Guardado' : '1//0...'}
                spellCheck={false}
              />
            </label>
          </div>
        </details>

        <div className="am-row-btns">
          <button
            type="button"
            className="jv-reset jv-go"
            disabled={busy || !status?.connected}
            onClick={() =>
              void run(async () => {
                const res = await syncDriveNow();
                setStatus(res);
                setNote(res.message || 'Sincronización con Drive completada.');
              })
            }
          >
            <CloudUpload size={16} /> Sincronizar ahora
          </button>
          <button
            type="button"
            className="jv-reset"
            disabled={busy || !status?.connected}
            onClick={() =>
              void run(async () => {
                const res = await restoreDriveNow();
                setStatus(res);
                setNote(res.message || 'Memoria restaurada desde Drive.');
              })
            }
          >
            <CloudDownload size={16} /> Restaurar Drive
          </button>
        </div>

        {(note || status?.lastError) && (
          <p className="am-status" role="status">
            {note || `Último aviso: ${status?.lastError}`}
          </p>
        )}
      </div>

      <div className="am-card">
        <div className="am-head">
          <ShieldCheck size={17} />
          <div>
            <b>Seguridad de herramientas autónomas</b>
            <small>Solo tú puedes cambiar esto; AXIS nunca puede modificarlo.</small>
          </div>
        </div>
        <div className="am-sec" role="radiogroup" aria-label="Modo de seguridad">
          {SEC_MODES.map(([id, label, detail]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={secMode === id}
              className={secMode === id ? 'on' : ''}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  setSecMode(await setSecurityMode(id));
                  setNote(`Modo de seguridad: ${label}`);
                })
              }
            >
              <b>{label}</b>
              <small>{detail}</small>
            </button>
          ))}
        </div>
      </div>

      <AxisWatchdogPanel />

      <div className="am-card am-sha">
        <div className="am-head">
          <ShieldCheck size={17} />
          <div>
            <b>Huella SHA-1 de firma de AXIS (Google Cloud Console)</b>
            <small>Usa esta huella si creas tu propio Android OAuth Client ID con paquete <code>com.ultron.phone</code>.</small>
          </div>
        </div>
        <div className="am-sha-box">
          <code>{KEYSTORE_SHA1}</code>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(KEYSTORE_SHA1).catch(() => undefined);
              setCopiedSha(true);
              setTimeout(() => setCopiedSha(false), 1800);
            }}
          >
            {copiedSha ? <Check size={14} /> : <Copy size={14} />}
          </button>
        </div>
      </div>
    </div>
  );
}

const CSS = `
.am-wrap{display:flex;flex-direction:column;gap:14px}
.am-card{display:flex;flex-direction:column;gap:12px;padding:16px;border-radius:20px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.1)}
.am-hero{background:linear-gradient(155deg,color-mix(in srgb,var(--acc,#ff2a1f) 20%,rgba(24,8,10,.95)),rgba(14,5,6,.96))}
.am-badge{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;padding:4px 10px;border-radius:99px;background:rgba(255,255,255,.1);font-size:11px;font-weight:700;letter-spacing:.08em}
.am-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;text-align:center}
.am-stats div{padding:10px 6px;border-radius:14px;background:rgba(0,0,0,.28)}
.am-stats b{display:block;font-size:20px;font-weight:600}.am-stats small{font-size:11px;color:#cdaea9}
.am-fine{margin:0;font-size:12px;line-height:1.45;color:#cdaea9}
.am-fine code,.am-head code{padding:1px 4px;border-radius:5px;background:rgba(255,255,255,.08);font-size:11px}
.am-head{display:flex;align-items:flex-start;gap:10px}
.am-head b{display:block;font-size:14px}.am-head small{display:block;font-size:12px;color:#cdaea9;margin-top:2px;line-height:1.35}
.am-switch{display:flex!important;flex-direction:row!important;align-items:center;justify-content:space-between;gap:12px}
.am-switch span b{display:block;font-size:14px;font-weight:500}.am-switch span small{display:block;font-size:12px;color:#cdaea9}
.am-row-btns{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.am-status{margin:0;padding:9px 12px;border-radius:12px;background:rgba(75,224,138,.12);border:1px solid rgba(75,224,138,.28);font-size:12px;color:#d6ffe7}
.am-sha-box{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:12px;background:#0a0405;border:1px solid rgba(255,255,255,.1)}
.am-sha-box code{flex:1;min-width:0;font-size:11px;overflow-wrap:anywhere;color:#ffd8d0}
.am-sha-box button{flex:none;display:grid;place-items:center;width:32px;height:32px;border:0;border-radius:8px;background:rgba(255,255,255,.1);color:#fff}
.am-sec{display:flex;flex-direction:column;gap:6px}
.am-sec button{display:flex;flex-direction:column;gap:2px;padding:10px 12px;border-radius:14px;border:1px solid rgba(255,255,255,.12);background:rgba(0,0,0,.25);color:#fff4f1;text-align:left}
.am-sec button.on{border-color:var(--acc,#ff2a1f);background:color-mix(in srgb,var(--acc,#ff2a1f) 18%,rgba(0,0,0,.3))}
.am-sec button b{font-size:14px}.am-sec button small{font-size:12px;color:#cdaea9}
`;
