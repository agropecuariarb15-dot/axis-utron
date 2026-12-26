/**
 * Fast parallel web search router for AXIS v2.1.0 (dragonFly Systems · Eduardo Pecchio).
 *
 * Races lightweight JSON APIs in parallel (Wikipedia REST, Wikipedia Search, DuckDuckGo Instant Answer)
 * with a strict 2.5s timeout, gated by the global Green/Red Internet Bulb (`isInternetEnabled()`).
 * Results are injected into the volatile tail of the prompt so the LLM answers immediately
 * on the first turn without forgetting to emit a tool tag.
 */
import { isInternetEnabled } from './axisControlCenter';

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

async function searchWikiSummary(query: string): Promise<FastSearchHit> {
  const slug = encodeURIComponent(query.trim().replace(/\s+/g, '_'));
  const r = await withTimeout(`https://es.wikipedia.org/api/rest_v1/page/summary/${slug}`);
  if (!r.ok) throw new Error(`wiki-summary ${r.status}`);
  const d = (await r.json()) as { title?: string; extract?: string; content_urls?: { desktop?: { page?: string } } };
  if (!d.extract) throw new Error('empty');
  return { source: 'Wikipedia', title: d.title || query, snippet: d.extract.slice(0, 700), url: d.content_urls?.desktop?.page };
}

async function searchWikiApi(query: string): Promise<FastSearchHit> {
  const q = encodeURIComponent(query);
  const r = await withTimeout(`https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q}&utf8=&format=json&origin=*&srlimit=3`);
  if (!r.ok) throw new Error(`wiki-api ${r.status}`);
  const d = (await r.json()) as { query?: { search?: Array<{ title: string; snippet: string }> } };
  const hits = d.query?.search ?? [];
  if (!hits.length) throw new Error('empty');
  const snippet = hits
    .map((h) => `${h.title}: ${h.snippet.replace(/<[^>]+>/g, '')}`)
    .join(' | ')
    .slice(0, 750);
  return { source: 'Wikipedia Search', title: hits[0].title, snippet };
}

async function searchDuckDuckGo(query: string): Promise<FastSearchHit> {
  const q = encodeURIComponent(query);
  const r = await withTimeout(`https://api.duckduckgo.com/?q=${q}&format=json&no_html=1&skip_disambig=1`);
  if (!r.ok) throw new Error(`ddg ${r.status}`);
  const d = (await r.json()) as { Heading?: string; AbstractText?: string; AbstractURL?: string };
  if (!d.AbstractText) throw new Error('empty');
  return { source: 'DuckDuckGo', title: d.Heading || query, snippet: d.AbstractText.slice(0, 700), url: d.AbstractURL };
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

/**
 * Races lightweight JSON search APIs in parallel and returns a compact prompt block
 * with the fastest hit (typically 150–400 ms). Returns empty string when Offline or no hit.
 */
export async function fastWebSearch(query: string): Promise<string> {
  if (!isInternetEnabled() || !query.trim()) return '';
  try {
    const hit = await firstFulfilled([
      searchWikiSummary(query),
      searchWikiApi(query),
      searchDuckDuckGo(query),
    ]);
    return (
      `\n\n[RESULTADOS WEB EN VIVO (${hit.source}) — query: "${query}"]\n` +
      `${hit.title}: ${hit.snippet}\n` +
      `Responde directamente al usuario usando estos datos en español (NO digas "voy a buscar", ya buscaste).`
    );
  } catch {
    return '';
  }
}
