/**
 * Unified Google Workspace client for AXIS Fase 2 (dragonFly Systems · Eduardo Pecchio).
 *
 * Uses ONE single Google OAuth2 authorization covering Drive, Gmail, Calendar, Docs, Sheets, and Slides.
 * All network requests are strictly gated by the global Green/Red Internet Bulb (`isInternetEnabled()`).
 */
import { isInternetEnabled } from './axisControlCenter';

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/calendar.events',
].join(' ');

const LS_TOKEN = 'axis.google.unified.token';

export function getUnifiedGoogleToken(): string {
  try {
    return (localStorage.getItem(LS_TOKEN) || '').trim();
  } catch {
    return '';
  }
}

export function saveUnifiedGoogleToken(token: string): void {
  try {
    const clean = token.trim();
    if (clean) localStorage.setItem(LS_TOKEN, clean);
    else localStorage.removeItem(LS_TOKEN);
  } catch {
    /* ignore */
  }
}

function authHeaders(token?: string): HeadersInit {
  const t = (token ?? getUnifiedGoogleToken()).trim();
  return {
    Authorization: `Bearer ${t}`,
    'Content-Type': 'application/json',
  };
}

export type GmailSummary = { id: string; snippet: string };

/** Reads the latest emails from Gmail using the single unified Google token. */
export async function listRecentEmails(maxResults = 5): Promise<GmailSummary[]> {
  if (!isInternetEnabled()) throw new Error('Modo offline activo (bombillo rojo).');
  const token = getUnifiedGoogleToken();
  if (!token) throw new Error('Conecta tu cuenta de Google en Ajustes.');
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}`, {
    headers: authHeaders(token),
  });
  if (!r.ok) throw new Error(`Gmail HTTP ${r.status}`);
  const data = (await r.json()) as { messages?: Array<{ id: string }> };
  const ids = (data.messages ?? []).slice(0, maxResults).map((m) => m.id);
  const out: GmailSummary[] = [];
  for (const id of ids) {
    const mr = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=minimal`, {
      headers: authHeaders(token),
    });
    if (mr.ok) {
      const md = (await mr.json()) as { snippet?: string };
      out.push({ id, snippet: md.snippet ?? '' });
    }
  }
  return out;
}

export type CalendarEventItem = { id: string; summary: string; start: string };

/** Lists upcoming events from Google Calendar using the single unified Google token. */
export async function listUpcomingCalendarEvents(maxResults = 8): Promise<CalendarEventItem[]> {
  if (!isInternetEnabled()) throw new Error('Modo offline activo (bombillo rojo).');
  const token = getUnifiedGoogleToken();
  if (!token) throw new Error('Conecta tu cuenta de Google en Ajustes.');
  const timeMin = encodeURIComponent(new Date().toISOString());
  const r = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=${maxResults}&singleEvents=true&orderBy=startTime&timeMin=${timeMin}`,
    { headers: authHeaders(token) },
  );
  if (!r.ok) throw new Error(`Calendar HTTP ${r.status}`);
  const d = (await r.json()) as { items?: Array<{ id: string; summary?: string; start?: { dateTime?: string; date?: string } }> };
  return (d.items ?? []).map((e) => ({
    id: e.id,
    summary: e.summary ?? 'Evento',
    start: e.start?.dateTime ?? e.start?.date ?? '',
  }));
}

/** Creates an event in Google Calendar using the single unified Google token. */
export async function createGoogleCalendarEvent(params: {
  summary: string;
  description?: string;
  startIso: string;
  endIso: string;
}): Promise<CalendarEventItem> {
  if (!isInternetEnabled()) throw new Error('Modo offline activo (bombillo rojo).');
  const token = getUnifiedGoogleToken();
  if (!token) throw new Error('Conecta tu cuenta de Google en Ajustes.');
  const r = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({
      summary: params.summary,
      description: params.description ?? '',
      start: { dateTime: params.startIso },
      end: { dateTime: params.endIso },
    }),
  });
  if (!r.ok) throw new Error(`Calendar create HTTP ${r.status}`);
  const d = (await r.json()) as { id: string; summary?: string; start?: { dateTime?: string } };
  return { id: d.id, summary: d.summary ?? params.summary, start: d.start?.dateTime ?? params.startIso };
}
