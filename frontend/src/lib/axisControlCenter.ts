/**
 * AXIS v2.0.0 Control Center state & helpers (dragonFly Systems · Eduardo Pecchio).
 *
 * Manages:
 * - Global Internet Bulb (Green = Online / Red = Offline Local-Only kill switch)
 * - User-selected folder reference (SAF tree URI label / Documents path)
 * - Unified Google Workspace ecosystem hub (Drive, Gmail, Calendar, Docs, Sheets, Slides)
 */
import { onPhone } from './phone';
import { getDriveStatus, type AxisDriveStatus } from './axisMemory';

const LS_INTERNET = 'axis.internet.enabled';
const LS_FOLDER = 'axis.user.folder';

export type AxisUserFolder = {
  name: string;
  uri: string;
  updatedAt: number;
};

export type WorkspaceService = {
  id: 'drive' | 'gmail' | 'calendar' | 'docs' | 'sheets' | 'slides';
  name: string;
  desc: string;
  url: string;
};

export const GOOGLE_WORKSPACE_SERVICES: WorkspaceService[] = [
  { id: 'drive', name: 'Drive', desc: 'MEMORY.md, historiales y respaldos', url: 'https://drive.google.com' },
  { id: 'gmail', name: 'Gmail', desc: 'Correo y resúmenes inteligentes', url: 'https://mail.google.com' },
  { id: 'calendar', name: 'Calendar', desc: 'Agenda, eventos y recordatorios', url: 'https://calendar.google.com' },
  { id: 'docs', name: 'Docs', desc: 'Documentos creados por AXIS', url: 'https://docs.google.com' },
  { id: 'sheets', name: 'Sheets', desc: 'Hojas de cálculo y reportes', url: 'https://sheets.google.com' },
  { id: 'slides', name: 'Slides', desc: 'Presentaciones y resúmenes', url: 'https://slides.google.com' },
];

export function isInternetEnabled(): boolean {
  try {
    const raw = localStorage.getItem(LS_INTERNET);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function setInternetEnabled(enabled: boolean): boolean {
  try {
    localStorage.setItem(LS_INTERNET, enabled ? '1' : '0');
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent('axis:internet-changed', { detail: enabled }));
  return enabled;
}

export function getSavedUserFolder(): AxisUserFolder | null {
  try {
    const raw = localStorage.getItem(LS_FOLDER);
    return raw ? (JSON.parse(raw) as AxisUserFolder) : null;
  } catch {
    return null;
  }
}

export function saveUserFolder(folder: AxisUserFolder | null): void {
  try {
    if (folder) localStorage.setItem(LS_FOLDER, JSON.stringify(folder));
    else localStorage.removeItem(LS_FOLDER);
  } catch {
    /* ignore */
  }
}

export function openExternalWorkspace(url: string): void {
  if (!isInternetEnabled()) return;
  if (onPhone()) {
    window.open(url, '_blank', 'noopener,noreferrer');
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export async function loadWorkspaceStatus(): Promise<AxisDriveStatus | null> {
  if (!isInternetEnabled()) return null;
  return getDriveStatus().catch(() => null);
}
