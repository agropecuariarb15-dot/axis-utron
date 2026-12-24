import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, AudioLines, CheckCircle2, ChevronRight, CircleHelp, Cpu, ExternalLink, KeyRound, MessageSquareText, Monitor, Palette, Play, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react';
import { cloudNames, errorText, openKeyPage } from '../lib/brain';
import { listNativeVoices, speakNative, type NativeVoice, type PhoneLink } from '../lib/phone';
import { NOTES, type Notes } from '../lib/releaseNotes';
import type { License } from '../lib/license';
import { AI_VOICE_LIBRARY, resolveVoiceProfile } from '../lib/voiceLibrary';
import type { Settings } from '../pages/UltronPage';
import { OtherAi, PhoneLinkSettings } from './PhoneLink';
import { GemmaStep, KeyStep, SETUP_CSS, useGemma } from './PhoneSetup';
import { PhoneSystemPanel } from './PhoneSystemPanel';
import { UpdateRow, type UpdateState } from './PhoneUpdate';

/**
 * Settings on the phone, laid out like Android's own: a short menu with the current value under
 * each name, every topic on its own page, and "About and help" last. The PC keeps its drawer.
 */
export type SettingsPage = 'menu' | 'hyperos' | 'ai' | 'gemma' | 'other' | 'pc' | 'voice' | 'talk' | 'look' | 'support' | 'about' | 'help' | 'notes';
const PARENT: Partial<Record<SettingsPage, SettingsPage>> = { gemma: 'ai', other: 'ai', help: 'about', notes: 'about' };
/** Where "back" goes; null closes Settings. */
export const pageBefore = (page: SettingsPage): SettingsPage | null => (page === 'menu' ? null : PARENT[page] ?? 'menu');

const TITLES: Record<SettingsPage, string> = {
  menu: 'Settings',
  hyperos: 'Android & HyperOS 4.0',
  ai: 'AI and keys',
  gemma: 'Gemma on this phone',
  other: 'Another AI',
  pc: 'Your PC',
  voice: 'Voice and language',
  talk: 'Conversation',
  look: 'Look and theme',
  support: 'Axis Pro & Pilot',
  about: 'About and help',
  help: 'What you can say',
  notes: 'What’s new',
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
  ['neural', 'Neural orb', 'The red orb that reacts to everything. Ultron’s own'],
  ['classic', 'Web orb', 'A glowing web. Lighter, for older phones'],
  ['humanoid', 'Humanoid', 'The hologram, full screen'],
];
const lookOf = (s: Settings): LookId => (s.look === 'humanoid' ? 'humanoid' : s.orb);
const HELP: [title: string, text: string, say?: string][] = [
  ['System Agent (HyperOS 4.0)', 'Live Poco F8 Pro telemetry, brightness, DND, screenshots, lock, AutoStart & HyperOS permissions.', 'Estado del sistema'],
  ['Talk to it', 'Tap the orb and speak, or type below.', 'What’s the weather in Pune?'],
  ['Quick commands', 'Alarms, timers, music, volume, brightness, calls and opening apps work offline in English & Spanish.', 'Pon el brillo al 60%'],
  ['Show it something', 'Tap the camera, point it at a menu, a plant or a page, and ask.', 'Translate this'],
  ['Axis Pilot (Unlocked)', 'Tap the crosshair and say the task. Axis Pilot asks before it posts, sends, buys or deletes, and STOP ends it.', 'Abre la calculadora y calcula 5 más 4'],
  ['Memory', 'It keeps what you tell it on this phone.', 'Remember that I park on level 3'],
  ['Change the look', 'Tap the figure at the top, or say it.', 'Humanoid mode'],
  ['With your PC', 'When it’s linked, your PC gets the commands. Add “on my phone” to do them here.', 'Set an alarm for 7 on my phone'],
];

type Props = {
  page: SettingsPage;
  onPage: (p: SettingsPage | null) => void;
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  onReset: () => void;
  onLook: (look: Settings['look'], orb: Settings['orb']) => void;
  accents: Record<Settings['accent'], { label: string; c: string }>;
  pcVoices: readonly (readonly [id: string, name: string])[];
  phoneVoices: SpeechSynthesisVoice[];
  link: PhoneLink;
  linked: boolean; // the PC answers right now
  onLink: (l: PhoneLink) => void;
  onSave: (l: PhoneLink) => void;
  onScan: () => void;
  onForget: () => void;
  adhd: boolean | null; // null: kept on the PC, which isn't there
  onAdhd: (on: boolean) => void;
  supporter: License | null;
  onKey: (key: string) => Promise<boolean>;
  onSupport: () => void;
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
    title.current?.focus({ preventScroll: true }); // a screen reader says where you are
  }, [page]);
  useEffect(() => {
    if (page !== 'voice' || p.linked) return;
    let alive = true;
    void listNativeVoices().then((list) => {
      if (alive) setNativeVoices(list);
    });
    return () => {
      alive = false;
    };
  }, [page, p.linked]);

  const clouds = cloudNames(link);
  const version = p.updates.mine.split('-')[0];
  const found = p.updates.update?.version;
  const male = s.kokoroVoice[1] === 'm';
  const activeProfile = resolveVoiceProfile(s.voiceProfile, s.engine, s.ultronFx, male);
  const voiceName = !p.linked || s.engine !== 'browser' ? activeProfile.name : 'Phone voice';
  const es = s.lang.startsWith('es');
  const langPrefix = s.lang.split('-')[0].toLowerCase();
  const filteredNative = nativeVoices.filter((v) => v.locale.toLowerCase().startsWith(langPrefix));
  const shownNative = filteredNative.length ? filteredNative : nativeVoices;

  const previewProfile = (prof: typeof activeProfile) => {
    const sample = es
      ? `Soy ${prof.name === 'Ultron Neural' || prof.name === 'Ultron Prime' ? 'Axis Utron' : prof.name}. Todos los sistemas de tu Poco F8 Pro están bajo control.`
      : `I am ${prof.name}. All systems on your Android device are online.`;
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
        <button className="ph-ico" onClick={() => go(pageBefore(page))} aria-label={page === 'menu' ? 'Close settings' : 'Back'}><ArrowLeft size={24} /></button>
        <h2 id="ps-title" ref={title} tabIndex={-1}>{TITLES[page]}</h2>
      </header>
      <div className="ps-page" key={page}>
        {page === 'menu' && (
          <>
            <Card>
              <Row icon={Cpu} name="Android & HyperOS 4.0" now="Poco F8 Pro controls, permissions & telemetry" onClick={() => go('hyperos')} />
              <Row icon={KeyRound} name="AI and keys" now={clouds.join(', ') || (gemma?.state === 'ready' ? 'Gemma on this phone' : 'Add a free key')} onClick={() => go('ai')} />
              <Row icon={Monitor} name="Your PC" now={link.standalone ? 'Not used' : p.linked ? 'Linked' : link.address && link.key ? 'Not answering' : 'Not linked yet'} onClick={() => go('pc')} />
            </Card>
            <Card>
              <Row icon={AudioLines} name="Voice and language" now={`${voiceName}, ${LANGS[s.lang]}`} onClick={() => go('voice')} />
              <Row icon={MessageSquareText} name="Conversation" now={`${s.replyStyle === 'short' ? 'Short' : 'Detailed'} replies${s.callMe ? `, calls you ${s.callMe}` : ''}`} onClick={() => go('talk')} />
              <Row icon={Palette} name="Look and theme" now={`${LOOKS.find(([l]) => l === lookOf(s))?.[1]}, ${p.accents[s.accent].label}`} onClick={() => go('look')} />
            </Card>
            <Card>
              <Row icon={Sparkles} name="Axis Pro & Pilot" now={es ? 'Activado · Todas las funciones Pro liberadas' : 'Unlocked · All Pro & Pilot features active'} onClick={() => go('support')} />
              <Row icon={CircleHelp} name="About and help" now={found ? `Version ${found} is ready for you` : `Version ${version}`} dot={!!found} onClick={() => go('about')} />
            </Card>
          </>
        )}

        {page === 'hyperos' && <PhoneSystemPanel lang={s.lang} onApprovals={p.onApprovals} />}

        {page === 'ai' && (
          <>
            <div className="pu ps-pu"><KeyStep link={link} onSave={p.onSave} /></div>
            <Card>
              <Row name="Gemma on this phone" now={gemma?.state === 'ready' ? 'Ready, works without internet' : 'Private and free, no key. 2.5 GB'} onClick={() => go('gemma')} />
              <Row name="Another AI" now={link.cloudKey ? 'Key added' : 'Any service with an OpenAI-style address'} onClick={() => go('other')} />
            </Card>
          </>
        )}
        {page === 'gemma' && <div className="pu ps-pu"><GemmaStep link={link} gemma={gemma} onSave={p.onSave} /></div>}
        {page === 'other' && <OtherAi link={link} onChange={p.onLink} onSave={p.onSave} />}

        {page === 'pc' && (
          <>
            <PhoneLinkSettings link={link} linked={p.linked} onChange={p.onLink} onSave={p.onSave} onScan={p.onScan} onForget={p.onForget} />
            {p.linked && (
              <label>
                Your PC answers with
                <select value={s.model} onChange={(e) => update({ model: e.target.value as Settings['model'] })}>
                  <option value="ultron-free">Cloud first (fast, free)</option>
                  <option value="qwen3.5:2b">Its own AI only (private, slower)</option>
                </select>
              </label>
            )}
          </>
        )}

        {page === 'voice' && (
          <>
            <label>
              Language you speak
              <select value={s.lang} onChange={(e) => update({ lang: e.target.value as Settings['lang'], nativeVoice: '' })}>
                {(Object.keys(LANGS) as Settings['lang'][]).map((l) => <option key={l} value={l}>{LANGS[l]}</option>)}
              </select>
            </label>
            {!p.linked ? (
              <>
                <div className="ps-vlib">
                  <div className="ps-vlib-head">
                    <b>{es ? 'Librería de voces IA (flujo nativo)' : 'Modern AI Voice Library (native flow)'}</b>
                    <small>{es ? 'Streaming frase a frase de baja latencia + DSP Ultron / Estudio IA' : 'Low-latency sentence streaming + Ultron / AI Studio DSP'}</small>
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
                            aria-label={`Preview ${v.name}`}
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
                      name={es ? 'Voz HD Neural en nube (OpenAI PCM)' : 'Cloud Neural HD Voice (OpenAI PCM)'}
                      now={es ? 'Flujo PCM 24 kHz en tiempo real con respaldo offline automático' : 'Real-time 24 kHz PCM streaming with automatic offline fallback'}
                      on={!!s.cloudTts}
                      onFlip={(on) => update({ cloudTts: on })}
                    />
                  </Card>
                )}

                {shownNative.length > 0 && (
                  <label>
                    {es ? 'Motor de voz neural del dispositivo' : 'Device neural voice base'}
                    <select value={s.nativeVoice || ''} onChange={(e) => update({ nativeVoice: e.target.value })}>
                      <option value="">{es ? 'Automática (mejor voz HD del idioma)' : 'Auto (best HD voice for language)'}</option>
                      {shownNative.map((v) => (
                        <option key={v.name} value={v.name}>
                          {v.label} {v.gender === 'male' ? '♂' : v.gender === 'female' ? '♀' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <button
                  type="button"
                  className="ph-start"
                  onClick={() => previewProfile(activeProfile)}
                >
                  {es ? `Probar voz: ${activeProfile.name}` : `Test voice: ${activeProfile.name}`}
                </button>
              </>
            ) : (
              <>
                <label>
                  Voice engine
                  <select value={s.engine} onChange={(e) => update({ engine: e.target.value as Settings['engine'] })}>
                    <option value="ultron">Ultron (deep, metallic)</option>
                    <option value="browser">Phone voice (clean)</option>
                    <option value="kokoro">Kokoro (your PC, about 3 s per sentence)</option>
                  </select>
                </label>
                {s.engine === 'browser' ? (
                  <label>
                    Voice
                    <select value={s.browserVoice} onChange={(e) => update({ browserVoice: e.target.value })}>
                      <option value="">Auto (best British voice)</option>
                      {p.phoneVoices.filter((v) => /^en/i.test(v.lang)).map((v) => <option key={v.name} value={v.name}>{v.name} · {v.lang}</option>)}
                    </select>
                  </label>
                ) : (
                  <label>
                    Voice
                    <select value={s.kokoroVoice} onChange={(e) => update({ kokoroVoice: e.target.value })}>
                      {p.pcVoices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                    </select>
                  </label>
                )}
              </>
            )}
            <label>
              <span>Speaking speed <output>{s.rate.toFixed(2)}×</output></span>
              <input type="range" min="0.7" max="1.5" step="0.05" value={s.rate} onChange={(e) => update({ rate: Number(e.target.value) })} />
            </label>
            <Card>
              <Switch name="Say “Ultron” to start" now="Follow-ups within 30 seconds don’t need it" on={s.wakeWord} onFlip={(on) => update({ wakeWord: on })} />
            </Card>
          </>
        )}

        {page === 'talk' && (
          <>
            <Pick name="Replies" now={s.replyStyle} from={[['short', 'Short'], ['detailed', 'Detailed']]} onPick={(v) => update({ replyStyle: v })} />
            <label>
              Ultron calls you
              <input value={s.callMe} onChange={(e) => update({ callMe: e.target.value })} placeholder="sir" />
            </label>
            <label>
              Who made it, when someone asks
              <input value={s.creator} onChange={(e) => update({ creator: e.target.value })} placeholder="Your name" />
              <small>Stays on this phone.</small>
            </label>
            {p.adhd !== null && (
              <Card>
                <Switch name="ADHD mode" now="Short answers, the next step first, one step at a time. Kept on your PC" on={p.adhd} onFlip={p.onAdhd} />
              </Card>
            )}
          </>
        )}

        {page === 'look' && (
          <>
            <fieldset>
              <legend>Your default look</legend>
              <Card>
                {LOOKS.map(([l, name, about]) => (
                  <label key={l} className="ps-row">
                    <span><b>{name}</b><small>{about}</small></span>
                    <input type="radio" name="look" checked={lookOf(s) === l} onChange={() => p.onLook(l === 'humanoid' ? 'humanoid' : 'orb', l === 'humanoid' ? s.orb : l)} />
                  </label>
                ))}
              </Card>
            </fieldset>
            <p className="jv-hint">Ultron opens with this one. Say “humanoid mode” or “orb mode”, or tap the figure at the top, to change it for now.</p>
            <fieldset>
              <legend>Colour <output>{p.accents[s.accent].label}</output></legend>
              <div className="jv-swatches">
                {(Object.keys(p.accents) as Settings['accent'][]).map((k) => (
                  <button key={k} className={s.accent === k ? 'on' : ''} style={{ '--sw': p.accents[k].c } as CSSProperties} onClick={() => update({ accent: k })} aria-label={p.accents[k].label} aria-pressed={s.accent === k} />
                ))}
              </div>
            </fieldset>
          </>
        )}

        {page === 'support' && <AxisProPage lang={s.lang} onApprovals={p.onApprovals} />}

        {page === 'about' && (
          <>
            <UpdateRow s={p.updates} />
            <Card>
              <Row name="What’s new" now="What changed in each version" onClick={() => go('notes')} />
              <Row name="What you can say" now="Examples for everything Ultron does" onClick={() => go('help')} />
            </Card>
            <Links from={[['problem', 'Report a problem', 'Opens GitHub. Never post your AI keys'], ['privacy', 'Privacy', 'What leaves your phone, and where it goes'], ['star', 'Source code', 'Open source, by Nitish and contributors'], ['credits', 'Credits', 'The projects Pilot builds on']]} />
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
                <h3 id={`v${n.version}`}>Version {n.version}{n.version === version && <small>You have this one</small>}</h3>
                <Card><Changes notes={n} /></Card>
              </section>
            ))}
            <Links from={[['releases', 'All versions', 'On GitHub']]} />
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
        <h2 id="ps-new">What’s new in {notes.version}</h2>
        <div className="ps-scroll" tabIndex={0} role="group" aria-label="Changes"><Changes notes={notes} /></div>
        <button className="ph-start" autoFocus onClick={onClose}>Got it</button>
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

/** One of two: both are in sight, one tap. */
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
        <button className="jv-reset" onClick={() => setStep('ask')}>Reset settings</button>
        {step && <p className="jv-hint" role="status">Done. Everything is back to how it came.</p>}
      </>
    );
  return (
    <div className="ps-ask" role="alertdialog" aria-label="Reset settings?">
      <p>Voice, language, conversation, look and colour go back to how they came. Your AI keys, PC link and memory stay.</p>
      <button className="jv-reset jv-go" onClick={() => (onReset(), setStep('done'))}>Yes, reset</button>
      <button className="jv-reset" autoFocus onClick={() => setStep('')}>Cancel</button>
    </div>
  );
}

function AxisProPage({ lang, onApprovals }: { lang: string; onApprovals?: () => void }) {
  const es = lang.startsWith('es');
  const features = es
    ? [
        ['Axis Pilot Táctil (EdgeGuard)', 'Control completo de apps, gestos, toques inteligentes, capturas y bloqueo sin ventanas de pago.'],
        ['Agente HyperOS 4.0 (Poco F8 Pro)', 'Telemetría en vivo, brillo, No Molestar, linterna, notificaciones con privacidad OTP y AutoStart.'],
        ['Librería de Voces IA (Flujo Nativo)', '8 perfiles modernos (Ultron Neural, Ultron Prime, Axis, Nova, Orion, Aria) + voces HD del dispositivo + OpenAI PCM.'],
        ['Visión IA y Gemma Offline', 'Análisis de cámara en vivo, reconocimiento dual y modelo Gemma 4 E2B 100% local en tu teléfono.'],
      ]
    : [
        ['Axis Pilot Touch Engine (EdgeGuard)', 'Full app automation, smart gestures, screenshots and lock with zero paywalls or nags.'],
        ['HyperOS 4.0 System Agent', 'Live telemetry, brightness, DND, flashlight, OTP-masked notifications & AutoStart deep links.'],
        ['Modern AI Voice Library (Native Flow)', '8 curated AI voice profiles (Ultron Neural, Axis, Nova, Orion, Aria) + device HD voices + OpenAI PCM.'],
        ['Live Vision & Offline Gemma', 'Real-time camera understanding and 100% local on-device Gemma 4 E2B support.'],
      ];
  return (
    <>
      <div className="ps-pro-hero">
        <span className="ps-pro-badge">
          <Sparkles size={14} /> {es ? 'AXIS PRO · TODO LIBERADO' : 'AXIS PRO · FULLY UNLOCKED'}
        </span>
        <p>
          {es
            ? 'Todas las herramientas Pro y Pilot están integradas y activas permanentemente dentro de Axis Utron.'
            : 'Every Pro and Pilot capability is integrated and permanently active inside Axis Utron.'}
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
          {es ? 'Abrir Centro de Aprobación HyperOS 4.0' : 'Open HyperOS 4.0 Approval Center'}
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
/* narrow phones, big text: the colours wrap */
.jv-phone .ps .jv-swatches{flex-wrap:wrap;justify-content:flex-start;gap:12px}
@media (prefers-reduced-motion:reduce){.jv-phone .jv-drawer.ps,.ps-page{animation:none}}
`;

