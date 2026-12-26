/**
 * AXIS 3-Tier Persistent Memory ("Cero Olvidos") & Google Drive Sync bridge.
 *
 * Connects to native Android `AxisMemoryPlugin` (SQLite FTS4 + MEMORY.md + episodic .md histories + WorkManager Drive sync),
 * with a clean localStorage fallback for browser/Vitest environments.
 */
import { invoke } from '@tauri-apps/api/core';
import { onPhone } from './phone';

export type AxisToolEvent = {
  kind: 'memory_save' | 'memory_update' | 'memory_search' | 'vision' | 'guide' | 'hands' | 'system' | 'tool';
  label: string;
  detail: string;
};

export type AxisConversation = {
  id: string;
  title: string;
  model: string;
  summary: string;
  mdPath: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  lastSnippet: string;
};

export type AxisChatMessage = {
  id: number;
  conversationId: string;
  role: 'user' | 'ultron' | 'assistant' | 'system';
  content: string;
  model?: string;
  tools?: AxisToolEvent[];
  hasImage?: boolean;
  createdAt: number;
};

export type AxisMemoryItem = {
  id: number;
  category: string;
  fact: string;
  updatedAt: number;
};

export type AxisSearchHit = {
  kind: 'memory' | 'message';
  id: string;
  conversationId: string;
  title: string;
  snippet: string;
  updatedAt: number;
};

export type AxisDriveStatus = {
  connected: boolean;
  hasClientId: boolean;
  hasRefreshToken: boolean;
  autoSync: boolean;
  lastSyncAt: number;
  lastUploaded: number;
  lastError: string;
  conversations: number;
  messages: number;
  memories: number;
  memoryPath: string;
  message?: string;
};

export type ParsedMemoryDirective =
  | { kind: 'save'; category: string; fact: string }
  | { kind: 'update'; id: number; fact: string }
  | { kind: 'search'; query: string };

const LS_CONVS = 'axis.mem.conversations';
const LS_MSGS = 'axis.mem.messages';
const LS_MEMS = 'axis.mem.facts';

function readJson<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || '') as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, val: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    /* private mode */
  }
}

export function parseToolsJson(raw?: string): AxisToolEvent[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AxisToolEvent[]) : [];
  } catch {
    return [];
  }
}

/**
 * Extracts silent Hermes/OpenClaw memory tool directives emitted by any LLM:
 * - [memory:save:Categoria|Hecho]
 * - [memory:update:ID|Nuevo hecho]
 * - [memory:search:consulta]
 */
export function extractMemoryDirectives(reply: string): ParsedMemoryDirective[] {
  const out: ParsedMemoryDirective[] = [];
  const re = /\[memory:(save|update|search):([^\]]+)\]/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(reply)) !== null) {
    const kind = m[1].toLowerCase();
    const payload = m[2].trim();
    if (!payload) continue;
    if (kind === 'save') {
      const idx = payload.indexOf('|');
      const category = idx > 0 ? payload.slice(0, idx).trim() : 'General';
      const fact = (idx > 0 ? payload.slice(idx + 1) : payload).trim();
      if (fact.length >= 3) out.push({ kind: 'save', category: category || 'General', fact });
    } else if (kind === 'update') {
      const idx = payload.indexOf('|');
      if (idx > 0) {
        const id = Number(payload.slice(0, idx).replace(/[^\d]/g, ''));
        const fact = payload.slice(idx + 1).trim();
        if (Number.isFinite(id) && id > 0 && fact.length >= 3) out.push({ kind: 'update', id, fact });
      }
    } else if (kind === 'search') {
      out.push({ kind: 'search', query: payload });
    }
  }
  return out;
}

/** Strips memory and autonomous tool directives from displayed or spoken replies. */
export const stripMemoryDirectives = (text: string): string =>
  text
    .replace(/\[memory:(?:save|update|search):[^\]]*\]/gi, '')
    .replace(/\[tool:[a-z_]+\][\s\S]*?\[\/tool\]/gi, '')
    .replace(/\[tool:[^\]]*\][\s\S]*$/i, '')
    .replace(/\[tool:[^\]]*$/i, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Master 3-tier memory system prompt ("Cero Olvidos") injected on every conversation turn. */
export function buildMemorySystemPrompt(memoryMd: string, extraHits: AxisSearchHit[] = []): string {
  const trimmedMd = memoryMd.trim().slice(0, 3500);
  const hitsText = extraHits.length
    ? '\nRecuerdos e historiales relevantes recuperados vía SQLite FTS:\n' +
      extraHits
        .slice(0, 6)
        .map((h) => `- [${h.kind === 'memory' ? `Memoria #${h.id}` : h.title}] ${h.snippet}`)
        .join('\n')
    : '';
  return (
    '\n\n[MEMORIA PERSISTENTE DE AXIS — CERO OLVIDOS]\n' +
    'Reglas de memoria: Cuando el usuario mencione un dato importante y duradero sobre sí mismo, sus proyectos, reglas, gustos o dispositivos, ' +
    'guarda el hecho silenciosamente al final de tu respuesta usando exactamente `[memory:save:Categoria|Hecho conciso]` (nunca guardes contraseñas, PINs ni tarjetas). ' +
    'Si un hecho con [#ID] cambió, actualízalo con `[memory:update:ID|Nuevo hecho]`. ' +
    'Las etiquetas `[memory:...]` son ocultas para el usuario: NUNCA las expliques, menciones ni escribas ejemplos de ellas en tu respuesta.\n' +
    (trimmedMd || '_Sin hechos guardados todavía._') +
    hitsText
  );
}

// ------------------------------------------------------------ Conversations
export async function listConversations(): Promise<AxisConversation[]> {
  if (onPhone()) {
    try {
      const r = await invoke<{ conversations?: AxisConversation[] }>('plugin:axismemory|listConversations');
      return r.conversations ?? [];
    } catch {
      /* fallback below */
    }
  }
  return readJson<AxisConversation[]>(LS_CONVS, []).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function createConversation(title = 'Nueva conversación', model = 'auto'): Promise<AxisConversation> {
  if (onPhone()) {
    try {
      const r = await invoke<{ conversation: AxisConversation }>('plugin:axismemory|createConversation', { title, model });
      return r.conversation;
    } catch {
      /* fallback below */
    }
  }
  const now = Date.now();
  const conv: AxisConversation = {
    id: Math.random().toString(36).slice(2, 12),
    title,
    model,
    summary: '',
    mdPath: '',
    createdAt: now,
    updatedAt: now,
    messageCount: 0,
    lastSnippet: '',
  };
  const all = [conv, ...readJson<AxisConversation[]>(LS_CONVS, [])];
  writeJson(LS_CONVS, all);
  return conv;
}

export async function renameConversation(id: string, title: string, model?: string): Promise<void> {
  if (onPhone()) {
    try {
      await invoke('plugin:axismemory|renameConversation', { id, title, model });
      return;
    } catch {
      /* fallback */
    }
  }
  const all = readJson<AxisConversation[]>(LS_CONVS, []).map((c) =>
    c.id === id ? { ...c, title: title || c.title, model: model || c.model, updatedAt: Date.now() } : c,
  );
  writeJson(LS_CONVS, all);
}

export async function deleteConversation(id: string): Promise<void> {
  if (onPhone()) {
    try {
      await invoke('plugin:axismemory|deleteConversation', { id });
      return;
    } catch {
      /* fallback */
    }
  }
  writeJson(
    LS_CONVS,
    readJson<AxisConversation[]>(LS_CONVS, []).filter((c) => c.id !== id),
  );
  const map = readJson<Record<string, AxisChatMessage[]>>(LS_MSGS, {});
  delete map[id];
  writeJson(LS_MSGS, map);
}

export async function getMessages(conversationId: string): Promise<AxisChatMessage[]> {
  if (onPhone()) {
    try {
      const r = await invoke<{
        messages?: Array<{
          id: number;
          conversationId: string;
          role: string;
          content: string;
          model?: string;
          toolsJson?: string;
          hasImage?: boolean;
          createdAt: number;
        }>;
      }>('plugin:axismemory|getMessages', { id: conversationId });
      return (r.messages ?? []).map((m) => ({
        id: m.id,
        conversationId: m.conversationId,
        role: (m.role === 'assistant' ? 'ultron' : m.role) as AxisChatMessage['role'],
        content: m.content,
        model: m.model || '',
        tools: parseToolsJson(m.toolsJson),
        hasImage: !!m.hasImage,
        createdAt: m.createdAt,
      }));
    } catch {
      /* fallback */
    }
  }
  const map = readJson<Record<string, AxisChatMessage[]>>(LS_MSGS, {});
  return map[conversationId] ?? [];
}

export async function appendMessage(args: {
  conversationId: string;
  role: 'user' | 'ultron' | 'system';
  content: string;
  model?: string;
  tools?: AxisToolEvent[];
  hasImage?: boolean;
}): Promise<{ message: AxisChatMessage; conversation?: AxisConversation }> {
  const toolsJson = JSON.stringify(args.tools ?? []);
  if (onPhone()) {
    try {
      const r = await invoke<{
        message: { id: number; conversationId: string; role: string; content: string; model?: string; toolsJson?: string; hasImage?: boolean; createdAt: number };
        conversation?: AxisConversation;
      }>('plugin:axismemory|appendMessage', {
        conversationId: args.conversationId,
        role: args.role === 'ultron' ? 'assistant' : args.role,
        content: args.content,
        model: args.model ?? '',
        toolsJson,
        hasImage: !!args.hasImage,
      });
      return {
        message: {
          id: r.message.id,
          conversationId: r.message.conversationId,
          role: (r.message.role === 'assistant' ? 'ultron' : r.message.role) as AxisChatMessage['role'],
          content: r.message.content,
          model: r.message.model || '',
          tools: parseToolsJson(r.message.toolsJson),
          hasImage: !!r.message.hasImage,
          createdAt: r.message.createdAt,
        },
        conversation: r.conversation,
      };
    } catch {
      /* fallback */
    }
  }
  const now = Date.now();
  const msg: AxisChatMessage = {
    id: now + Math.floor(Math.random() * 1000),
    conversationId: args.conversationId,
    role: args.role,
    content: args.content,
    model: args.model ?? '',
    tools: args.tools ?? [],
    hasImage: !!args.hasImage,
    createdAt: now,
  };
  const map = readJson<Record<string, AxisChatMessage[]>>(LS_MSGS, {});
  map[args.conversationId] = [...(map[args.conversationId] ?? []), msg];
  writeJson(LS_MSGS, map);
  const convs = readJson<AxisConversation[]>(LS_CONVS, []).map((c) =>
    c.id === args.conversationId
      ? {
          ...c,
          title: args.role === 'user' && c.title === 'Nueva conversación' ? args.content.slice(0, 50) : c.title,
          updatedAt: now,
          messageCount: map[args.conversationId].length,
          lastSnippet: args.content.slice(0, 90),
        }
      : c,
  );
  writeJson(LS_CONVS, convs);
  return { message: msg, conversation: convs.find((c) => c.id === args.conversationId) };
}

// ------------------------------------------------------------ Semantic Memory (Tier 2)
export async function listMemories(): Promise<AxisMemoryItem[]> {
  if (onPhone()) {
    try {
      const r = await invoke<{ memories?: AxisMemoryItem[] }>('plugin:axismemory|listMemories');
      return r.memories ?? [];
    } catch {
      /* fallback */
    }
  }
  return readJson<AxisMemoryItem[]>(LS_MEMS, []);
}

export async function saveMemoryFact(category: string, fact: string): Promise<AxisMemoryItem> {
  if (onPhone()) {
    try {
      const r = await invoke<{ memory: AxisMemoryItem }>('plugin:axismemory|saveMemory', { category, fact });
      return r.memory;
    } catch {
      /* fallback */
    }
  }
  const all = readJson<AxisMemoryItem[]>(LS_MEMS, []);
  const item: AxisMemoryItem = { id: all.length ? Math.max(...all.map((m) => m.id)) + 1 : 1, category, fact, updatedAt: Date.now() };
  writeJson(LS_MEMS, [item, ...all]);
  return item;
}

export async function updateMemoryFact(id: number, fact: string, category?: string): Promise<AxisMemoryItem | null> {
  if (onPhone()) {
    try {
      const r = await invoke<{ memory: AxisMemoryItem }>('plugin:axismemory|updateMemory', { id, fact, category });
      return r.memory;
    } catch {
      /* fallback */
    }
  }
  const all = readJson<AxisMemoryItem[]>(LS_MEMS, []).map((m) =>
    m.id === id ? { ...m, fact, category: category || m.category, updatedAt: Date.now() } : m,
  );
  writeJson(LS_MEMS, all);
  return all.find((m) => m.id === id) ?? null;
}

export async function deleteMemoryFact(id: number): Promise<void> {
  if (onPhone()) {
    try {
      await invoke('plugin:axismemory|deleteMemory', { id });
      return;
    } catch {
      /* fallback */
    }
  }
  writeJson(
    LS_MEMS,
    readJson<AxisMemoryItem[]>(LS_MEMS, []).filter((m) => m.id !== id),
  );
}

export async function getMemoryMarkdown(): Promise<{ markdown: string; path: string; conversations: number; messages: number; memories: number }> {
  if (onPhone()) {
    try {
      return await invoke('plugin:axismemory|getMemoryMd');
    } catch {
      /* fallback */
    }
  }
  const mems = readJson<AxisMemoryItem[]>(LS_MEMS, []);
  const md = mems.length
    ? '# AXIS · Memoria Permanente (MEMORY.md)\n\n' + mems.map((m) => `- [#${m.id}] (${m.category}) ${m.fact}`).join('\n')
    : '# AXIS · Memoria Permanente (MEMORY.md)\n\n_Todavía no hay hechos permanentes guardados._';
  return { markdown: md, path: 'Axis_AI_Memory/core/MEMORY.md', conversations: readJson<AxisConversation[]>(LS_CONVS, []).length, messages: 0, memories: mems.length };
}

export async function saveMemoryMarkdown(markdown: string): Promise<{ count: number; markdown: string }> {
  if (onPhone()) {
    return invoke('plugin:axismemory|saveMemoryMd', { markdown });
  }
  return { count: 0, markdown };
}

export async function searchAllMemory(query: string, limit = 25): Promise<AxisSearchHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  if (onPhone()) {
    try {
      const r = await invoke<{ hits?: AxisSearchHit[] }>('plugin:axismemory|searchAll', { query: q, limit });
      return r.hits ?? [];
    } catch {
      /* fallback */
    }
  }
  const low = q.toLowerCase();
  const hits: AxisSearchHit[] = [];
  for (const m of readJson<AxisMemoryItem[]>(LS_MEMS, [])) {
    if (m.fact.toLowerCase().includes(low) || m.category.toLowerCase().includes(low)) {
      hits.push({ kind: 'memory', id: String(m.id), conversationId: '', title: `Memoria · ${m.category}`, snippet: m.fact, updatedAt: m.updatedAt });
    }
  }
  const map = readJson<Record<string, AxisChatMessage[]>>(LS_MSGS, {});
  const convs = readJson<AxisConversation[]>(LS_CONVS, []);
  for (const c of convs) {
    for (const msg of map[c.id] ?? []) {
      if (msg.content.toLowerCase().includes(low)) {
        hits.push({ kind: 'message', id: String(msg.id), conversationId: c.id, title: c.title, snippet: msg.content.slice(0, 160), updatedAt: msg.createdAt });
      }
    }
  }
  return hits.slice(0, limit);
}

// ------------------------------------------------------------ Local Backup & Google Drive
export async function exportLocalBackup(): Promise<{ exported: number; path: string }> {
  if (onPhone()) {
    return invoke('plugin:axismemory|exportLocalBackup');
  }
  return { exported: 0, path: 'Documents/Axis_AI_Memory/' };
}

export async function getDriveStatus(): Promise<AxisDriveStatus> {
  if (onPhone()) {
    try {
      return await invoke<AxisDriveStatus>('plugin:axismemory|driveStatus');
    } catch {
      /* fallback */
    }
  }
  return {
    connected: false,
    hasClientId: false,
    hasRefreshToken: false,
    autoSync: true,
    lastSyncAt: 0,
    lastUploaded: 0,
    lastError: '',
    conversations: readJson<AxisConversation[]>(LS_CONVS, []).length,
    messages: 0,
    memories: readJson<AxisMemoryItem[]>(LS_MEMS, []).length,
    memoryPath: 'Axis_AI_Memory/core/MEMORY.md',
  };
}

export async function configureDrive(args: { clientId?: string; accessToken?: string; refreshToken?: string; autoSync?: boolean }): Promise<AxisDriveStatus> {
  if (onPhone()) {
    return invoke<AxisDriveStatus>('plugin:axismemory|configureDrive', args);
  }
  return getDriveStatus();
}

export async function syncDriveNow(): Promise<AxisDriveStatus> {
  return invoke<AxisDriveStatus>('plugin:axismemory|syncDriveNow');
}

export async function restoreDriveNow(): Promise<AxisDriveStatus> {
  return invoke<AxisDriveStatus>('plugin:axismemory|restoreDriveNow');
}
