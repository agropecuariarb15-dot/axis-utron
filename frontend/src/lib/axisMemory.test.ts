import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  appendMessage,
  buildMemorySystemPrompt,
  createConversation,
  extractMemoryDirectives,
  saveMemoryFact,
  searchAllMemory,
  stripMemoryDirectives,
} from './axisMemory';

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

describe('AXIS 3-Tier Persistent Memory ("Cero Olvidos")', () => {
  it('extracts and strips silent memory save/update/search directives', () => {
    const raw =
      'Perfecto Eduardo, usaré Kotlin 2.0 en tu proyecto.\n' +
      '[memory:save:Proyectos|Eduardo usa Poco F8 Pro con HyperOS 4.0]\n' +
      '[memory:update:4|Preferencia de voz: AXIS Natural]';
    expect(extractMemoryDirectives(raw)).toEqual([
      { kind: 'save', category: 'Proyectos', fact: 'Eduardo usa Poco F8 Pro con HyperOS 4.0' },
      { kind: 'update', id: 4, fact: 'Preferencia de voz: AXIS Natural' },
    ]);
    expect(stripMemoryDirectives(raw)).toBe('Perfecto Eduardo, usaré Kotlin 2.0 en tu proyecto.');
  });

  it('builds the master system prompt injecting MEMORY.md and FTS hits', () => {
    const prompt = buildMemorySystemPrompt('## Proyectos\n- [#1] AXIS Open-Axis Android', [
      { kind: 'message', id: '9', conversationId: 'c1', title: 'Chat HyperOS', snippet: 'Configuramos WorkManager', updatedAt: 100 },
    ]);
    expect(prompt).toContain('MEMORIA PERSISTENTE DE AXIS');
    expect(prompt).toContain('AXIS Open-Axis Android');
    expect(prompt).toContain('Configuramos WorkManager');
    expect(prompt).toContain('[memory:save:Categoria|Hecho conciso]');
  });

  it('persists conversations, messages, and permanent facts with instant search', async () => {
    const conv = await createConversation('Arquitectura AXIS', 'Google');
    await appendMessage({ conversationId: conv.id, role: 'user', content: 'Implementamos SQLite FTS4 para búsquedas' });
    await saveMemoryFact('Hardware', 'Teléfono principal: Poco F8 Pro');

    const memHits = await searchAllMemory('Poco F8');
    expect(memHits.some((h) => h.kind === 'memory' && h.snippet.includes('Poco F8 Pro'))).toBe(true);

    const msgHits = await searchAllMemory('SQLite FTS4');
    expect(msgHits.some((h) => h.kind === 'message' && h.conversationId === conv.id)).toBe(true);
  });
});
