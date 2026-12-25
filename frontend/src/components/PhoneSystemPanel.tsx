import { useCallback, useEffect, useState } from 'react';
import {
  BatteryCharging,
  Bell,
  Camera,
  CheckCircle2,
  Cpu,
  Flashlight,
  HardDrive,
  Lock,
  Moon,
  RefreshCw,
  Search,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Volume2,
  Wifi,
} from 'lucide-react';
import {
  dismissNotification,
  getTelemetry,
  launchApp,
  listApps,
  listNotifications,
  openHyperOsSetting,
  requestCorePermissions,
  runAxisDoctor,
  startAgentService,
  stopAgentService,
  systemControl,
  type AxisDoctorReport,
  type HyperOsTarget,
  type InstalledApp,
  type NotificationItem,
  type SystemTelemetry,
} from '../lib/systemAgent';

type SubTab = 'controls' | 'doctor' | 'hyperos' | 'notifs' | 'apps';

export function PhoneSystemPanel(p: { lang?: string; onStatus?: (msg: string) => void; onApprovals?: () => void }) {
  const es = (p.lang ?? 'es').startsWith('es');
  const [tab, setTab] = useState<SubTab>('controls');
  const [tel, setTel] = useState<SystemTelemetry | null>(null);
  const [doc, setDoc] = useState<AxisDoctorReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [bright, setBright] = useState(50);
  const [mediaVol, setMediaVol] = useState(50);
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [appQuery, setAppQuery] = useState('');
  const [notifs, setNotifs] = useState<NotificationItem[]>([]);
  const [notifEnabled, setNotifEnabled] = useState(false);

  const notify = useCallback(
    (msg: string) => {
      if (!msg) return;
      setToast(msg);
      p.onStatus?.(msg);
    },
    [p],
  );

  const refresh = useCallback(async () => {
    setBusy(true);
    const data = await getTelemetry();
    if (data) {
      setTel(data);
      setBright(data.display.brightnessPct);
      setMediaVol(data.audio.mediaPct);
    }
    setBusy(false);
  }, []);

  const refreshDoctor = useCallback(async () => {
    setBusy(true);
    const rep = await runAxisDoctor();
    if (rep) setDoc(rep);
    setBusy(false);
  }, []);

  const refreshNotifs = useCallback(async () => {
    const res = await listNotifications(20);
    setNotifEnabled(res.enabled);
    setNotifs(res.items);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (tab === 'notifs') void refreshNotifs();
    if (tab === 'doctor') void refreshDoctor();
  }, [tab, refreshNotifs, refreshDoctor]);

  useEffect(() => {
    if (tab !== 'apps') return;
    let alive = true;
    void listApps(appQuery, false).then((res) => {
      if (alive) setApps(res);
    });
    return () => {
      alive = false;
    };
  }, [tab, appQuery]);

  const runCtrl = async (action: string, opts: { value?: string; number?: number } = {}) => {
    const res = await systemControl(action, { ...opts, lang: es ? 'es' : 'en' });
    if (res?.said) notify(res.said);
    void refresh();
  };

  const openLink = async (target: HyperOsTarget, pkg = '') => {
    const res = await openHyperOsSetting(target, pkg);
    if (res?.said) notify(res.said);
  };

  const toggleBgAgent = async () => {
    const res = tel?.agent.foregroundRunning ? await stopAgentService() : await startAgentService();
    if (res?.said) notify(res.said);
    void refresh();
  };

  const score = tel?.agent.readinessScore ?? 0;

  return (
    <div className="sys-root">
      <style>{SYS_CSS}</style>

      <div className="sys-hero">
        <div className="sys-hero-left">
          <div className="sys-badge">
            <Smartphone size={14} />
            <span>{tel?.device.displayModel || 'AXIS Android'}</span>
          </div>
          <p className="sys-os">{tel?.device.osLabel || 'Open-Axis · HyperOS 4.0 · arm64-v8a'}</p>
          <p className="sys-sub">
            {tel
              ? `${tel.device.abi} · ${tel.display.refreshRateHz}Hz · AXIS ${score}%`
              : es
                ? 'Cargando telemetría de Android...'
                : 'Loading live Android telemetry...'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {p.onApprovals && (
            <button className="sys-chip" onClick={p.onApprovals}>
              {es ? 'Permisos' : 'Approvals'}
            </button>
          )}
          <button className="sys-icon-btn" onClick={() => void (tab === 'doctor' ? refreshDoctor() : refresh())} aria-label={es ? 'Actualizar' : 'Refresh'}>
            <RefreshCw size={18} className={busy ? 'sys-spin' : ''} />
          </button>
        </div>
      </div>

      <div className="sys-bar-wrap" aria-label="AXIS readiness">
        <div className="sys-bar-fill" style={{ width: `${score}%` }} />
      </div>

      {toast && <p className="sys-toast" role="status">{toast}</p>}

      {tel && (
        <div className="sys-grid">
          <div className="sys-card">
            <div className="sys-card-top">
              <BatteryCharging size={15} />
              <span>{es ? 'Batería' : 'Battery'}</span>
            </div>
            <strong>{tel.battery.level}%</strong>
            <small>
              {tel.battery.charging ? tel.battery.chargeSource : es ? 'Batería' : 'Discharging'} · {tel.battery.tempC.toFixed(1)}°C
            </small>
          </div>
          <div className="sys-card">
            <div className="sys-card-top">
              <Cpu size={15} />
              <span>RAM</span>
            </div>
            <strong>{tel.memory.availGb} GB</strong>
            <small>
              {es ? 'libre de' : 'free of'} {tel.memory.totalGb} GB ({tel.memory.usedPct}%)
            </small>
          </div>
          <div className="sys-card">
            <div className="sys-card-top">
              <HardDrive size={15} />
              <span>{es ? 'Espacio' : 'Storage'}</span>
            </div>
            <strong>{tel.storage.freeGb} GB</strong>
            <small>
              {es ? 'libre de' : 'free of'} {tel.storage.totalGb} GB
            </small>
          </div>
          <div className="sys-card">
            <div className="sys-card-top">
              <Wifi size={15} />
              <span>{es ? 'Red / Hz' : 'Net / Hz'}</span>
            </div>
            <strong>{tel.network.type}</strong>
            <small>
              {tel.display.refreshRateHz}Hz · {es ? 'Brillo' : 'Bright'} {tel.display.brightnessPct}%
            </small>
          </div>
        </div>
      )}

      <div className="sys-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'controls'} onClick={() => setTab('controls')}>
          <Sliders size={13} /> {es ? 'Control' : 'Controls'}
        </button>
        <button role="tab" aria-selected={tab === 'doctor'} onClick={() => setTab('doctor')}>
          <ShieldCheck size={13} /> Doctor
        </button>
        <button role="tab" aria-selected={tab === 'hyperos'} onClick={() => setTab('hyperos')}>
          <Cpu size={13} /> HyperOS
        </button>
        <button role="tab" aria-selected={tab === 'notifs'} onClick={() => setTab('notifs')}>
          <Bell size={13} /> {es ? 'Alertas' : 'Alerts'}
        </button>
        <button role="tab" aria-selected={tab === 'apps'} onClick={() => setTab('apps')}>
          <Sparkles size={13} /> Apps
        </button>
      </div>

      {tab === 'doctor' && (
        <div className="sys-section">
          <div className="sys-row-between">
            <span className="sys-lbl">
              AXIS Doctor {doc ? `(${doc.passed}/${doc.total} OK)` : ''}
            </span>
            <button className="sys-chip" onClick={() => void refreshDoctor()}>
              {es ? 'Diagnosticar' : 'Run check'}
            </button>
          </div>
          <div className="sys-list">
            {doc ? (
              doc.checks.map((c) => (
                <CheckItem
                  key={c.id}
                  done={c.ok}
                  title={c.name}
                  desc={c.detail}
                  cta={c.ok ? 'OK' : es ? 'Corregir' : 'Fix'}
                  onClick={() => {
                    if (c.ok) return;
                    if (c.fixTarget === 'core') {
                      void requestCorePermissions().then(() => void refreshDoctor());
                    } else if (c.fixTarget) {
                      void openLink(c.fixTarget as HyperOsTarget);
                    }
                  }}
                />
              ))
            ) : (
              <p className="sys-hint">{es ? 'Ejecutando diagnóstico del dispositivo...' : 'Running device diagnostic...'}</p>
            )}
          </div>
        </div>
      )}

      {tab === 'controls' && (
        <div className="sys-section">
          <div className="sys-slider-card">
            <div className="sys-row-between">
              <span className="sys-lbl"><Sun size={15} /> {es ? 'Brillo' : 'Brightness'} ({bright}%)</span>
              <button className="sys-chip" onClick={() => void runCtrl('brightness', { value: 'auto' })}>
                Auto
              </button>
            </div>
            <input
              type="range"
              min={5}
              max={100}
              value={bright}
              onChange={(e) => setBright(Number(e.target.value))}
              onMouseUp={() => void runCtrl('brightness', { number: bright })}
              onTouchEnd={() => void runCtrl('brightness', { number: bright })}
            />
          </div>

          <div className="sys-slider-card">
            <div className="sys-row-between">
              <span className="sys-lbl"><Volume2 size={15} /> {es ? 'Volumen multimedia' : 'Media volume'} ({mediaVol}%)</span>
              <button className="sys-chip" onClick={() => void openLink('volume_panel')}>
                {es ? 'Panel' : 'Panel'}
              </button>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={mediaVol}
              onChange={(e) => setMediaVol(Number(e.target.value))}
              onMouseUp={() => void runCtrl('stream_volume', { value: 'music', number: mediaVol })}
              onTouchEnd={() => void runCtrl('stream_volume', { value: 'music', number: mediaVol })}
            />
          </div>

          <div className="sys-actions-grid">
            <button
              className={`sys-act ${tel?.agent.torchOn ? 'on' : ''}`}
              onClick={() => void runCtrl('torch', { value: 'toggle' })}
            >
              <Flashlight size={16} />
              <span>{es ? 'Linterna' : 'Flashlight'}</span>
            </button>
            <button
              className={`sys-act ${tel?.audio.dndActive ? 'on' : ''}`}
              onClick={() => void runCtrl('dnd', { value: 'toggle' })}
            >
              <Moon size={16} />
              <span>{es ? 'No Molestar' : 'DND'}</span>
            </button>
            <button className="sys-act" onClick={() => void runCtrl('global_action', { value: 'screenshot' })}>
              <Camera size={16} />
              <span>{es ? 'Captura' : 'Screenshot'}</span>
            </button>
            <button className="sys-act" onClick={() => void runCtrl('global_action', { value: 'lock' })}>
              <Lock size={16} />
              <span>{es ? 'Bloquear' : 'Lock'}</span>
            </button>
            <button className="sys-act" onClick={() => void runCtrl('global_action', { value: 'quick_settings' })}>
              <Sliders size={16} />
              <span>{es ? 'Centro Ctrl' : 'Control Ctr'}</span>
            </button>
            <button
              className={`sys-act ${tel?.agent.foregroundRunning ? 'on' : ''}`}
              onClick={() => void toggleBgAgent()}
            >
              <ShieldCheck size={16} />
              <span>{tel?.agent.foregroundRunning ? (es ? 'Agente ON' : 'Agent ON') : es ? 'Agente 2ºP' : 'BG Agent'}</span>
            </button>
          </div>

          <div className="sys-pills">
            {(['normal', 'vibrate', 'silent'] as const).map((m) => (
              <button
                key={m}
                className={tel?.audio.ringerMode === m ? 'on' : ''}
                onClick={() => void runCtrl('ringer', { value: m })}
              >
                {m === 'normal' ? (es ? 'Sonido' : 'Normal') : m === 'vibrate' ? (es ? 'Vibrar' : 'Vibrate') : es ? 'Silencio' : 'Silent'}
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'hyperos' && (
        <div className="sys-section">
          <p className="sys-hint">
            {es
              ? 'Configuración recomendada para Xiaomi HyperOS 4.0 con el motor unificado AXIS:'
              : 'Recommended Xiaomi HyperOS 4.0 setup for the unified AXIS engine:'}
          </p>
          <div className="sys-list">
            <CheckItem
              done={!!tel?.agent.pilotEnabled}
              title={es ? '1. Ajustes restringidos (HyperOS 4.0)' : '1. Allow Restricted Settings'}
              desc={es ? 'Info de app → 3 puntos arriba → Permitir ajustes restringidos' : 'App Info → 3 dots top-right → Allow restricted settings'}
              cta={es ? 'Abrir' : 'Open'}
              onClick={() => void openLink('app_info')}
            />
            <CheckItem
              done={!!tel?.agent.pilotEnabled}
              title={es ? '2. Accesibilidad: AXIS Control' : '2. AXIS Control Accessibility'}
              desc={es ? 'Control táctil EdgeGuard, Modo Guía visual, capturas, bloqueo y gestos' : 'EdgeGuard touch engine, visual Guide Mode, screenshots, lock & gestures'}
              cta={es ? 'Activar' : 'Enable'}
              onClick={() => void openLink('accessibility')}
            />
            <CheckItem
              done={!!tel?.agent.ignoringBatteryOpt}
              title={es ? '3. Inicio automático (HyperOS AutoStart)' : '3. HyperOS AutoStart'}
              desc={es ? 'Permite a AXIS iniciar y mantenerse activo en HyperOS' : 'Allows AXIS to stay active across reboots on HyperOS'}
              cta={es ? 'Abrir' : 'Open'}
              onClick={() => void openLink('autostart')}
            />
            <CheckItem
              done={!!tel?.agent.ignoringBatteryOpt}
              title={es ? '4. Batería: Sin restricciones' : '4. Battery: No Restrictions'}
              desc={es ? 'Evita que HyperOS cierre a AXIS en segundo plano' : 'Prevents HyperOS PowerKeeper from killing AXIS'}
              cta={es ? 'Eximir' : 'Exempt'}
              onClick={() => void openLink('battery_saver')}
            />
            <CheckItem
              done={false}
              title={es ? '5. Otros permisos HyperOS' : '5. HyperOS Other Permissions'}
              desc={es ? 'Activa ventanas emergentes en segundo plano y pantalla de bloqueo' : 'Enable background pop-ups & show on lock screen'}
              cta={es ? 'Abrir' : 'Open'}
              onClick={() => void openLink('hyperos_permissions')}
            />
            <CheckItem
              done={!!tel?.agent.canWriteSettings}
              title={es ? '6. Modificar ajustes del sistema' : '6. Modify System Settings'}
              desc={es ? 'Control directo de brillo y tiempo de espera de pantalla' : 'Direct brightness and screen timeout control'}
              cta={es ? 'Permitir' : 'Grant'}
              onClick={() => void openLink('write_settings')}
            />
            <CheckItem
              done={!!tel?.agent.dndAccess}
              title={es ? '7. Acceso a No Molestar' : '7. Do Not Disturb Access'}
              desc={es ? 'Cambiar a modo Silencio y alternar No Molestar' : 'Switch Silent mode and toggle Do Not Disturb'}
              cta={es ? 'Permitir' : 'Grant'}
              onClick={() => void openLink('dnd_access')}
            />
            <CheckItem
              done={!!tel?.agent.notificationAccess}
              title={es ? '8. Acceso a Notificaciones' : '8. Notification Access'}
              desc={es ? 'Leer, resumir y limpiar notificaciones (enmascara códigos OTP)' : 'Read, summarize & dismiss alerts (masks OTP codes automatically)'}
              cta={es ? 'Permitir' : 'Grant'}
              onClick={() => void openLink('notification_access')}
            />
            <CheckItem
              done={!!tel?.agent.isDefaultAssistant}
              title={es ? '9. Asistente digital predeterminado' : '9. Default Digital Assistant'}
              desc={es ? 'Elige AXIS para invocarlo manteniendo el botón de encendido' : 'Choose AXIS to launch by long-pressing Power'}
              cta={es ? 'Elegir' : 'Choose'}
              onClick={() => void openLink('default_assistant')}
            />
          </div>

          <div className="sys-utils">
            <button onClick={() => void openLink('hyperos_battery')}>{es ? 'Batería HyperOS' : 'HyperOS Battery'}</button>
            <button onClick={() => void openLink('security')}>{es ? 'Seguridad' : 'Security'}</button>
            <button onClick={() => void openLink('cleaner')}>{es ? 'Limpiador' : 'Cleaner'}</button>
            <button onClick={() => void openLink('game_turbo')}>Game Turbo</button>
            <button onClick={() => void openLink('internet_panel')}>{es ? 'Panel Red' : 'Net Panel'}</button>
            <button onClick={() => void openLink('developer')}>{es ? 'Desarrollador' : 'Developer'}</button>
          </div>
        </div>
      )}

      {tab === 'notifs' && (
        <div className="sys-section">
          {!notifEnabled ? (
            <div className="sys-check">
              <div className="sys-check-copy">
                <b>{es ? 'Acceso a notificaciones desactivado' : 'Notification Access is off'}</b>
                <small>
                  {es
                    ? 'Actívalo para que AXIS lea y limpie alertas (los códigos OTP se ocultan automáticamente).'
                    : 'Enable it so AXIS can read & clear alerts (OTP codes are masked automatically).'}
                </small>
              </div>
              <button onClick={() => void openLink('notification_access')}>{es ? 'Activar' : 'Enable'}</button>
            </div>
          ) : (
            <>
              <div className="sys-row-between">
                <span className="sys-lbl">{es ? `Notificaciones (${notifs.length})` : `Notifications (${notifs.length})`}</span>
                <div className="sys-app-btns">
                  <button className="ghost" onClick={() => void refreshNotifs()}>{es ? 'Actualizar' : 'Refresh'}</button>
                  {notifs.length > 0 && (
                    <button
                      onClick={() =>
                        void dismissNotification('all').then((r) => {
                          if (r?.said) notify(r.said);
                          void refreshNotifs();
                        })
                      }
                    >
                      {es ? 'Limpiar' : 'Clear all'}
                    </button>
                  )}
                </div>
              </div>
              <div className="sys-apps">
                {notifs.length === 0 ? (
                  <p className="sys-hint">{es ? 'No hay notificaciones pendientes.' : 'No active notifications.'}</p>
                ) : (
                  notifs.map((n) => (
                    <div key={n.key} className="sys-app-row">
                      <div className="sys-app-meta">
                        <b>{n.appName}{n.title ? ` · ${n.title}` : ''}</b>
                        <small>{n.text || n.packageName}</small>
                      </div>
                      <button
                        className="sys-icon-btn"
                        aria-label="Dismiss"
                        onClick={() =>
                          void dismissNotification(n.key).then(() => void refreshNotifs())
                        }
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'apps' && (
        <div className="sys-section">
          <div className="sys-search">
            <Search size={15} />
            <input
              value={appQuery}
              onChange={(e) => setAppQuery(e.target.value)}
              placeholder={es ? 'Buscar app en tu Android...' : 'Search installed apps...'}
            />
          </div>
          <div className="sys-apps">
            {apps.length === 0 ? (
              <p className="sys-hint">{es ? 'No se encontraron aplicaciones.' : 'No apps found.'}</p>
            ) : (
              apps.map((app) => (
                <div key={app.packageName} className="sys-app-row">
                  <div className="sys-app-meta">
                    <b>{app.name}</b>
                    <small>{app.packageName}</small>
                  </div>
                  <div className="sys-app-btns">
                    <button onClick={() => void launchApp({ packageName: app.packageName }).then((r) => r?.said && notify(r.said))}>
                      {es ? 'Abrir' : 'Open'}
                    </button>
                    <button className="ghost" onClick={() => void openLink('app_info', app.packageName)}>
                      Info
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function CheckItem(p: { done: boolean; title: string; desc: string; cta: string; onClick: () => void }) {
  return (
    <div className="sys-check">
      <div className="sys-check-copy">
        <b>
          <CheckCircle2 size={14} className={p.done ? 'ok' : 'pending'} /> {p.title}
        </b>
        <small>{p.desc}</small>
      </div>
      <button onClick={p.onClick}>{p.cta}</button>
    </div>
  );
}

const SYS_CSS = `
.sys-root{display:flex;flex-direction:column;gap:12px;color:var(--text,#fff3f0)}
.sys-hero{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border-radius:16px;
  background:rgba(255,255,255,.04);border:1px solid var(--edge,rgba(255,255,255,.12))}
.sys-hero-left{min-width:0}
.sys-badge{display:inline-flex;align-items:center;gap:6px;font-size:14px;font-weight:600;color:#fff}
.sys-os{margin:3px 0 0;font-size:12px;color:var(--warm,#ff9a5a);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sys-sub{margin:2px 0 0;font-size:11px;color:var(--muted,#cdaea9)}
.sys-icon-btn{flex:none;display:grid;place-items:center;width:36px;height:36px;border-radius:50%;border:1px solid var(--edge,rgba(255,255,255,.14));background:rgba(255,255,255,.05);color:var(--text,#fff)}
.sys-spin{animation:sys-rot 1s linear infinite}
@keyframes sys-rot{to{transform:rotate(360deg)}}
.sys-bar-wrap{height:5px;border-radius:99px;background:rgba(255,255,255,.09);overflow:hidden}
.sys-bar-fill{height:100%;background:linear-gradient(90deg,var(--acc,#ff3b3b),var(--warm,#ff9a5a));transition:width .35s}
.sys-toast{margin:0;padding:8px 12px;border-radius:12px;font-size:12px;background:rgba(255,80,80,.14);border:1px solid rgba(255,90,90,.32);color:#ffe4df}
.sys-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.sys-card{padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.09);display:flex;flex-direction:column;gap:3px}
.sys-card-top{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--muted,#cdaea9);text-transform:uppercase;letter-spacing:.05em}
.sys-card strong{font-size:18px;font-weight:600;color:#fff}
.sys-card small{font-size:11px;color:var(--muted,#cdaea9)}
.sys-tabs{display:grid;grid-template-columns:repeat(5,1fr);gap:4px;padding:4px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.09)}
.sys-tabs button{display:flex;align-items:center;justify-content:center;gap:3px;padding:8px 2px;border:0;border-radius:10px;background:transparent;color:var(--muted,#cdaea9);font-size:10px;font-weight:500}
.sys-tabs button[aria-selected="true"]{background:var(--text,#fff3f0);color:#1a0505}
.sys-section{display:flex;flex-direction:column;gap:10px}
.sys-slider-card{padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.09);display:flex;flex-direction:column;gap:8px}
.sys-slider-card input[type="range"]{width:100%;accent-color:var(--acc,#ff3b3b)}
.sys-row-between{display:flex;align-items:center;justify-content:space-between;gap:8px}
.sys-lbl{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:500}
.sys-chip{padding:4px 10px;border-radius:99px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:var(--text,#fff);font-size:11px}
.sys-actions-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.sys-act{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;padding:12px 6px;border-radius:14px;
  border:1px solid rgba(255,255,255,.11);background:rgba(255,255,255,.04);color:var(--text,#fff);font-size:11px}
.sys-act.on{background:rgba(255,60,60,.24);border-color:var(--acc,#ff3b3b);color:#fff}
.sys-pills{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.sys-pills button{padding:9px 8px;border-radius:12px;border:1px solid rgba(255,255,255,.11);background:rgba(255,255,255,.04);color:var(--muted,#cdaea9);font-size:12px}
.sys-pills button.on{background:var(--text,#fff3f0);color:#1a0505;font-weight:600}
.sys-hint{margin:0;font-size:12px;line-height:1.45;color:var(--muted,#cdaea9)}
.sys-list{display:flex;flex-direction:column;gap:8px}
.sys-check{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.09)}
.sys-check-copy{min-width:0;display:flex;flex-direction:column;gap:2px}
.sys-check-copy b{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:500}
.sys-check-copy b svg.ok{color:#4be08a;flex:none}
.sys-check-copy b svg.pending{color:var(--warm,#ff9a5a);flex:none}
.sys-check-copy small{font-size:11px;color:var(--muted,#cdaea9);line-height:1.35}
.sys-check button{flex:none;padding:7px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#fff;font-size:12px}
.sys-utils{display:flex;flex-wrap:wrap;gap:6px}
.sys-utils button{padding:7px 11px;border-radius:99px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:var(--text,#fff);font-size:12px}
.sys-search{display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:12px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12)}
.sys-search input{flex:1;min-width:0;border:0;background:transparent;color:#fff;font-size:13px;outline:none}
.sys-apps{display:flex;flex-direction:column;gap:6px;max-height:320px;overflow-y:auto}
.sys-app-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 11px;border-radius:12px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08)}
.sys-app-meta{min-width:0;display:flex;flex-direction:column}
.sys-app-meta b{font-size:13px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sys-app-meta small{font-size:10px;color:var(--muted,#cdaea9);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sys-app-btns{display:flex;gap:6px;flex:none}
.sys-app-btns button{padding:5px 10px;border-radius:8px;border:0;background:var(--text,#fff3f0);color:#1a0505;font-size:11px;font-weight:600}
.sys-app-btns button.ghost{background:rgba(255,255,255,.08);color:#fff;border:1px solid rgba(255,255,255,.14)}
`;
