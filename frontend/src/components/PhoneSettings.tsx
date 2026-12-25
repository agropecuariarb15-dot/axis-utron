import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, AudioLines, CheckCircle2, ChevronRight, CircleHelp, Cpu, Database, ExternalLink, KeyRound, MessageSquareText, Palette, Play, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react';
import { cloudNames, errorText, openKeyPage } from '../lib/brain';
import { listNativeVoices, speakNative, type NativeVoice, type PhoneLink } from '../lib/phone';
import { NOTES, type Notes } from '../lib/releaseNotes';
import type { License } from '../lib/license';
import { AI_VOICE_LIBRARY, resolveVoiceProfile } from '../lib/voiceLibrary';
import type { Settings } from '../pages/UltronPage';
import { AxisMemorySettings } from './AxisMemorySettings';
import { OtherAi } from './PhoneLink';
import { GemmaStep, KeyStep, SETUP_CSS, useGemma } from './PhoneSetup';
import { PhoneSystemPanel } from './PhoneSystemPanel';
import { UpdateRow, type UpdateState } from './PhoneUpdate';

/**
 * Android-only Settings for AXIS (Open-Axis · Eduardo Pecchio).
 * Clean Android menu with zero PC-linking clutter, zero Ultron/Pilot mentions.
 */
export type SettingsPage = 'menu' | 'hyperos' | 'memory' | 'ai' | 'gemma' | 'other' | 'voice' | 'talk' | 'look' | 'support' | 'about' | 'help' | 'notes';
const PARENT: Partial<Record<SettingsPage, SettingsPage>> = { gemma: 'ai', other: 'ai', help: 'about', notes: 'about' };
/** Where "back" goes; null closes Settings. */
export const pageBefore = (page: SettingsPage): SettingsPage | null => (page === 'menu' ? null : PARENT[page] ?? 'menu');

const TITLES: Record<SettingsPage, string> = {
  menu: 'Ajustes de AXIS',
  hyperos: 'Android y HyperOS 4.0',
  memory: 'Memoria y Google Drive',
  ai: 'IA y llaves',
  gemma: 'Gemma en este Android',
  other: 'Otra IA',
  voice: 'Voz e idioma',
  talk: 'Conversación',
  look: 'Apariencia y tema',
  support: 'Open-Axis Pro',
  about: 'Acerca de y ayuda',
  help: 'Qué puedes pedir a AXIS',
  notes: 'Novedades',
};
const LANGS: Record<Settings['lang'], string> = {
  'es-419': 'Español (Latinoamérica)',
  'es-ES': 'Español (España)',
  'en-IN': 'English (India)',
  'en-GB': 'English (UK)',
  'en-US': 'English (US)',
  'hi-IN': 'Hindi',
  'pt-BR': 'Português (Brasil)',
};
type LookId = Settings['orb'] | 'humanoid';
const LOOKS: [LookId, string, string][] = [
  ['neural', 'Orbe neural', 'El núcleo reactivo de AXIS que responde a tu voz'],
  ['classic', 'Orbe de red', 'Red luminosa ligera para ahorrar batería'],
  ['humanoid', 'Humanoide', 'El holograma en pantalla completa'],
];
const lookOf = (s: Settings): LookId => (s.look === 'humanoid' ? 'humanoid' : s.orb);
const HELP: [title: string, text: string, say?: string][] = [
  ['Un solo agente unificado (AXIS)', 'AXIS conversa, mira por cámara y controla tus apps o ajustes HyperOS 4.0 automáticamente sin cambiar de modo.', 'Estado del sistema'],
  ['AXIS Live (Voz realista)', 'Activa Live arriba del núcleo para hablar en tiempo real (full-duplex) con Gemini Live u OpenAI Realtime e interrumpir al instante.', 'Toca Live'],
  ['Modo Guía visual', 'Cambia a Guía o pregunta "¿cómo activo X en HyperOS?" y AXIS señala el botón exacto con un anillo luminoso sin tocar nada.', '¿Cómo activo el brillo automático?'],
  ['Control del teléfono y apps', 'Pide abrir apps, buscar o escribir; AXIS pide confirmación flotante antes de enviar, borrar o pagar, y nunca entra a bancos ni gestores de claves.', 'Abre YouTube y busca música relajante'],
  ['Comandos instantáneos (1 ms)', 'Brillo, volumen, linterna, No Molestar, captura, bloqueo, "baja un poco", "otra vez" funcionan sin esperar a la IA.', 'Pon el brillo al 60%'],
  ['Visión IA automática', 'Solo dile a AXIS que mire algo o lea un texto; abrirá la cámara automáticamente y te responderá.', 'Mira esto y dime qué es'],
  ['Memoria local', 'AXIS recuerda lo que le pides directamente en tu Android.', 'Recuerda que estacioné en el nivel 3'],
];

type Props = {
  page: SettingsPage;
  onPage: (p: SettingsPage | null) => void;
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  onReset: () => void;
  onLook: (look: Settings['look'], orb: Settings['orb']) => void;
  accents: Record<Settings['accent'], { label: string; c: string }>;
  link: PhoneLink;
  onLink: (l: PhoneLink) => void;
  onSave: (l: PhoneLink) => void;
  supporter?: License | null;
  onApprovals?: () => void;
  updates: UpdateState;
};

export function PhoneSettings(p: Props) {
  const { page, onPage: go, settings: s, update, link } = p;
  const gemma = useGemma();
  const title = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLElement>(null);
  const [nativeVoices, setNativeVoices] = useState<NativeVoice[]>([]);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    title.current?.focus({ preventScroll: true });
  }, [page]);
  useEffect(() => {
    if (page !== 'voice') return;
    let alive = true;
    void listNativeVoices().then((list) => {
      if (alive) setNativeVoices(list);
    });
    return () => {
      alive = false;
    };
  }, [page]);

  const clouds = cloudNames(link);
  const version = p.updates.mine.split('-')[0];
  const found = p.updates.update?.version;
  const male = s.kokoroVoice[1] === 'm';
  const activeProfile = resolveVoiceProfile(s.voiceProfile, s.engine, s.ultronFx, male);
  const es = s.lang.startsWith('es');
  const langPrefix = s.lang.split('-')[0].toLowerCase();
  const filteredNative = nativeVoices.filter((v) => v.locale.toLowerCase().startsWith(langPrefix));
  const shownNative = filteredNative.length ? filteredNative : nativeVoices;

  const previewProfile = (prof: typeof activeProfile) => {
    const sample = es
      ? `Hola, soy AXIS, creado por Eduardo Pecchio. Todos los sistemas de tu teléfono Android están listos.`
      : `Hello, I am AXIS, created by Eduardo Pecchio. All systems on your Android device are online.`;
    void speakNative(sample, s.lang, prof.male, s.rate * prof.rateScale, prof.ultronFx, {
      dspMode: prof.dspMode,
      voiceName: s.nativeVoice || '',
      pitch: prof.pitch,
      openAiKey: s.cloudTts && link.openai ? link.openai : '',
      openAiVoice: s.cloudTts && link.openai ? prof.openAiVoice : '',
    }).catch(() => undefined);
  };

  return (
    <aside ref={body} className="jv-drawer ps" role="dialog" aria-modal="true" aria-labelledby="ps-title">
      <style>{SETUP_CSS + CSS}</style>
      <header className="ps-head">
        <button className="ph-ico" onClick={() => go(pageBefore(page))} aria-label={page === 'menu' ? 'Cerrar ajustes' : 'Volver'}><ArrowLeft size={24} /></button>
        <h2 id="ps-title" ref={title} tabIndex={-1}>{TITLES[page]}</h2>
      </header>
      <div className="ps-page" key={page}>
        {page === 'menu' && (
          <>
            <Card>
              <Row icon={Cpu} name="Android y HyperOS 4.0" now="Controles, permisos, telemetría y AXIS Doctor" onClick={() => go('hyperos')} />
              <Row icon={Database} name="Memoria y Google Drive" now="Cero Olvidos (3 niveles), MEMORY.md y Drive Sync" onClick={() => go('memory')} />
              <Row icon={KeyRound} name="IA y llaves" now={clouds.join(', ') || (gemma?.state === 'ready' ? 'Gemma en este Android' : 'Agrega una llave gratis')} onClick={() => go('ai')} />
            </Card>
            <Card>
              <Row icon={AudioLines} name="Voz e idioma" now={`${activeProfile.name}, ${LANGS[s.lang]}`} onClick={() => go('voice')} />
              <Row icon={MessageSquareText} name="Conversación" now={`${s.replyStyle === 'short' ? 'Respuestas cortas' : 'Detalladas'}${s.callMe ? `, te llama ${s.callMe}` : ''}`} onClick={() => go('talk')} />
              <Row icon={Palette} name="Apariencia y tema" now={`${LOOKS.find(([l]) => l === lookOf(s))?.[1]}, ${p.accents[s.accent].label}`} onClick={() => go('look')} />
            </Card>
            <Card>
              <Row icon={Sparkles} name="Open-Axis Pro" now="Activado · Solo para Android · Eduardo Pecchio" onClick={() => go('support')} />
              <Row icon={CircleHelp} name="Acerca de y ayuda" now={found ? `Versión ${found} disponible` : `Versión ${version}`} dot={!!found} onClick={() => go('about')} />
            </Card>
          </>
        )}

        {page === 'hyperos' && <PhoneSystemPanel lang={s.lang} onApprovals={p.onApprovals} />}
        {page === 'memory' && <AxisMemorySettings />}

        {page === 'ai' && (
          <>
            <div className="pu ps-pu"><KeyStep link={link} onSave={p.onSave} /></div>
            <Card>
              <Row name="Gemma en este Android" now={gemma?.state === 'ready' ? 'Listo, funciona sin internet' : 'Privado y gratis, sin llaves. 2.5 GB'} onClick={() => go('gemma')} />
              <Row name="Otra IA" now={link.cloudKey ? 'Llave agregada' : 'Cualquier servicio compatible con OpenAI'} onClick={() => go('other')} />
            </Card>
          </>
        )}
        {page === 'gemma' && <div className="pu ps-pu"><GemmaStep link={link} gemma={gemma} onSave={p.onSave} /></div>}
        {page === 'other' && <OtherAi link={link} onChange={p.onLink} onSave={p.onSave} />}

        {page === 'voice' && (
          <>
            <label>
              Idioma principal
              <select value={s.lang} onChange={(e) => update({ lang: e.target.value as Settings['lang'], nativeVoice: '' })}>
                {(Object.keys(LANGS) as Settings['lang'][]).map((l) => <option key={l} value={l}>{LANGS[l]}</option>)}
              </select>
            </label>
            <div className="ps-vlib">
              <div className="ps-vlib-head">
                <b>Librería de voces IA de AXIS (flujo nativo)</b>
                <small>Voces realistas de estudio + DSP profundo + mapeo automático a AXIS Live</small>
              </div>
              <div className="ps-vgrid">
                {AI_VOICE_LIBRARY.map((v) => {
                  const on = activeProfile.id === v.id;
                  return (
                    <div key={v.id} className={`ps-vcard ${on ? 'on' : ''}`}>
                      <button
                        type="button"
                        className="ps-vcard-main"
                        aria-pressed={on}
                        onClick={() =>
                          update({
                            voiceProfile: v.id,
                            engine: v.dspMode === 'ultron' ? 'ultron' : 'browser',
                            ultronFx: v.ultronFx,
                            kokoroVoice: v.male ? 'bm_george' : 'bf_emma',
                          })
                        }
                      >
                        <span className="ps-vcard-top">
                          <b>{v.name}</b>
                          <em>{v.tag}</em>
                        </span>
                        <small>{es ? v.descEs : v.descEn}</small>
                      </button>
                      <button
                        type="button"
                        className="ps-vplay"
                        aria-label={`Probar ${v.name}`}
                        onClick={() => previewProfile(v)}
                      >
                        <Play size={15} fill="currentColor" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {link.openai && (
              <Card>
                <Switch
                  name="Voz HD Neural en nube (OpenAI PCM)"
                  now="Flujo PCM 24 kHz en tiempo real con respaldo offline automático"
                  on={!!s.cloudTts}
                  onFlip={(on) => update({ cloudTts: on })}
                />
              </Card>
            )}

            {shownNative.length > 0 && (
              <label>
                Motor de voz neural del dispositivo
                <select value={s.nativeVoice || ''} onChange={(e) => update({ nativeVoice: e.target.value })}>
                  <option value="">Automática (mejor voz HD del idioma)</option>
                  {shownNative.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.label} {v.gender === 'male' ? '♂' : v.gender === 'female' ? '♀' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <button type="button" className="ph-start" onClick={() => previewProfile(activeProfile)}>
              Probar voz: {activeProfile.name}
            </button>

            <label>
              <span>Velocidad al hablar <output>{s.rate.toFixed(2)}×</output></span>
              <input type="range" min="0.7" max="1.5" step="0.05" value={s.rate} onChange={(e) => update({ rate: Number(e.target.value) })} />
            </label>
            <Card>
              <Switch name="Di “AXIS” para activar" now="Las preguntas seguidas en 30 segundos no lo necesitan" on={s.wakeWord} onFlip={(on) => update({ wakeWord: on })} />
            </Card>
          </>
        )}

        {page === 'talk' && (
          <>
            <Pick name="Estilo de respuestas" now={s.replyStyle} from={[['short', 'Cortas'], ['detailed', 'Detalladas']]} onPick={(v) => update({ replyStyle: v })} />
            <label>
              Cómo te llama AXIS
              <input value={s.callMe} onChange={(e) => update({ callMe: e.target.value })} placeholder="Eduardo" />
            </label>
            <label>
              Creador de AXIS
              <input value={s.creator} onChange={(e) => update({ creator: e.target.value })} placeholder="Eduardo Pecchio" />
              <small>Solo se guarda en este teléfono Android.</small>
            </label>
          </>
        )}

        {page === 'look' && (
          <>
            <fieldset>
              <legend>Apariencia predeterminada</legend>
              <Card>
                {LOOKS.map(([l, name, about]) => (
                  <label key={l} className="ps-row">
                    <span><b>{name}</b><small>{about}</small></span>
                    <input type="radio" name="look" checked={lookOf(s) === l} onChange={() => p.onLook(l === 'humanoid' ? 'humanoid' : 'orb', l === 'humanoid' ? s.orb : l)} />
                  </label>
                ))}
              </Card>
            </fieldset>
            <p className="jv-hint">AXIS abre con esta apariencia. Di “modo humanoide” o “modo orbe”, o toca el ícono superior.</p>
            <fieldset>
              <legend>Color <output>{p.accents[s.accent].label}</output></legend>
              <div className="jv-swatches">
                {(Object.keys(p.accents) as Settings['accent'][]).map((k) => (
                  <button key={k} className={s.accent === k ? 'on' : ''} style={{ '--sw': p.accents[k].c } as CSSProperties} onClick={() => update({ accent: k })} aria-label={p.accents[k].label} aria-pressed={s.accent === k} />
                ))}
              </div>
            </fieldset>
          </>
        )}

        {page === 'support' && <AxisProPage onApprovals={p.onApprovals} />}

        {page === 'about' && (
          <>
            <UpdateRow s={p.updates} />
            <Card>
              <Row name="Novedades" now="Qué cambió en cada versión de AXIS" onClick={() => go('notes')} />
              <Row name="Qué puedes pedir a AXIS" now="Ejemplos de todo lo que AXIS hace en tu Android" onClick={() => go('help')} />
            </Card>
            <Links from={[['problem', 'Reportar un problema', 'Abre GitHub. Nunca publiques tus llaves de IA'], ['privacy', 'Privacidad', 'Qué sale de tu Android y cómo se protege'], ['credits', 'Créditos open-source', 'Proyectos base y licencias']]} />
            <Reset onReset={p.onReset} />
          </>
        )}
        {page === 'help' && (
          <Card>
            {HELP.map(([name, text, say]) => (
              <div key={name} className="ps-text">
                <b>{name}</b>
                <p>{text}</p>
                {say && <q>{say}</q>}
              </div>
            ))}
          </Card>
        )}
        {page === 'notes' && (
          <>
            {NOTES.map((n) => (
              <section key={n.version} aria-labelledby={`v${n.version}`}>
                <h3 id={`v${n.version}`}>Versión {n.version}{n.version === version && <small>Instalada</small>}</h3>
                <Card><Changes notes={n} /></Card>
              </section>
            ))}
            <Links from={[['releases', 'Todas las versiones', 'En GitHub']]} />
          </>
        )}
      </div>
    </aside>
  );
}

/** Once after an update: what the new version brings. */
export function WhatsNew({ notes, onClose }: { notes: Notes; onClose: () => void }) {
  return (
    <div className="ph-scrim up-over" onClick={onClose}>
      <style>{CSS}</style>
      <section className="ph-sheet ps-new" role="dialog" aria-modal="true" aria-labelledby="ps-new" onClick={(e) => e.stopPropagation()}>
        <h2 id="ps-new">Novedades en AXIS {notes.version}</h2>
        <div className="ps-scroll" tabIndex={0} role="group" aria-label="Cambios"><Changes notes={notes} /></div>
        <button className="ph-start" autoFocus onClick={onClose}>Entendido</button>
      </section>
    </div>
  );
}

const Changes = ({ notes }: { notes: Notes }) => notes.items.map(([name, text]) => <div key={name} className="ps-text"><b>{name}</b><p>{text}</p></div>);
const Card = ({ children }: { children: ReactNode }) => <div className="ps-card">{children}</div>;

function Row({ icon: Icon, name, now, dot, out, onClick }: { icon?: LucideIcon; name: string; now: string; dot?: boolean; out?: boolean; onClick: () => void }) {
  return (
    <button className="ps-row" onClick={onClick}>
      {Icon && <Icon size={24} strokeWidth={1.75} aria-hidden />}
      <span><b>{name}</b><small className={dot ? 'on' : ''}>{now}</small></span>
      {out ? <ExternalLink size={18} aria-hidden /> : <ChevronRight size={20} aria-hidden />}
    </button>
  );
}

function Switch({ name, now, on, onFlip }: { name: string; now: string; on: boolean; onFlip: (on: boolean) => void }) {
  return (
    <label className="ps-row">
      <span><b>{name}</b><small>{now}</small></span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onFlip(e.target.checked)} />
    </label>
  );
}

function Pick<T extends string>({ name, now, from, onPick }: { name: string; now: T; from: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="ps-pick">
      <span>{name}</span>
      <div className="ph-tabs pl-mode" role="group" aria-label={name}>
        {from.map(([v, label]) => <button key={v} aria-pressed={now === v} onClick={() => onPick(v)}>{label}</button>)}
      </div>
    </div>
  );
}

function Links({ from }: { from: [page: Parameters<typeof openKeyPage>[0], name: string, now: string][] }) {
  const [note, setNote] = useState('');
  return (
    <>
      <Card>
        {from.map(([page, name, now]) => <Row key={page} out name={name} now={now} onClick={() => (setNote(''), void openKeyPage(page).catch((e) => setNote(errorText(e))))} />)}
      </Card>
      {note && <p className="jv-hint" role="alert">{note}</p>}
    </>
  );
}

function Reset({ onReset }: { onReset: () => void }) {
  const [step, setStep] = useState<'' | 'ask' | 'done'>('');
  if (step !== 'ask')
    return (
      <>
        <button className="jv-reset" onClick={() => setStep('ask')}>Restablecer ajustes</button>
        {step && <p className="jv-hint" role="status">Listo. Los ajustes volvieron a sus valores iniciales.</p>}
      </>
    );
  return (
    <div className="ps-ask" role="alertdialog" aria-label="¿Restablecer ajustes?">
      <p>Voz, idioma, conversación, apariencia y color volverán a sus valores iniciales. Tus llaves de IA y memoria se conservan.</p>
      <button className="jv-reset jv-go" onClick={() => (onReset(), setStep('done'))}>Sí, restablecer</button>
      <button className="jv-reset" autoFocus onClick={() => setStep('')}>Cancelar</button>
    </div>
  );
}

function AxisProPage({ onApprovals }: { onApprovals?: () => void }) {
  const features = [
    ['Open-Axis Unificado (Solo para Android)', 'Creado por Eduardo Pecchio. Un solo agente AXIS con voz, cámara, pantalla y control del sistema sin personalidades divididas.'],
    ['AXIS Live · Voz Realista Full-Duplex', 'Conversación natural en vivo con Gemini Live u OpenAI Realtime, cancelación de eco e interrupción instantánea al hablar.'],
    ['AXIS Control y Modo Guía Visual', 'Automatización táctil EdgeGuard, Modo Guía en overlay con anillos luminosos, píldora de confirmación y blackout de bancos y contraseñas.'],
    ['Agente HyperOS 4.0 + AXIS Doctor', 'Telemetría en tiempo real, brillo, No Molestar, linterna, notificaciones con privacidad OTP, AutoStart y diagnóstico en 1 toque.'],
  ];
  return (
    <>
      <div className="ps-pro-hero">
        <span className="ps-pro-badge">
          <Sparkles size={14} /> OPEN-AXIS PRO · SOLO PARA ANDROID
        </span>
        <p>
          Creado por <b>Eduardo Pecchio</b>. Todas las capacidades de AXIS están liberadas e integradas de forma nativa en tu Android.
        </p>
      </div>
      <Card>
        {features.map(([title, desc]) => (
          <div key={title} className="ps-pro-row">
            <CheckCircle2 size={18} />
            <span>
              <b>{title}</b>
              <small>{desc}</small>
            </span>
          </div>
        ))}
      </Card>
      {onApprovals && (
        <button type="button" className="ph-start" onClick={onApprovals}>
          <ShieldCheck size={18} style={{ verticalAlign: 'middle', marginRight: 8 }} />
          Abrir Centro de Aprobación Android / HyperOS 4.0
        </button>
      )}
    </>
  );
}

const CSS = `
.jv-phone .jv-drawer.ps{position:fixed;inset:0;z-index:10;display:block;color-scheme:dark;padding-top:0;animation:ps-in .22s cubic-bezier(.2,.8,.2,1)}
.ps-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:8px;max-width:640px;margin:0 auto;padding:max(env(safe-area-inset-top),36px) 0 14px;background:#0d0404}
.ps-head .ph-ico{flex:none;margin-left:-10px}
.jv-phone .ps-head h2{flex:1;min-width:0;line-height:1.15;outline:none;overflow-wrap:anywhere}
.ps-page{display:flex;flex-direction:column;gap:22px;max-width:640px;margin:0 auto;padding-top:6px;animation:ps-in .22s cubic-bezier(.2,.8,.2,1)}
@keyframes ps-in{from{opacity:0;transform:translateX(24px)}}
.ps-card{overflow:hidden;border:1px solid var(--edge);border-radius:24px;background:#1d0b0b}
.ps-card>*+*{border-top:1px solid var(--edge)}
.jv-phone .jv-drawer .ps-row{display:flex;flex-direction:row;align-items:center;gap:18px;width:100%;min-height:72px;padding:12px 18px;border-width:0;background:none;color:var(--text);text-align:left;font:400 16px/1.35 "Geist Variable",sans-serif}
.ps-card>.ps-row+.ps-row{border-top:1px solid var(--edge)!important}
.ps-row:active{background:rgba(255,255,255,.07)}
.ps-row:focus-visible{outline-offset:-3px}
.ps-row>svg{flex:none;color:var(--muted)}.ps-row>svg:first-child{color:color-mix(in srgb,var(--acc) 62%,#fff)}
.ps-row span{flex:1;min-width:0}.ps b,.ps-new b{font-weight:500}.ps-row b{display:block;font-size:17px}
.ps small{display:block;margin-top:2px;font-size:14px;line-height:1.4;color:var(--muted);overflow-wrap:anywhere}
.ps small.on{color:var(--text)}.ps small.on::before{content:"";display:inline-block;width:8px;height:8px;margin-right:8px;border-radius:50%;background:var(--acc)}
.ps legend output{float:none;margin-left:10px;font-size:15px;font-weight:400;color:var(--muted)}
.ps-pick{display:flex;flex-direction:column;gap:8px;font-size:15px;color:var(--muted)}
.ps-pick .ph-tabs button,.ps .pl-mode button{min-width:0;padding-inline:8px;overflow-wrap:anywhere}
.ps input[type=radio]{flex:none;width:24px;height:24px;margin:0;accent-color:var(--acc)}
.ps-text{padding:16px 18px;font-size:16px;line-height:1.45}.ps-text b{font-size:17px}
.ps-text p{margin:4px 0 0;color:var(--muted);text-wrap:pretty}.ps-text q{display:block;margin-top:8px;color:var(--text)}
.ps h3{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px;margin:0 0 10px;font:500 18px/1.3 "Geist Variable",sans-serif;color:var(--text)}
.ps h3 small{margin:0}
.ps form,.ps-ask{display:flex;flex-direction:column;gap:14px}.ps-ask p{margin:0;font-size:16px;line-height:1.45;color:var(--text)}
.ps .jv-hint{margin:0}.ps .jv-reset{flex:none}
.jv-phone .jv-drawer .pu.ps-pu{position:static;padding:0;overflow:visible;background:none}
.jv-phone .ps-new{height:auto;max-height:86dvh;padding:28px 0 max(env(safe-area-inset-bottom),20px)}
.ps-new h2{margin:0;padding:0 24px 8px;font:400 26px/1.2 "Geist Variable",sans-serif;letter-spacing:-.02em}
.ps-scroll{flex:1;min-height:0;overflow-y:auto;padding:0 6px;margin-bottom:14px}.ps-scroll>*+*{border-top:1px solid var(--edge)}
.ps-new .ph-start{flex:none}
.ps-vlib{display:flex;flex-direction:column;gap:10px}
.ps-vlib-head b{display:block;font-size:16px;color:var(--text)}
.ps-vgrid{display:flex;flex-direction:column;gap:8px}
.ps-vcard{display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:18px;border:1px solid var(--edge);background:#1b0a0a;transition:border-color .2s,background .2s}
.ps-vcard.on{border-color:var(--acc);background:color-mix(in srgb,var(--acc) 16%,#1b0a0a)}
.ps-vcard-main{flex:1;min-width:0;border:0;background:none;padding:0;text-align:left;color:var(--text);font:inherit}
.ps-vcard-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ps-vcard-top b{font-size:15px;font-weight:600}
.ps-vcard-top em{font-style:normal;font-size:11px;padding:2px 8px;border-radius:99px;background:rgba(255,255,255,.09);color:var(--warm,#ff9a5a)}
.ps-vcard-main small{margin-top:4px;font-size:12px;line-height:1.35;color:var(--muted)}
.ps-vplay{flex:none;display:grid;place-items:center;width:38px;height:38px;border-radius:50%;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#fff}
.ps-pro-hero{padding:16px 18px;border-radius:20px;background:linear-gradient(135deg,rgba(255,42,31,.2),rgba(255,154,90,.08));border:1px solid rgba(255,90,60,.36)}
.ps-pro-badge{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;letter-spacing:.08em;color:#ffb4a2}
.ps-pro-hero p{margin:8px 0 0;font-size:14px;line-height:1.45;color:var(--text)}
.ps-pro-row{display:flex;align-items:flex-start;gap:12px;padding:14px 16px}
.ps-pro-row svg{flex:none;margin-top:2px;color:#4be08a}
.ps-pro-row b{display:block;font-size:15px}
.jv-phone .ps .jv-swatches{flex-wrap:wrap;justify-content:flex-start;gap:12px}
@media (prefers-reduced-motion:reduce){.jv-phone .jv-drawer.ps,.ps-page{animation:none}}
`;
