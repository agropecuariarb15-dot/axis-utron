import { onBackButtonPress } from '@tauri-apps/api/app';
import '@fontsource-variable/geist';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowUp, Camera, Compass, Cpu, MessageSquareText, Mic, Orbit, PersonStanding, Radio, Settings2, ShieldCheck, Sparkles, Square, X } from 'lucide-react';
import type { AxisMode } from '../lib/axisCore';
import { allowPilot } from '../lib/pilot';
import { openHyperOsSetting } from '../lib/systemAgent';

/**
 * AXIS Android HUD (Open-Axis · Solo para Android · Eduardo Pecchio).
 * One unified agent with three seamless modes (Auto · Guía · Live),
 * zero split personalities, and Android-only system + chat sheets.
 */
type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';
type Line = { role: 'user' | 'ultron' | 'system'; text: string };
export type Sheet = 'chat' | 'system';

const IDEAS = ['Estado del sistema', '¿Qué ves en la cámara?', 'Planifica mi día'];

/** Android's back button closes the top layer (settings, sheet, camera) before leaving the app. */
export function useBack(open: boolean, closeTop: () => void) {
  const close = useRef(closeTop);
  close.current = closeTop;
  useEffect(() => {
    if (!open) return;
    const listener = onBackButtonPress(() => close.current());
    return () => void listener.then((l) => l.unregister()).catch(() => undefined);
  }, [open]);
}

function greeting(name: string) {
  const h = new Date().getHours();
  const saludo = h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
  return `${saludo}${name ? `, ${name}` : ''}`;
}

export function PhoneHud(p: {
  phase: Phase;
  local: boolean; // Gemma on this Android is answering
  log: Line[];
  heard: string;
  callMe: string;
  look: 'orb' | 'humanoid';
  waking: boolean;
  update: boolean;
  vision: boolean;
  axisMode: AxisMode;
  liveActive?: boolean;
  liveText?: string;
  onMode: (mode: AxisMode) => void;
  accessCard: 'old' | 'off' | null;
  onAccessCard: (next: 'close' | 'approvals') => void;
  onApprovals?: () => void;
  draft: string;
  orb: ReactNode;
  system?: ReactNode;
  sheet: Sheet | null;
  onSheet: (s: Sheet | null) => void;
  onLook: () => void;
  onVision: () => void;
  onSettings: () => void;
  onOpenChat?: () => void;
  onCore: () => void;
  onDraft: (s: string) => void;
  onAsk: (s: string) => void;
}) {
  const { phase, log } = p;
  const chatRef = useRef<HTMLDivElement>(null);
  const [talked, setTalked] = useState(false);
  useEffect(() => {
    if (phase === 'thinking' || phase === 'speaking' || p.liveActive) setTalked(true);
  }, [phase, p.liveActive]);
  useEffect(() => {
    if (p.sheet === 'chat') chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight });
  }, [p.sheet, log]);

  const last = log[log.length - 1];
  const reply = [...log].reverse().find((l) => l.role === 'ultron' && l.text)?.text ?? '';
  const asked = [...log].reverse().find((l) => l.role === 'user')?.text ?? '';
  const waiting = phase === 'thinking' && !(last?.role === 'ultron' && last.text);
  const head = p.liveActive
    ? p.liveText || 'AXIS Live conectado · Habla con naturalidad'
    : p.heard || (waiting ? asked : talked && reply ? reply : p.vision ? '' : greeting(p.callMe));
  const size = head.length < 70 ? 'l' : head.length < 190 ? 'm' : 's';
  const state = p.liveActive
    ? phase === 'speaking'
      ? 'AXIS Live · Hablando'
      : 'AXIS Live · Escuchando en vivo'
    : {
        idle: p.axisMode === 'guide' ? 'Modo Guía · Te señalo sin tocar' : 'Toca el núcleo para hablar con AXIS',
        listening: 'Escuchando',
        thinking: p.local ? 'Pensando en tu Android con Gemma…' : 'Pensando',
        speaking: 'Hablando',
      }[phase];
  const busy = phase === 'thinking' || phase === 'speaking' || !!p.liveActive;
  const typed = !!p.draft.trim();
  const note = last?.role === 'system' ? last.text : p.waking ? 'Cargando el humanoide. Necesita conexión a internet.' : '';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!typed) return;
    p.onAsk(p.draft.trim());
    p.onDraft('');
    (document.activeElement as HTMLElement | null)?.blur();
  };

  return (
    <div className={`ph ${p.vision ? 'ph-seeing' : ''}`}>
      <style>{CSS}</style>
      <div className="ph-aura" aria-hidden />

      <header className="ph-top">
        <div className="ph-id" style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            onClick={() => {
              const cur = (() => { try { return localStorage.getItem('axis.internet.enabled') !== '0'; } catch { return true; } })();
              try { localStorage.setItem('axis.internet.enabled', cur ? '0' : '1'); } catch { /* ignore */ }
              window.dispatchEvent(new CustomEvent('axis:internet-changed', { detail: !cur }));
            }}
            aria-label="Alternar conexión a internet"
            style={{
              width: 10,
              height: 10,
              borderRadius: '50%',
              border: 0,
              padding: 0,
              background: (() => { try { return localStorage.getItem('axis.internet.enabled') !== '0' ? '#24d676' : '#ff4040'; } catch { return '#24d676'; } })(),
              boxShadow: (() => { try { return localStorage.getItem('axis.internet.enabled') !== '0' ? '0 0 8px #24d676' : '0 0 8px #ff4040'; } catch { return '0 0 8px #24d676'; } })(),
              cursor: 'pointer',
              flex: 'none',
            }}
          />
          <b>AXIS</b>
        </div>
        <button className="ph-ico" onClick={() => p.onSheet('system')} aria-label="Sistema Android y HyperOS 4.0">
          <Cpu size={20} />
        </button>
        <button className={`ph-ico ${p.update ? 'ph-dot' : ''}`} onClick={p.onSettings} aria-label={p.update ? 'Ajustes, actualización lista' : 'Ajustes'}>
          <Settings2 size={20} />
        </button>
      </header>

      <div className="ph-modebar" role="group" aria-label="Modo de AXIS">
        <button type="button" className={p.look === 'orb' ? 'on' : ''} onClick={() => { if (p.look !== 'orb') p.onLook(); p.onMode('auto'); }}>
          <Sparkles size={13} /> Auto
        </button>
        <button type="button" className={p.look === 'humanoid' ? 'on live' : ''} onClick={p.onLook}>
          <Radio size={13} /> Live
        </button>
      </div>

      <button className="ph-core" onClick={p.onCore} aria-label={phase === 'idle' ? 'Hablar con AXIS' : phase === 'listening' ? 'Dejar de escuchar' : 'Interrumpir'}>
        <svg viewBox="0 0 400 400" aria-hidden>
          <circle cx="200" cy="200" r="190" strokeWidth="6" strokeDasharray="1 8.95" />
          <circle cx="200" cy="200" r="176" strokeWidth="1.5" strokeDasharray="120 1000" className="arc" />
        </svg>
        {p.orb}
      </button>

      {(head || note) && (
        <section className="ph-say" aria-live="polite">
          <p className="ph-state">{state}</p>
          {head && <p className={`ph-head ph-${size} ${waiting ? 'ph-wait' : ''}`}>{head}</p>}
          {note && <p className="ph-note" role="status">{note}</p>}
        </section>
      )}

      {!talked && !p.vision && (
        <div className="ph-ideas">
          {p.onOpenChat && <button onClick={p.onOpenChat}><MessageSquareText size={16} aria-hidden /> Chat Pro</button>}
          {p.onApprovals && <button onClick={p.onApprovals}><ShieldCheck size={16} aria-hidden /> Permisos Android</button>}
          <button onClick={() => p.onSheet('system')}><Cpu size={16} aria-hidden /> Panel HyperOS y Doctor</button>
          <button onClick={p.onVision}><Camera size={16} aria-hidden /> Visión IA</button>
          {IDEAS.map((i) => <button key={i} onClick={() => p.onAsk(i)}>{i}</button>)}
        </div>
      )}

      <form className={`ph-dock ph-dock-${phase}`} onSubmit={submit}>
        <button type="button" className={`ph-ico ${p.vision ? 'on' : ''}`} style={{ width: 34, height: 34 }} onClick={p.onVision} aria-pressed={p.vision} aria-label={p.vision ? 'Cerrar cámara' : 'Abrir cámara'}>
          <Camera size={18} />
        </button>
        <button type="button" className="ph-ico" style={{ width: 34, height: 34 }} onClick={() => (p.onOpenChat ? p.onOpenChat() : p.onSheet('chat'))} aria-label="Abrir Chat Pro de AXIS">
          <MessageSquareText size={18} />
        </button>
        <label className="sr-only" htmlFor="ph-input">Mensaje para AXIS</label>
        <input
          id="ph-input"
          value={p.draft}
          onChange={(e) => p.onDraft(e.target.value)}
          placeholder={p.liveActive ? 'AXIS Live activo · escribe o habla' : p.axisMode === 'guide' ? '¿Dónde te guío en pantalla?' : p.vision ? 'Pregunta sobre lo que ves' : 'Habla o escribe a AXIS'}
          autoComplete="off"
          enterKeyHint="send"
        />
        {typed ? (
          <button type="submit" className="ph-go" aria-label="Enviar"><ArrowUp size={24} /></button>
        ) : (
          <button type="button" className="ph-go" onClick={p.onCore} aria-label={busy ? 'Detener' : phase === 'listening' ? 'Dejar de escuchar' : 'Hablar'}>
            {busy ? <Square size={18} fill="currentColor" /> : phase === 'listening' ? <span className="ph-bars" aria-hidden><i /><i /><i /><i /></span> : <Mic size={24} />}
          </button>
        )}
      </form>

      {p.sheet && (
        <div className="ph-scrim" onClick={() => p.onSheet(null)}>
          <section className="ph-sheet" role="dialog" aria-label="Sistema Android y Chat de AXIS" onClick={(e) => e.stopPropagation()}>
            <header>
              <div className="ph-tabs" role="tablist">
                {(['system', 'chat'] as const).map((t) => (
                  <button key={t} role="tab" aria-selected={p.sheet === t} onClick={() => p.onSheet(t)}>
                    {{ system: 'Sistema y Doctor', chat: 'Chat' }[t]}
                  </button>
                ))}
              </div>
              <button className="ph-ico" onClick={() => p.onSheet(null)} aria-label="Cerrar"><X size={22} /></button>
            </header>
            <div className="ph-body" ref={chatRef} role="tabpanel">
              {p.sheet === 'system' && p.system}
              {p.sheet === 'chat' &&
                (log.length ? (
                  log.map((l, i) => <p key={i} className={`ph-msg ph-${l.role}`}>{l.text || '···'}</p>)
                ) : (
                  <p className="ph-empty">Tus conversaciones con AXIS aparecerán aquí.</p>
                ))}
            </div>
          </section>
        </div>
      )}

      {p.accessCard && (
        <div className="ph-scrim" onClick={() => p.onAccessCard('close')}>
          <section className="ph-sheet ph-pilot" role="dialog" aria-label="AXIS Control Accesibilidad" onClick={(e) => e.stopPropagation()}>
            <header>
              <h2>AXIS Control · Accesibilidad Android</h2>
              <button className="ph-ico" onClick={() => p.onAccessCard('close')} aria-label="Cerrar"><X size={22} /></button>
            </header>
            {p.accessCard === 'old' ? (
              <p>El control táctil y el Modo Guía necesitan Android 11 o superior.</p>
            ) : (
              <>
                <p>Para que <b>AXIS</b> opere tus apps o dibuje guías visuales en pantalla, activa una sola vez <b>AXIS Control</b> en Accesibilidad:</p>
                <p className="ph-fine">En HyperOS 4.0: si el interruptor sale gris, toca primero “1. Ajustes restringidos” → menú ⋮ arriba a la derecha → “Permitir ajustes restringidos”.</p>
                <div className="ph-give">
                  <button onClick={() => void openHyperOsSetting('app_info')}>1. Ajustes restringidos</button>
                  <button onClick={() => p.onAccessCard('approvals')}>Centro de permisos</button>
                </div>
                <button className="ph-start" onClick={() => (p.onAccessCard('close'), void allowPilot())}>2. Activar AXIS Control</button>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

const CSS = `
.jv-phone{--text:#fff3f0;--muted:#cdaea9;--glass:rgba(34,12,12,.62);--edge:rgba(255,255,255,.13);--warm:#ff9a5a;--spring:cubic-bezier(.2,.9,.25,1.15);
  background:#050102;font-family:"Geist Variable",Roboto,system-ui,sans-serif;-webkit-tap-highlight-color:transparent}
.jv-phone .jv-splash .jv-brand{font:300 32px/1 "Geist Variable",sans-serif;letter-spacing:.38em;margin-right:-.38em}
.jv-phone .jv-splash .jv-sub{font-family:"Geist Variable",sans-serif}
.jv-phone button:active{opacity:.65}
.jv-phone .jv-grid{display:none}
.ph{position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;
  padding:max(env(safe-area-inset-top),36px) 0 max(env(safe-area-inset-bottom),20px)}
.ph>*{position:relative}
.ph-aura{position:absolute!important;inset:0;z-index:-1;pointer-events:none;overflow:hidden;transition:opacity .8s;opacity:.55}
.ph-aura::before,.ph-aura::after{content:"";position:absolute;width:130vw;height:62vh;left:-15vw;bottom:-34vh;border-radius:50%;will-change:transform;
  background:radial-gradient(closest-side,color-mix(in srgb,var(--acc) 62%,transparent),transparent);animation:ph-drift 13s ease-in-out infinite alternate}
.ph-aura::after{width:90vw;height:44vh;left:35vw;bottom:-26vh;background:radial-gradient(closest-side,color-mix(in srgb,var(--warm) 42%,transparent),transparent);animation:ph-drift 9s ease-in-out infinite alternate-reverse}
.jv-listening .ph-aura,.jv-speaking .ph-aura{opacity:1}
.jv-thinking .ph-aura{opacity:.85}
.jv-thinking .ph-aura::before,.jv-thinking .ph-aura::after{animation-duration:2.4s}
@keyframes ph-drift{from{transform:translate3d(-7%,4%,0) scale(1)}to{transform:translate3d(9%,-7%,0) scale(1.12)}}
.jv-look-humanoid .ph-aura{opacity:.35}
.ph-top{display:flex;align-items:center;gap:4px;padding:8px 10px 6px 18px}
.ph-id{flex:1;min-width:0}
.ph-id b{display:block;font-weight:600;font-size:16px;letter-spacing:.26em;white-space:nowrap}
.ph-id span{display:flex;align-items:center;gap:6px;margin-top:3px;font-size:12px;color:var(--muted);white-space:nowrap}
.ph-id span::before{content:"";width:7px;height:7px;border-radius:50%;border:1.5px solid var(--muted);flex:none}
.ph-id span.on::before{border-color:#4be08a;background:#4be08a}
.ph-modebar{align-self:center;display:inline-flex;gap:4px;padding:4px;margin:2px 0 4px;border-radius:99px;background:rgba(255,255,255,.06);border:1px solid var(--edge)}
.ph-modebar button{display:inline-flex;align-items:center;gap:5px;height:32px;padding:0 13px;border:0;border-radius:99px;background:none;color:var(--muted);font:500 12px "Geist Variable",sans-serif;transition:background .2s,color .2s}
.ph-modebar button.on{background:var(--text);color:#1a0505}
.ph-modebar button.on.live{background:linear-gradient(135deg,var(--acc),#ff6a3d);color:#fff}
.ph-ico{flex:none;display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:none;color:var(--text);transition:background .2s,opacity .12s}
.ph-ico.on{background:var(--text);color:#1a0505}
.ph-dot{position:relative}.ph-dot::after{content:"";position:absolute;top:10px;right:10px;width:9px;height:9px;border-radius:50%;background:color-mix(in srgb,var(--acc) 60%,var(--warm));box-shadow:0 0 0 2px #050102}
.ph-core{align-self:center;flex:0 1 auto;display:block;width:min(92vw,44dvh);aspect-ratio:1;min-height:0;margin:auto 0 0;padding:0;border:0;background:none;border-radius:50%}
.ph-core .jv-canvas{position:absolute;inset:0;width:100%;height:100%}
.ph-core svg{pointer-events:none;position:absolute;inset:3%;width:94%;height:94%;fill:none;stroke:var(--acc);opacity:.34;animation:jv-rot 90s linear infinite;transition:opacity .5s}
.ph-core svg .arc{opacity:0;transition:opacity .4s;transform-origin:center;stroke:var(--warm);stroke-linecap:round}
.jv-thinking .ph-core svg{opacity:.8}
.jv-thinking .ph-core svg .arc{opacity:1;animation:jv-rot 1.3s linear infinite}
.jv-look-humanoid .ph-core{opacity:0;flex:1 1 auto;height:0}
.jv-look-humanoid .ph::after{content:"";position:absolute;inset:auto 0 0;height:52%;z-index:-1;background:linear-gradient(transparent,rgba(5,1,2,.92) 62%);pointer-events:none}
.ph-say{flex:0 1 auto;min-height:0;display:flex;flex-direction:column;align-items:center;padding:4px 26px 14px;margin-bottom:auto;text-align:center}
.jv-look-humanoid .ph-say{margin-bottom:0}
.ph-state{margin:0 0 8px;font-size:13px;color:var(--muted)}
.jv-listening .ph-state,.jv-speaking .ph-state{color:color-mix(in srgb,var(--acc) 45%,#fff)}
.ph-head{margin:0;max-width:34ch;min-height:0;overflow-y:auto;overflow-wrap:anywhere;text-wrap:balance;font-weight:300;letter-spacing:-.02em;color:var(--text);scrollbar-width:none;animation:ph-up .5s var(--spring)}
.ph-l{font-size:31px;line-height:1.16}.ph-m{font-size:22px;line-height:1.32;letter-spacing:-.01em}.ph-s{max-height:30dvh;font-size:17px;line-height:1.45;font-weight:400;letter-spacing:0;text-wrap:pretty}
.ph-wait{background:linear-gradient(100deg,rgba(255,243,240,.62) 35%,#fff 50%,rgba(255,243,240,.62) 65%) 0/260% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:ph-shine 1.7s linear infinite}
@keyframes ph-shine{from{background-position:130% 0}to{background-position:-30% 0}}
@keyframes ph-up{from{opacity:0;transform:translateY(14px)}}
.ph-note{margin:12px 0 0;padding:10px 16px;border-radius:16px;background:var(--glass);font-size:14px;line-height:1.45;color:var(--text)}
.ph-ideas{flex:none;display:flex;gap:8px;overflow-x:auto;padding:0 16px 12px;scrollbar-width:none;scroll-snap-type:x proximity;scroll-padding:16px}
.ph-ideas button,.pv-asks button{flex:none;display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 16px;border:1px solid var(--edge);border-radius:22px;background:var(--glass);color:var(--text);font:400 14px "Geist Variable",sans-serif;scroll-snap-align:start}
.ph-dock{flex:none;display:flex;align-items:center;gap:6px;margin:0 14px 6px;padding:7px;border-radius:36px;background:var(--glass);backdrop-filter:blur(22px) saturate(1.5);box-shadow:inset 0 1px 0 rgba(255,255,255,.16),inset 0 0 0 1px var(--edge),0 12px 40px rgba(0,0,0,.5)}
.ph-dock::before{content:"";position:absolute;inset:-14px 6%;z-index:-1;border-radius:50px;background:linear-gradient(90deg,var(--acc),var(--warm),var(--acc)) 0/200% 100%;filter:blur(24px);opacity:.16;transition:opacity .5s;animation:ph-flow 5s linear infinite}
.ph-dock-listening::before,.ph-dock-speaking::before{opacity:.45}
.ph-dock-thinking::before{opacity:.5;animation-duration:1.4s}
@keyframes ph-flow{to{background-position:200% 0}}
.ph-dock input{flex:1;min-width:0;height:54px;padding:0 8px;border:0;background:none;color:var(--text);font:400 16px "Geist Variable",sans-serif}
.ph-dock input:focus-visible{outline:none!important}
.ph-dock:focus-within{box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--acc) 70%,#fff),0 12px 40px rgba(0,0,0,.5)}
.ph-dock input::placeholder{color:var(--muted);opacity:1}
.ph-go{flex:none;display:grid;place-items:center;width:54px;height:54px;padding:0;border:0;border-radius:50%;color:#fff;background:linear-gradient(150deg,color-mix(in srgb,var(--acc) 78%,var(--warm)),color-mix(in srgb,var(--acc) 72%,#000));box-shadow:inset 0 1px 1px rgba(255,255,255,.4);transition:border-radius .35s var(--spring)}
.ph-dock-thinking .ph-go,.ph-dock-speaking .ph-go{border-radius:19px}
.ph-bars{display:flex;align-items:center;gap:4px;height:24px}
.ph-bars i{width:4px;height:100%;border-radius:2px;background:#fff;transform:scaleY(.3);animation:ph-bar .8s ease-in-out infinite alternate}
.ph-bars i:nth-child(2){animation-delay:-.5s}.ph-bars i:nth-child(3){animation-delay:-.2s}.ph-bars i:nth-child(4){animation-delay:-.7s}
@keyframes ph-bar{to{transform:scaleY(1)}}
.ph-scrim{position:absolute!important;inset:0;z-index:5;display:flex;align-items:flex-end;background:rgba(0,0,0,.6);animation:jv-fade .2s}
.ph-sheet{display:flex;flex-direction:column;width:100%;height:78dvh;border-radius:32px 32px 0 0;background:#170808;box-shadow:inset 0 1px 0 rgba(255,255,255,.14);animation:ph-rise .42s cubic-bezier(.2,.9,.25,1)}
@keyframes ph-rise{from{transform:translateY(100%)}}
.ph-sheet>header{display:flex;align-items:center;justify-content:space-between;padding:14px 12px 10px 16px}
.ph-tabs{display:flex;padding:4px;border-radius:28px;background:rgba(255,255,255,.07)}
.ph-tabs button{min-height:46px;padding:0 18px;border:0;border-radius:24px;background:none;color:var(--muted);font:500 15px "Geist Variable",sans-serif;transition:background .25s,color .25s}
.ph-tabs button[aria-selected=true],.ph-tabs button[aria-pressed=true]{background:var(--text);color:#1a0505}
.ph-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:10px;padding:8px 18px max(env(safe-area-inset-bottom),24px)}
.ph-msg{flex:none;margin:0;max-width:86%;font-size:16px;line-height:1.5;overflow-wrap:anywhere}
.ph-msg.ph-user{align-self:flex-end;padding:11px 16px;border-radius:22px 22px 6px 22px;background:color-mix(in srgb,var(--acc) 34%,#1c0808)}
.ph-msg.ph-ultron{align-self:flex-start;padding:4px 0}
.ph-msg.ph-system{align-self:center;text-align:center;font-size:14px;color:var(--muted)}
.ph-pilot{height:auto;max-height:86dvh;overflow-y:auto;gap:14px;padding-bottom:max(env(safe-area-inset-bottom),24px)}
.ph-pilot h2{margin:0;font:500 21px/1.3 "Geist Variable",sans-serif}
.ph-pilot p{margin:0;padding:0 16px;font-size:16px;line-height:1.5}.ph-pilot .ph-fine{font-size:14px;color:var(--muted)}
.ph-give{display:flex;gap:8px;padding:0 16px}
.ph-give button{flex:1;height:48px;border:1px solid var(--edge);border-radius:24px;background:var(--glass);color:var(--text);font:500 15px "Geist Variable",sans-serif}
.ph-start{height:54px;margin:0 16px;border:0;border-radius:27px;background:var(--text);color:#1a0505;font:600 17px "Geist Variable",sans-serif}
.ph-empty{margin:auto;max-width:28ch;text-align:center;font-size:16px;line-height:1.5;color:var(--muted)}
.ph-seeing .ph-core,.ph-seeing .ph-aura,.ph-seeing .ph-top,.ph-seeing .ph-modebar{display:none}
.ph-seeing{pointer-events:none;justify-content:flex-end}.ph-seeing>*{pointer-events:auto}
.ph-seeing .ph-say{margin:0 14px 78px;padding:16px 20px;border-radius:26px;background:rgba(14,4,4,.78);text-align:left;align-items:flex-start}
.ph-seeing .ph-head{max-width:none;font-size:18px;line-height:1.42;font-weight:400;letter-spacing:0;max-height:30dvh;text-wrap:pretty}
.ph-seeing .ph-note{margin:0;padding:0;background:none}
.jv-phone .jv-drawer{width:100%;border:0;background:#0d0404;gap:22px;padding:max(env(safe-area-inset-top),36px) 20px max(env(safe-area-inset-bottom),28px)}
.jv-phone .jv-drawer h2{font:400 28px/1 "Geist Variable",sans-serif;letter-spacing:-.02em;text-transform:none;color:var(--text)}
.jv-phone .jv-drawer label,.jv-phone .jv-drawer fieldset{font-size:15px}
.jv-phone .jv-drawer legend{font-size:18px;font-weight:500;color:var(--text);margin-bottom:12px}
.jv-phone .jv-drawer select,.jv-phone .jv-drawer label>input:not([type]),.jv-phone .jv-drawer label>input[type=password]{width:100%;min-width:0;height:52px;padding:0 14px;border:1px solid var(--edge);border-radius:16px;background:#1d0b0b;color:var(--text);font:400 16px "Geist Variable",sans-serif}
.jv-phone .jv-drawer .jv-icon{width:48px;height:48px;border-radius:50%;border:0;background:rgba(255,255,255,.08)}
.jv-phone .jv-drawer .jv-reset{height:52px;border-radius:26px;border-color:var(--edge);color:var(--text);font:500 15px "Geist Variable",sans-serif}
.jv-phone .pl-mode button{flex:1}
.jv-phone [role=switch]{appearance:none;flex:none;position:relative;width:56px;height:32px;margin:0;border-radius:16px;background:rgba(255,255,255,.16);transition:background .2s}
.jv-phone [role=switch]::before{content:"";position:absolute;inset:-8px}
.jv-phone [role=switch]::after{content:"";position:absolute;left:4px;top:4px;width:24px;height:24px;border-radius:50%;background:var(--text);transition:transform .2s}
.jv-phone [role=switch]:checked{background:var(--acc)}.jv-phone [role=switch]:checked::after{transform:translateX(24px)}
.jv-phone .jv-drawer .jv-go{display:flex;align-items:center;justify-content:center;gap:10px}
.jv-phone .jv-drawer details{display:flex;flex-direction:column;gap:14px;border-top:1px solid var(--edge)}
.jv-phone .jv-drawer details>*{margin-bottom:14px}.jv-phone .jv-drawer details .jv-reset{width:100%}
.jv-phone .jv-drawer summary{min-height:48px;display:flex;align-items:center;margin:0;color:var(--text)}
.jv-phone .jv-drawer summary::after{content:"+";margin-left:auto;font-size:24px;font-weight:300;color:var(--muted)}.jv-phone .jv-drawer details[open]>summary::after{content:"–"}
.jv-phone .jv-drawer .jv-hint{font-size:15px;line-height:1.45}
.jv-phone .jv-swatches{justify-content:space-between;gap:4px}
.ph-ideas::-webkit-scrollbar,.ph-head::-webkit-scrollbar,.pv-asks::-webkit-scrollbar{display:none}
@media (max-height:640px){.ph-ideas{display:none}.ph-l{font-size:24px}}
@media (orientation:landscape) and (max-height:520px){.ph-core{width:min(38vw,42dvh)}.ph-ideas{display:none}.ph-l{font-size:24px}}
@media (prefers-reduced-motion:reduce){.ph *,.ph *::before,.ph *::after{animation:none!important}.ph-wait{background:none;color:var(--text)}}
`;
