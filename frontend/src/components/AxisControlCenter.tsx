import { useEffect, useState } from 'react';
import {
  Cloud,
  ExternalLink,
  FolderOpen,
  Globe,
  Mic,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react';
import {
  GOOGLE_WORKSPACE_SERVICES,
  getSavedUserFolder,
  isInternetEnabled,
  loadWorkspaceStatus,
  openExternalWorkspace,
  saveUserFolder,
  setInternetEnabled,
  type AxisUserFolder,
} from '../lib/axisControlCenter';
import { getSecurityMode, setSecurityMode, type AxisSecurityMode } from '../lib/axisTools';
import { openHyperOsSetting, type HyperOsTarget } from '../lib/systemAgent';
import type { AxisDriveStatus } from '../lib/axisMemory';

type Props = {
  open: boolean;
  onClose: () => void;
  onOpenMemory: () => void;
  onOpenVoice: () => void;
};

const SEC_OPTIONS: Array<[AxisSecurityMode, string]> = [
  ['strict', 'Estricto'],
  ['auto', 'Auto'],
  ['off', 'Libre'],
];

/**
 * AXIS v2.0.0 Unified Control Center (dragonFly Systems · Eduardo Pecchio).
 * Replaces the cluttered HyperOS setup wizard with one calm, sophisticated panel:
 * Green/Red Internet Bulb, User Folder, Native Voice (AXIS Live), Google Workspace,
 * HITL Security Mode, and on-demand direct permission launchers.
 */
export function AxisControlCenter({ open, onClose, onOpenMemory, onOpenVoice }: Props) {
  const [online, setOnline] = useState<boolean>(() => isInternetEnabled());
  const [folder, setFolder] = useState<AxisUserFolder | null>(() => getSavedUserFolder());
  const [secMode, setSecMode] = useState<AxisSecurityMode>('auto');
  const [drive, setDrive] = useState<AxisDriveStatus | null>(null);
  const [folderDraft, setFolderDraft] = useState('Documents/AXIS');
  const [toast, setToast] = useState('');

  useEffect(() => {
    if (!open) return;
    setOnline(isInternetEnabled());
    setFolder(getSavedUserFolder());
    void getSecurityMode().then(setSecMode).catch(() => undefined);
    void loadWorkspaceStatus().then(setDrive).catch(() => undefined);
  }, [open]);

  if (!open) return null;

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 2800);
  };

  const toggleInternet = () => {
    const next = setInternetEnabled(!online);
    setOnline(next);
    showToast(next ? 'Internet activado (Online)' : 'Modo local activado (Offline · sin salida a internet)');
  };

  const handlePickFolder = () => {
    const clean = folderDraft.trim() || 'Documents/AXIS';
    const next: AxisUserFolder = { name: clean, uri: `content://documents/${clean}`, updatedAt: Date.now() };
    saveUserFolder(next);
    setFolder(next);
    showToast(`Carpeta configurada: ${clean}`);
  };

  const openDirect = async (target: HyperOsTarget, label: string) => {
    const res = await openHyperOsSetting(target);
    showToast(res?.said || `Abriendo ${label}…`);
  };

  return (
    <div className="acc-scrim" onClick={onClose}>
      <style>{CSS}</style>
      <div className="acc-sheet" role="dialog" aria-modal="true" aria-label="Centro de Control de AXIS" onClick={(e) => e.stopPropagation()}>
        <header className="acc-head">
          <div className="acc-brand">
            <img src="/dragonfly-logo.jpg" alt="dragonFly Systems" className="acc-logo" />
            <div>
              <b>Centro de Control</b>
              <small>AXIS · dragonFly Systems</small>
            </div>
          </div>
          <button type="button" className="acc-close" onClick={onClose} aria-label="Cerrar Centro de Control">
            <X size={20} />
          </button>
        </header>

        {toast && <div className="acc-toast" role="status">{toast}</div>}

        <div className="acc-body">
          {/* 1. Master Green / Red Internet Bulb */}
          <button type="button" className={`acc-bulb ${online ? 'on' : 'off'}`} onClick={toggleInternet}>
            <span className="acc-dot" aria-hidden />
            <div className="acc-bulb-txt">
              <b>{online ? 'Internet: CONECTADO' : 'Internet: DESCONECTADO'}</b>
              <small>
                {online
                  ? 'Nube, Google Workspace, búsqueda web y voz AXIS Live activos.'
                  : 'Modo privado local: ningún dato sale a internet.'}
              </small>
            </div>
            {online ? <Globe size={20} /> : <WifiOff size={20} />}
          </button>

          {/* 2. User Folder */}
          <section className="acc-card">
            <div className="acc-card-head">
              <FolderOpen size={17} />
              <div>
                <b>Tu carpeta de archivos</b>
                <small>{folder ? `Activa: ${folder.name}` : 'Elige la carpeta donde AXIS lee y guarda tus archivos.'}</small>
              </div>
            </div>
            <div className="acc-folder-row">
              <input
                value={folderDraft}
                onChange={(e) => setFolderDraft(e.target.value)}
                placeholder="Documents/AXIS"
                aria-label="Carpeta de archivos"
              />
              <button type="button" onClick={handlePickFolder}>Guardar</button>
            </div>
          </section>

          {/* 3. Native Voice (AXIS Live) */}
          <section className="acc-card">
            <div className="acc-card-head">
              <Mic size={17} />
              <div>
                <b>Voz nativa del modelo (AXIS Live)</b>
                <small>Audio PCM directo con el modelo (sin TTS/STT clásico de Android).</small>
              </div>
            </div>
            <button type="button" className="acc-btn" onClick={() => { onClose(); onOpenVoice(); }}>
              Configurar voz nativa
            </button>
          </section>

          {/* 4. Google Workspace Ecosystem */}
          <section className="acc-card">
            <div className="acc-card-head">
              <Cloud size={17} />
              <div>
                <b>Google Workspace</b>
                <small>
                  {!online
                    ? 'En pausa: enciende el bombillo verde para conectar.'
                    : drive?.connected
                      ? 'Conectado a /Axis_AI_Memory/ · listo para todo el ecosistema.'
                      : 'Acceso rápido a Drive, Gmail, Calendar, Docs, Sheets y Slides.'}
                </small>
              </div>
            </div>
            <div className="acc-gw-grid">
              {GOOGLE_WORKSPACE_SERVICES.map((svc) => (
                <button
                  key={svc.id}
                  type="button"
                  disabled={!online}
                  className="acc-gw-item"
                  onClick={() => openExternalWorkspace(svc.url)}
                >
                  <span><b>{svc.name}</b><small>{svc.desc}</small></span>
                  <ExternalLink size={13} aria-hidden />
                </button>
              ))}
            </div>
            <button type="button" className="acc-btn" onClick={() => { onClose(); onOpenMemory(); }}>
              Conectar / Administrar Google Drive y MEMORY.md
            </button>
          </section>

          {/* 5. Security Mode */}
          <section className="acc-card">
            <div className="acc-card-head">
              <ShieldCheck size={17} />
              <div>
                <b>Seguridad de acciones</b>
                <small>Solo tú puedes cambiar esto. Pagos y bancos siempre preguntan.</small>
              </div>
            </div>
            <div className="acc-seg" role="radiogroup" aria-label="Modo de seguridad">
              {SEC_OPTIONS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={secMode === id}
                  className={secMode === id ? 'on' : ''}
                  onClick={() => void setSecurityMode(id).then((m) => { setSecMode(m); showToast(`Seguridad: ${label}`); })}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>

          {/* 6. Direct on-demand permission triggers */}
          <section className="acc-card">
            <div className="acc-card-head">
              <div>
                <b>Accesos directos (solo si AXIS lo pide)</b>
                <small>Sin asistentes obligatorios. Cada botón te lleva directo al activador.</small>
              </div>
            </div>
            <div className="acc-direct-row">
              <button type="button" onClick={() => void openDirect('accessibility', 'AXIS Control')}>AXIS Control</button>
              <button type="button" onClick={() => void openDirect('notification_access', 'Notificaciones')}>Notificaciones</button>
              <button type="button" onClick={() => void openDirect('app_info', 'Permisos de app')}>Permisos de app</button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

const CSS = `
.acc-scrim{position:fixed;inset:0;z-index:60;background:rgba(4,8,14,.74);backdrop-filter:blur(8px);display:flex;align-items:flex-end;justify-content:center}
.acc-sheet{width:min(520px,100%);max-height:92vh;display:flex;flex-direction:column;border-radius:26px 26px 0 0;
  background:#0a1019;border:1px solid rgba(125,226,240,.18);color:#f2f8fc;
  padding-bottom:max(env(safe-area-inset-bottom),16px);box-shadow:0 -16px 50px rgba(0,0,0,.6)}
.acc-head{display:flex;align-items:center;justify-content:space-between;padding:16px 18px 12px;border-bottom:1px solid rgba(255,255,255,.08)}
.acc-brand{display:flex;align-items:center;gap:12px}
.acc-logo{width:40px;height:40px;border-radius:12px;object-fit:cover;background:#fff}
.acc-brand b{display:block;font-size:16px}.acc-brand small{display:block;font-size:11px;color:#7de2f0;letter-spacing:.04em}
.acc-close{display:grid;place-items:center;width:36px;height:36px;border:0;border-radius:50%;background:rgba(255,255,255,.08);color:#fff}
.acc-toast{margin:10px 16px 0;padding:8px 12px;border-radius:12px;background:rgba(125,226,240,.15);border:1px solid rgba(125,226,240,.35);font-size:12px;color:#dffaff;text-align:center}
.acc-body{overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:12px}
.acc-bulb{display:flex;align-items:center;gap:12px;width:100%;padding:14px 16px;border-radius:20px;text-align:left;color:#fff;cursor:pointer;transition:background .2s,border-color .2s}
.acc-bulb.on{background:rgba(36,214,118,.14);border:1px solid rgba(36,214,118,.55)}
.acc-bulb.off{background:rgba(255,64,64,.14);border:1px solid rgba(255,64,64,.55)}
.acc-dot{width:16px;height:16px;border-radius:50%;flex:none}
.acc-bulb.on .acc-dot{background:#24d676;box-shadow:0 0 14px #24d676}
.acc-bulb.off .acc-dot{background:#ff4040;box-shadow:0 0 14px #ff4040}
.acc-bulb-txt{flex:1;min-width:0}
.acc-bulb-txt b{display:block;font-size:14px;letter-spacing:.02em}
.acc-bulb-txt small{display:block;font-size:12px;color:#c9d8e4;margin-top:2px}
.acc-card{display:flex;flex-direction:column;gap:10px;padding:14px;border-radius:18px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.09)}
.acc-card-head{display:flex;align-items:flex-start;gap:10px;color:#7de2f0}
.acc-card-head b{display:block;font-size:14px;color:#f2f8fc}.acc-card-head small{display:block;font-size:12px;color:#9eb3c4;margin-top:2px;line-height:1.35}
.acc-folder-row{display:flex;gap:8px}
.acc-folder-row input{flex:1;min-width:0;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(0,0,0,.35);color:#fff;font-size:13px}
.acc-folder-row button,.acc-btn{padding:10px 14px;border-radius:12px;border:1px solid rgba(125,226,240,.35);background:rgba(125,226,240,.14);color:#dffaff;font-size:13px;font-weight:600;cursor:pointer}
.acc-gw-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.acc-gw-item{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:10px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(0,0,0,.28);color:#fff;text-align:left;cursor:pointer}
.acc-gw-item:disabled{opacity:.42;cursor:not-allowed}
.acc-gw-item b{display:block;font-size:13px}.acc-gw-item small{display:block;font-size:10px;color:#9eb3c4;line-height:1.25}
.acc-seg{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.acc-seg button{padding:9px;border-radius:12px;border:1px solid rgba(255,255,255,.12);background:rgba(0,0,0,.28);color:#c9d8e4;font-size:13px;font-weight:600}
.acc-seg button.on{border-color:#7de2f0;background:rgba(125,226,240,.2);color:#fff}
.acc-direct-row{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.acc-direct-row button{padding:9px 6px;border-radius:12px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:#f2f8fc;font-size:12px;font-weight:500}
`;
