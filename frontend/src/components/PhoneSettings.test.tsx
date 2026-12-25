import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: async () => ({ state: 'none', done: 0 }) }));
vi.mock('./PhoneVision', () => ({ CAM_CSS: '', openCam: vi.fn() }));
import { loadLink } from '../lib/phone';
import { pageBefore, PhoneSettings, WhatsNew, type SettingsPage } from './PhoneSettings';
import { NOTES } from '../lib/releaseNotes';

type Props = Parameters<typeof PhoneSettings>[0];
const settings: Props['settings'] = {
  accent: 'ultron',
  ears: 'browser',
  lang: 'es-419',
  engine: 'browser',
  voiceProfile: 'axis_natural',
  browserVoice: '',
  kokoroVoice: 'bm_george',
  rate: 1.04,
  model: 'ultron-free',
  replyStyle: 'short',
  callMe: 'Eduardo',
  creator: 'Eduardo Pecchio',
  autoListen: false,
  wakeWord: false,
  sensitivity: 3,
  pauseMs: 1600,
  bargeIn: true,
  look: 'orb',
  orb: 'neural',
};
const quiet: Props['updates'] = { mine: '2.0.1', update: null, step: 'none', percent: 0, error: '', open: false, close: vi.fn(), go: vi.fn(), show: vi.fn(), check: vi.fn() };
const color = (label: string) => ({ label, c: '#f00' });
const html = (page: SettingsPage, more: Partial<Props> = {}) =>
  renderToStaticMarkup(
    <PhoneSettings
      page={page}
      onPage={vi.fn()}
      settings={settings}
      update={vi.fn()}
      onReset={vi.fn()}
      onLook={vi.fn()}
      accents={{ ultron: color('AXIS rojo'), neon: color('Azul neón'), arc: color('Cian arco'), crimson: color('Carmesí'), gold: color('Dorado'), emerald: color('Esmeralda'), violet: color('Violeta') }}
      link={loadLink()}
      onLink={vi.fn()}
      onSave={vi.fn()}
      supporter={{ who: 'AXIS Pro', exp: '2099-12-31' }}
      updates={quiet}
      {...more}
    />,
  ).replace(/<style>.*?<\/style>/gs, '');

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
});

it('lists every Android-only AXIS topic with zero PC clutter', () => {
  const menu = html('menu');
  const names = [...menu.matchAll(/<b>(.*?)<\/b>/g)].map((m) => m[1]);
  expect(names).toEqual(['Android y HyperOS 4.0', 'Memoria y Google Drive', 'IA y llaves', 'Voz e idioma', 'Conversación', 'Apariencia y tema', 'Open-Axis Pro', 'Acerca de y ayuda']);
  for (const now of ['Agrega una llave gratis', 'AXIS Natural, Español (Latinoamérica)', 'Respuestas cortas, te llama Eduardo', 'Orbe neural, AXIS rojo', 'Versión 2.0.1']) expect(menu).toContain(now);
  expect(menu).not.toContain('Your PC');
  expect(menu).not.toMatch(/ultron/i);
});

it('marks About and help when a new version is out', () => {
  const update = { version: '1.5.1', url: '', sha256: '', mb: 38, news: [] } as unknown as Props['updates']['update'];
  expect(html('menu', { updates: { ...quiet, update } })).toContain('Versión 1.5.1 disponible');
});

it('keeps every Android setting reachable', () => {
  const on: [SettingsPage, string[], Partial<Props>?][] = [
    ['hyperos', ['Android y HyperOS 4.0', 'HyperOS 4.0']],
    ['memory', ['MEMORIA CERO OLVIDOS', 'Google Drive REST v3', 'Exportar respaldo local']],
    ['ai', ['OpenRouter', 'NVIDIA', 'Google', 'Claude', 'OpenAI', 'Gemma en este Android', 'Otra IA']],
    ['gemma', ['Download (2.5 GB']],
    ['other', ['API key', 'Model', 'API address']],
    ['voice', ['Idioma principal', 'AXIS Natural', 'AXIS Neural', 'Nova Neural', 'Velocidad al hablar', 'Di “AXIS” para activar']],
    ['talk', ['Estilo de respuestas', 'Cómo te llama AXIS', 'Creador de AXIS']],
    ['look', ['Orbe neural', 'Orbe de red', 'Humanoide', 'aria-label="Violeta"']],
    ['support', ['OPEN-AXIS PRO', 'Eduardo Pecchio', 'Solo para Android']],
    ['about', ['Buscar actualizaciones', 'Novedades', 'Qué puedes pedir a AXIS', 'Reportar un problema', 'Privacidad', 'Créditos open-source', 'Restablecer ajustes']],
    ['notes', NOTES.map((n) => `Versión ${n.version}`)],
  ];
  for (const [page, texts, more] of on) for (const t of texts) expect(html(page, more), page).toContain(t);
});

it('goes back one page at a time', () => {
  expect(pageBefore('notes')).toBe('about');
  expect(pageBefore('gemma')).toBe('ai');
  expect(pageBefore('look')).toBe('menu');
  expect(pageBefore('menu')).toBeNull();
});

it('tells what is new after an update', () => {
  const card = renderToStaticMarkup(<WhatsNew notes={NOTES[0]} onClose={vi.fn()} />);
  expect(card).toContain(`Novedades en AXIS ${NOTES[0].version}`);
  for (const [name] of NOTES[0].items) expect(card).toContain(name);
});
