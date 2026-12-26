/**
 * Vane-inspired fast web search engine for AXIS v3.1.0 (dragonFly Systems).
 *
 * Adds:
 * - Optional SearxNG JSON endpoint (`axis.searxng.url`) for real multi-engine results
 * - 3 search modes: `speed` (Rápido), `balanced` (Balanceado), `quality` (Profundo)
 * - Domain search (`site:example.com`)
 * - Numbered citations `[1]`, `[2]` + strict anti-hallucination prompt rules
 * - Always respects the global Green/Red Internet Bulb (`isInternetEnabled()`)
 */
import { isInternetEnabled } from './axisControlCenter';

export type SearchMode = 'speed' | 'balanced' | 'quality';

const LS_SEARCH_MODE = 'axis.search.mode';
const LS_SEARXNG_URL = 'axis.searxng.url';

export function getSearchMode(): SearchMode {
  try {
    const v = localStorage.getItem(LS_SEARCH_MODE);
    return v === 'speed' || v === 'quality' ? v : 'balanced';
  } catch {
    return 'balanced';
  }
}

export function setSearchMode(mode: SearchMode): SearchMode {
  try {
    localStorage.setItem(LS_SEARCH_MODE, mode);
  } catch {
    /* ignore */
  }
  return mode;
}

export function getSearxngUrl(): string {
  try {
    return (localStorage.getItem(LS_SEARXNG_URL) || '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function setSearxngUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) localStorage.setItem(LS_SEARXNG_URL, clean);
    else localStorage.removeItem(LS_SEARXNG_URL);
  } catch {
    /* ignore */
  }
}

export type FastSearchHit = {
  source: string;
  title: string;
  snippet: string;
  url?: string;
};

const SEARCH_PATTERNS: RegExp[] = [
  /^(?:por\s+favor\s+)?(?:busca|buscar|investiga|investigar|consulta|averigua)(?:\s+en\s+internet|\s+en\s+la\s+web|\s+en\s+google)?(?:\s+sobre|\s+acerca\s+de)?\s+(.+)$/i,
  /^(?:please\s+)?(?:search|look\s+up|find\s+info)(?:\s+online|\s+on\s+the\s+web)?(?:\s+for|\s+about)?\s+(.+)$/i,
  /^(?:noticias\s+(?:de|sobre)|últimas\s+noticias\s+de)\s+(.+)$/i,
];

/** Extracts a clean search query if the user explicitly asks AXIS to search the web. */
export function extractSearchIntent(text: string): string | null {
  const clean = text.trim().replace(/[?!.]+$/g, '').trim();
  if (clean.length < 4) return null;
  for (const re of SEARCH_PATTERNS) {
    const m = clean.match(re);
    if (m && m[1]?.trim().length >= 2) {
      return m[1].trim().slice(0, 140);
    }
  }
  return null;
}

function withTimeout(url: string, ms = 2500): Promise<Response> {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { signal: ctrl.signal }).finally(() => clearTimeout(id));
}

async function searchSearxng(query: string, limit: number): Promise<FastSearchHit[]> {
  const base = getSearxngUrl();
  if (!base) throw new Error('no searxng');
  const q = encodeURIComponent(query);
  const r = await withTimeout(`${base}/search?q=${q}&format=json&language=es`, 3500);
  if (!r.ok) throw new Error(`searxng ${r.status}`);
  const d = (await r.json()) as { results?: Array<{ title?: string; content?: string; url?: string; engine?: string }> };
  const rows = (d.results ?? []).slice(0, limit).filter((x) => x.title && (x.content || x.url));
  if (!rows.length) throw new Error('empty');
  return rows.map((x) => ({
    source: x.engine || 'SearxNG',
    title: x.title || query,
    snippet: (x.content || '').slice(0, 420),
    url: x.url,
  }));
}

async function searchWikiSummary(query: string): Promise<FastSearchHit[]> {
  const slug = encodeURIComponent(query.trim().replace(/\s+/g, '_'));
  const r = await withTimeout(`https://es.wikipedia.org/api/rest_v1/page/summary/${slug}`);
  if (!r.ok) throw new Error(`wiki-summary ${r.status}`);
  const d = (await r.json()) as { title?: string; extract?: string; content_urls?: { desktop?: { page?: string } } };
  if (!d.extract) throw new Error('empty');
  return [{ source: 'Wikipedia', title: d.title || query, snippet: d.extract.slice(0, 700), url: d.content_urls?.desktop?.page }];
}

async function searchWikiApi(query: string, limit: number): Promise<FastSearchHit[]> {
  const q = encodeURIComponent(query);
  const r = await withTimeout(`https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q}&utf8=&format=json&origin=*&srlimit=${limit}`);
  if (!r.ok) throw new Error(`wiki-api ${r.status}`);
  const d = (await r.json()) as { query?: { search?: Array<{ title: string; snippet: string }> } };
  const hits = d.query?.search ?? [];
  if (!hits.length) throw new Error('empty');
  return hits.map((h) => ({
    source: 'Wikipedia',
    title: h.title,
    snippet: h.snippet.replace(/<[^>]+>/g, '').slice(0, 320),
    url: `https://es.wikipedia.org/wiki/${encodeURIComponent(h.title.replace(/ /g, '_'))}`,
  }));
}

async function searchDuckDuckGo(query: string): Promise<FastSearchHit[]> {
  const q = encodeURIComponent(query);
  const r = await withTimeout(`https://api.duckduckgo.com/?q=${q}&format=json&no_html=1&skip_disambig=1`);
  if (!r.ok) throw new Error(`ddg ${r.status}`);
  const d = (await r.json()) as { Heading?: string; AbstractText?: string; AbstractURL?: string };
  if (!d.AbstractText) throw new Error('empty');
  return [{ source: 'DuckDuckGo', title: d.Heading || query, snippet: d.AbstractText.slice(0, 700), url: d.AbstractURL }];
}

function firstFulfilled<T>(tasks: Promise<T>[]): Promise<T> {
  return new Promise((resolve, reject) => {
    let left = tasks.length;
    if (!left) return reject(new Error('empty'));
    for (const p of tasks) {
      p.then(resolve, () => {
        if (--left === 0) reject(new Error('all failed'));
      });
    }
  });
}

async function searchWithGeminiGrounding(query: string, apiKey: string): Promise<string> {
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey.trim())}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: `Busca en Google información real, actual y verificada en español sobre: ${query}. Lista datos reales concretos (nombres, direcciones, reseñas o fuentes si aplica).` }],
          },
        ],
        tools: [{ google_search: {} }],
      }),
    },
  );
  if (!r.ok) throw new Error(`gemini-grounding ${r.status}`);
  const d = (await r.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      groundingMetadata?: { groundingChunks?: Array<{ web?: { title?: string; uri?: string } }> };
    }>;
  };
  const cand = d.candidates?.[0];
  const text = (cand?.content?.parts ?? []).map((p) => p.text ?? '').join('\n').trim();
  if (!text) throw new Error('empty grounding');
  const sources = (cand?.groundingMetadata?.groundingChunks ?? [])
    .map((c) => c.web)
    .filter((w): w is { title?: string; uri?: string } => Boolean(w?.uri))
    .slice(0, 5)
    .map((w, i) => `[${i + 1}] ${w.title || w.uri} (${w.uri})`)
    .join('\n');
  return (
    `\n\n[RESULTADOS REALES DE GOOGLE SEARCH GROUNDING — query: "${query}"]\n` +
    `${text.slice(0, 2200)}\n` +
    (sources ? `Fuentes:\n${sources}\n` : '') +
    `Responde directamente en español usando estos datos reales y cita las fuentes con [1], [2].`
  );
}

/**
 * Races lightweight JSON search APIs in parallel (plus optional SearxNG) and prioritizes
 * native Gemini `google_search` Grounding when a Google API key is configured.
 */
export async function fastWebSearch(query: string, mode: SearchMode = getSearchMode(), geminiKey?: string): Promise<string> {
  if (!isInternetEnabled() || !query.trim()) return '';
  if (geminiKey?.trim()) {
    try {
      return await searchWithGeminiGrounding(query, geminiKey);
    } catch {
      /* fall back to parallel JSON search below */
    }
  }
  const limit = mode === 'speed' ? 2 : mode === 'quality' ? 5 : 3;
  try {
    const tasks: Promise<FastSearchHit[]>[] = [
      searchWikiSummary(query),
      searchWikiApi(query, limit),
      searchDuckDuckGo(query),
    ];
    if (getSearxngUrl()) tasks.unshift(searchSearxng(query, limit));

    const hits = await firstFulfilled(tasks);
    const cited = hits
      .slice(0, limit)
      .map((h, i) => `[${i + 1}] ${h.title}${h.url ? ` (${h.url})` : ''}: ${h.snippet}`)
      .join('\n');

    return (
      `\n\n[RESULTADOS WEB VERIFICADOS — modo: ${mode} — query: "${query}"]\n` +
      `${cited}\n` +
      `REGLAS ANTI-ALUCINACIÓN (estilo Vane): Responde directamente en español usando ÚNICAMENTE estos datos y cita las fuentes con [1], [2], etc. ` +
      `Si los resultados no contienen lo que pidió el usuario (ej. locales específicos sin datos reales), dilo claramente y NO inventes nombres ni direcciones.`
    );
  } catch {
    return (
      `\n\n[BÚSQUEDA WEB SIN RESULTADOS VERIFICADOS — query: "${query}"]\n` +
      `No inventes nombres, direcciones ni precios. Indica con honestidad que no encontraste resultados verificados para esta consulta.`
    );
  }
}
