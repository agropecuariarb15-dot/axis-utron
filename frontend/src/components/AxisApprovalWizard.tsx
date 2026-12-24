import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Cpu,
  Mic,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  getTelemetry,
  openHyperOsSetting,
  requestCorePermissions,
  startAgentService,
  type HyperOsTarget,
  type SystemTelemetry,
} from '../lib/systemAgent';

export const AXIS_APPROVED_KEY = 'axis.approved.v1';

type Item = {
  id: string;
  done: boolean;
  titleEs: string;
  titleEn: string;
  descEs: string;
  descEn: string;
  ctaEs: string;
  ctaEn: string;
  onAction: () => void;
};

/**
 * Startup Approval Center for Axis Utron (Axis Pro + Pilot + HyperOS 4.0).
 * Appears automatically on first launch on Android (and can be reopened anytime)
 * so the user can approve runtime + HyperOS 4.0 Accessibility/system permissions
 * in one clean guided flow with live status updates when returning from Settings.
 */
export function AxisApprovalWizard(p: {
  lang?: string;
  onComplete: () => void;
  onClose?: () => void;
}) {
  const es = (p.lang ?? 'es').startsWith('es');
  const [tel, setTel] = useState<SystemTelemetry | null>(null);
  const [busy, setBusy] = useState(false);
  const [coreBusy, setCoreBusy] = useState(false);
  const [note, setNote] = useState('');

  const refresh = useCallback(async () => {
    setBusy(true);
    const data = await getTelemetry();
    if (data) setTel(data);
    setBusy(false);
  }, []);

  useEffect(() => {
    void refresh();
    const onBack = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const onFocus = () => void refresh();
    document.addEventListener('visibilitychange', onBack);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  const openStep = async (target: HyperOsTarget, hintEs: string, hintEn: string) => {
    const res = await openHyperOsSetting(target);
    setNote(es ? hintEs : hintEn || res?.said || '');
  };

  const approveCore = async () => {
    setCoreBusy(true);
    const res = await requestCorePermissions();
    setCoreBusy(false);
    if (res?.allGranted) {
      setNote(es ? 'Micrófono, cámara y notificaciones aprobados.' : 'Microphone, camera and notifications approved.');
    } else {
      setNote(es ? 'Puedes aprobar los permisos faltantes en Info de app.' : 'You can grant remaining permissions in App Info.');
    }
    void refresh();
  };

  const enableBgAgent = async () => {
    const res = await startAgentService();
    if (res?.said) setNote(res.said);
    void refresh();
  };

  const ag = tel?.agent;
  const micOk = !!ag?.micGranted;
  const camOk = !!ag?.cameraGranted;
  const notifOk = !!ag?.notificationsGranted;
  const coreOk = micOk && camOk && notifOk;

  const hyperItems: Item[] = [
    {
      id: 'restricted',
      done: !!ag?.pilotEnabled,
      titleEs: '1. Ajustes restringidos (HyperOS 4.0)',
      titleEn: '1. Restricted settings (HyperOS 4.0)',
      descEs: 'En Info de app toca los 3 puntos ⋮ arriba → "Permitir ajustes restringidos". Necesario para Accesibilidad.',
      descEn: 'In App Info tap the 3 dots ⋮ top-right → "Allow restricted settings". Required for Accessibility.',
      ctaEs: 'Abrir Info',
      ctaEn: 'App Info',
      onAction: () =>
        void openStep(
          'app_info',
          'Toca los 3 puntos ⋮ arriba a la derecha → "Permitir ajustes restringidos" y regresa aquí.',
          'Tap the 3 dots ⋮ top-right → "Allow restricted settings", then return here.',
        ),
    },
    {
      id: 'accessibility',
      done: !!ag?.pilotEnabled,
      titleEs: '2. Accesibilidad · Axis Pilot',
      titleEn: '2. Accessibility · Axis Pilot',
      descEs: 'Control táctil en apps, lectura de pantalla, capturas, bloqueo y gestos EdgeGuard.',
      descEn: 'Touch automation across apps, screen reading, screenshots, lock & EdgeGuard gestures.',
      ctaEs: ag?.pilotEnabled ? 'Activo' : 'Activar',
      ctaEn: ag?.pilotEnabled ? 'Active' : 'Enable',
      onAction: () =>
        void openStep(
          'accessibility',
          'Entra en "Apps descargadas" → "Ultron Pilot" → Activar.',
          'Open "Downloaded apps" → "Ultron Pilot" → Switch ON.',
        ),
    },
    {
      id: 'autostart',
      done: !!ag?.ignoringBatteryOpt && !!ag?.foregroundRunning,
      titleEs: '3. Inicio automático (HyperOS AutoStart)',
      titleEn: '3. HyperOS AutoStart',
      descEs: 'Mantiene a Axis Utron listo tras reiniciar y evita cierres del sistema Xiaomi.',
      descEn: 'Keeps Axis Utron ready across reboots and prevents Xiaomi background kills.',
      ctaEs: 'Abrir',
      ctaEn: 'Open',
      onAction: () =>
        void openStep(
          'autostart',
          'Activa el interruptor de Inicio automático para Axis Utron.',
          'Switch on AutoStart for Axis Utron.',
        ),
    },
    {
      id: 'battery',
      done: !!ag?.ignoringBatteryOpt,
      titleEs: '4. Batería sin restricciones',
      titleEn: '4. Battery: No restrictions',
      descEs: 'Evita que HyperOS PowerKeeper congele el micrófono, voz o agente en segundo plano.',
      descEn: 'Prevents HyperOS PowerKeeper from freezing voice or background agent.',
      ctaEs: ag?.ignoringBatteryOpt ? 'Listo' : 'Eximir',
      ctaEn: ag?.ignoringBatteryOpt ? 'Done' : 'Exempt',
      onAction: () =>
        void openStep(
          'battery_saver',
          'Acepta excluir a Axis Utron del ahorro de batería.',
          'Allow Axis Utron to ignore battery optimizations.',
        ),
    },
    {
      id: 'hyper_perms',
      done: !!ag?.canDrawOverlays,
      titleEs: '5. Otros permisos HyperOS y superposición',
      titleEn: '5. HyperOS Other Permissions & Overlay',
      descEs: 'Permite ventanas emergentes en segundo plano, mostrar en pantalla de bloqueo y marcas táctiles Axis.',
      descEn: 'Allows background pop-ups, lock-screen display, and Axis visual touch marks.',
      ctaEs: 'Abrir',
      ctaEn: 'Open',
      onAction: () =>
        void openStep(
          'hyperos_permissions',
          'Activa "Mostrar ventanas emergentes en segundo plano" y "Mostrar en pantalla de bloqueo".',
          'Enable "Display pop-up windows while running in background" and "Show on lock screen".',
        ),
    },
  ];

  const systemItems: Item[] = [
    {
      id: 'write_settings',
      done: !!ag?.canWriteSettings,
      titleEs: '6. Modificar ajustes del sistema',
      titleEn: '6. Modify system settings',
      descEs: 'Permite controlar el brillo y tiempo de espera de pantalla por voz.',
      descEn: 'Direct voice control over brightness and screen timeout.',
      ctaEs: ag?.canWriteSettings ? 'Listo' : 'Permitir',
      ctaEn: ag?.canWriteSettings ? 'Done' : 'Allow',
      onAction: () =>
        void openStep(
          'write_settings',
          'Activa "Permitir modificar ajustes del sistema".',
          'Switch on "Allow modifying system settings".',
        ),
    },
    {
      id: 'dnd',
      done: !!ag?.dndAccess,
      titleEs: '7. Acceso a No Molestar',
      titleEn: '7. Do Not Disturb access',
      descEs: 'Cambia entre silencio, vibración y modo No Molestar al instante.',
      descEn: 'Switch silent, vibrate, and Do Not Disturb instantly.',
      ctaEs: ag?.dndAccess ? 'Listo' : 'Permitir',
      ctaEn: ag?.dndAccess ? 'Done' : 'Allow',
      onAction: () =>
        void openStep(
          'dnd_access',
          'Selecciona Axis Utron y activa el permiso de No Molestar.',
          'Select Axis Utron and allow Do Not Disturb access.',
        ),
    },
    {
      id: 'notif_access',
      done: !!ag?.notificationAccess,
      titleEs: '8. Acceso a Notificaciones',
      titleEn: '8. Notification Access',
      descEs: 'Lee, resume y limpia alertas (oculta automáticamente códigos OTP y bancos).',
      descEn: 'Read, summarize & clear alerts (auto-masks OTP & banking codes).',
      ctaEs: ag?.notificationAccess ? 'Listo' : 'Permitir',
      ctaEn: ag?.notificationAccess ? 'Done' : 'Allow',
      onAction: () =>
        void openStep(
          'notification_access',
          'Activa Axis Utron en Acceso a notificaciones.',
          'Enable Axis Utron in Notification Access.',
        ),
    },
    {
      id: 'assistant',
      done: !!ag?.isDefaultAssistant,
      titleEs: '9. Asistente digital predeterminado',
      titleEn: '9. Default Digital Assistant',
      descEs: 'Invoca a Axis Utron manteniendo el botón de encendido en HyperOS 4.0.',
      descEn: 'Launch Axis Utron by holding the power button on HyperOS 4.0.',
      ctaEs: ag?.isDefaultAssistant ? 'Activo' : 'Elegir',
      ctaEn: ag?.isDefaultAssistant ? 'Active' : 'Choose',
      onAction: () =>
        void openStep(
          'default_assistant',
          'Elige "Axis Utron" como app de asistencia digital predeterminada.',
          'Choose "Axis Utron" as the default digital assistant app.',
        ),
    },
    {
      id: 'bg_service',
      done: !!ag?.foregroundRunning,
      titleEs: '10. Agente persistente Axis (2º plano)',
      titleEn: '10. Persistent Axis Background Agent',
      descEs: 'Mantiene el núcleo del agente activo en el Centro de Control de HyperOS.',
      descEn: 'Keeps the agent core alive in the HyperOS Control Center.',
      ctaEs: ag?.foregroundRunning ? 'Activo' : 'Iniciar',
      ctaEn: ag?.foregroundRunning ? 'Active' : 'Start',
      onAction: () => void enableBgAgent(),
    },
  ];

  const checks = [
    micOk,
    camOk,
    notifOk,
    !!ag?.pilotEnabled,
    !!ag?.ignoringBatteryOpt,
    !!ag?.canWriteSettings,
    !!ag?.dndAccess,
    !!ag?.notificationAccess,
    !!ag?.foregroundRunning,
  ];
  const approvedCount = checks.filter(Boolean).length;
  const pct = Math.round((approvedCount / checks.length) * 100);

  const finish = () => {
    try {
      localStorage.setItem(AXIS_APPROVED_KEY, '1');
    } catch {
      /* ignore */
    }
    if (notifOk && !ag?.foregroundRunning) {
      void startAgentService();
    }
    p.onComplete();
  };

  return (
    <div className="axw" role="dialog" aria-modal="true" aria-label={es ? 'Aprobación inicial de Axis y HyperOS 4.0' : 'Axis & HyperOS 4.0 Approval'}>
      <style>{AXW_CSS}</style>
      <header className="axw-head">
        <div className="axw-brand">
          <span className="axw-pill">
            <Sparkles size={13} /> AXIS PRO · HYPEROS 4.0
          </span>
          <h2>{es ? 'Centro de Aprobación Axis' : 'Axis Approval Center'}</h2>
        </div>
        <div className="axw-head-acts">
          <button className="axw-ico" onClick={() => void refresh()} aria-label={es ? 'Actualizar estado' : 'Refresh status'}>
            <RefreshCw size={18} className={busy ? 'axw-spin' : ''} />
          </button>
          {p.onClose && (
            <button className="axw-ico" onClick={p.onClose} aria-label={es ? 'Cerrar' : 'Close'}>
              <X size={20} />
            </button>
          )}
        </div>
      </header>

      <div className="axw-scroll">
        <p className="axw-intro">
          {es
            ? 'Axis Pro y Pilot ya están 100% liberados en esta app. Aprueba estos accesos para que Ultron y Axis controlen todas las herramientas de tu Poco F8 Pro y HyperOS 4.0.'
            : 'Axis Pro and Pilot are fully unlocked in this app. Approve these permissions so Ultron and Axis can control all HyperOS 4.0 tools on your phone.'}
        </p>

        <div className="axw-meter">
          <div className="axw-meter-top">
            <span>
              <Cpu size={14} /> {tel?.device.displayModel || 'POCO F8 Pro'} · {tel?.device.osLabel || 'HyperOS 4.0'}
            </span>
            <b>
              {approvedCount}/{checks.length} ({pct}%)
            </b>
          </div>
          <div className="axw-bar">
            <div className="axw-bar-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>

        {note && (
          <div className="axw-note" role="status">
            <ShieldCheck size={16} />
            <span>{note}</span>
          </div>
        )}

        <section className="axw-group">
          <h3>{es ? 'Paso 1 · Permisos básicos (1 toque)' : 'Step 1 · Core permissions (1 tap)'}</h3>
          <div className="axw-core-card">
            <div className="axw-core-badges">
              <span className={micOk ? 'ok' : ''}>
                <CheckCircle2 size={14} /> {es ? 'Micrófono' : 'Microphone'}
              </span>
              <span className={camOk ? 'ok' : ''}>
                <CheckCircle2 size={14} /> {es ? 'Cámara' : 'Camera'}
              </span>
              <span className={notifOk ? 'ok' : ''}>
                <CheckCircle2 size={14} /> {es ? 'Notificaciones' : 'Notifications'}
              </span>
            </div>
            <button className={`axw-primary ${coreOk ? 'done' : ''}`} disabled={coreBusy} onClick={() => void approveCore()}>
              <Mic size={17} />
              <span>
                {coreBusy
                  ? es
                    ? 'Solicitando permisos...'
                    : 'Requesting permissions...'
                  : coreOk
                    ? es
                      ? 'Permisos básicos aprobados ✓'
                      : 'Core permissions approved ✓'
                    : es
                      ? 'Aprobar Micrófono, Cámara y Notificaciones'
                      : 'Approve Microphone, Camera & Notifications'}
              </span>
            </button>
          </div>
        </section>

        <section className="axw-group">
          <h3>{es ? 'Paso 2 · Accesibilidad, Axis Pilot y HyperOS 4.0' : 'Step 2 · Accessibility, Axis Pilot & HyperOS 4.0'}</h3>
          <div className="axw-list">
            {hyperItems.map((it) => (
              <div key={it.id} className={`axw-row ${it.done ? 'ok' : ''}`}>
                <div className="axw-row-copy">
                  <b>
                    <CheckCircle2 size={15} className={it.done ? 'ok' : 'wait'} /> {es ? it.titleEs : it.titleEn}
                  </b>
                  <small>{es ? it.descEs : it.descEn}</small>
                </div>
                <button className={it.done ? 'ok' : ''} onClick={it.onAction}>
                  {es ? it.ctaEs : it.ctaEn}
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="axw-group">
          <h3>{es ? 'Paso 3 · Herramientas de control del sistema' : 'Step 3 · System control tools'}</h3>
          <div className="axw-list">
            {systemItems.map((it) => (
              <div key={it.id} className={`axw-row ${it.done ? 'ok' : ''}`}>
                <div className="axw-row-copy">
                  <b>
                    <CheckCircle2 size={15} className={it.done ? 'ok' : 'wait'} /> {es ? it.titleEs : it.titleEn}
                  </b>
                  <small>{es ? it.descEs : it.descEn}</small>
                </div>
                <button className={it.done ? 'ok' : ''} onClick={it.onAction}>
                  {es ? it.ctaEs : it.ctaEn}
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>

      <footer className="axw-foot">
        <button className="axw-finish" onClick={finish}>
          <span>{es ? 'Continuar a Axis Utron' : 'Continue to Axis Utron'}</span>
          <ChevronRight size={20} />
        </button>
      </footer>
    </div>
  );
}

const AXW_CSS = `
.axw{position:fixed;inset:0;z-index:14;display:flex;flex-direction:column;background:#0a0303;color:var(--text,#fff3f0);
  font-family:"Geist Variable",Roboto,system-ui,sans-serif;padding-top:max(env(safe-area-inset-top),34px)}
.axw-head{flex:none;display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:8px 18px 12px;border-bottom:1px solid rgba(255,255,255,.09)}
.axw-brand{min-width:0}
.axw-pill{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:99px;background:rgba(255,42,31,.2);border:1px solid rgba(255,90,60,.45);
  color:#ffb4a2;font-size:11px;font-weight:600;letter-spacing:.08em}
.axw-brand h2{margin:6px 0 0;font-size:24px;font-weight:400;letter-spacing:-.02em;line-height:1.15}
.axw-head-acts{display:flex;gap:8px;flex:none}
.axw-ico{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#fff}
.axw-spin{animation:axw-rot 1s linear infinite}
@keyframes axw-rot{to{transform:rotate(360deg)}}
.axw-scroll{flex:1;min-height:0;overflow-y:auto;padding:14px 18px 24px;display:flex;flex-direction:column;gap:16px}
.axw-intro{margin:0;font-size:14px;line-height:1.5;color:var(--muted,#cdaea9)}
.axw-meter{padding:12px 14px;border-radius:18px;background:#190909;border:1px solid rgba(255,255,255,.11);display:flex;flex-direction:column;gap:8px}
.axw-meter-top{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;color:var(--muted,#cdaea9)}
.axw-meter-top span{display:inline-flex;align-items:center;gap:6px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.axw-meter-top b{color:#fff;flex:none}
.axw-bar{height:7px;border-radius:99px;background:rgba(255,255,255,.1);overflow:hidden}
.axw-bar-fill{height:100%;border-radius:99px;background:linear-gradient(90deg,var(--acc,#ff2a1f),#ff9a5a,#4be08a);transition:width .35s}
.axw-note{display:flex;align-items:flex-start;gap:10px;padding:11px 14px;border-radius:14px;background:rgba(255,154,90,.14);border:1px solid rgba(255,154,90,.35);
  color:#ffe9de;font-size:13px;line-height:1.4}
.axw-note svg{flex:none;margin-top:2px;color:#ff9a5a}
.axw-group{display:flex;flex-direction:column;gap:9px}
.axw-group h3{margin:0;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:var(--warm,#ff9a5a)}
.axw-core-card{padding:14px;border-radius:18px;background:#190909;border:1px solid rgba(255,255,255,.12);display:flex;flex-direction:column;gap:12px}
.axw-core-badges{display:flex;flex-wrap:wrap;gap:8px}
.axw-core-badges span{display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border-radius:99px;font-size:12px;background:rgba(255,255,255,.06);color:var(--muted,#cdaea9)}
.axw-core-badges span.ok{background:rgba(75,224,138,.16);color:#8af2b6}
.axw-primary{display:flex;align-items:center;justify-content:center;gap:9px;min-height:48px;padding:0 16px;border-radius:24px;border:0;
  background:linear-gradient(135deg,var(--acc,#ff2a1f),#ff6a3d);color:#fff;font:600 14px "Geist Variable",sans-serif}
.axw-primary.done{background:rgba(75,224,138,.18);color:#9bf5be;border:1px solid rgba(75,224,138,.4)}
.axw-list{display:flex;flex-direction:column;gap:8px}
.axw-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 13px;border-radius:16px;background:#170808;border:1px solid rgba(255,255,255,.09)}
.axw-row.ok{border-color:rgba(75,224,138,.28)}
.axw-row-copy{min-width:0;display:flex;flex-direction:column;gap:3px}
.axw-row-copy b{display:flex;align-items:center;gap:6px;font-size:14px;font-weight:500;color:#fff}
.axw-row-copy b svg.ok{color:#4be08a;flex:none}
.axw-row-copy b svg.wait{color:#ff9a5a;flex:none}
.axw-row-copy small{font-size:12px;line-height:1.38;color:var(--muted,#cdaea9)}
.axw-row button{flex:none;padding:8px 13px;border-radius:12px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.09);color:#fff;font-size:12px;font-weight:600}
.axw-row button.ok{background:rgba(75,224,138,.16);border-color:rgba(75,224,138,.36);color:#8af2b6}
.axw-foot{flex:none;padding:12px 18px max(env(safe-area-inset-bottom),20px);border-top:1px solid rgba(255,255,255,.09);background:#0a0303}
.axw-finish{width:100%;height:54px;border:0;border-radius:27px;display:flex;align-items:center;justify-content:center;gap:8px;
  background:var(--text,#fff3f0);color:#1a0505;font:600 16px "Geist Variable",sans-serif}
`;
