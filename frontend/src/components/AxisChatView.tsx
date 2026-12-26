import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import 'katex/dist/katex.min.css';
import {
  ArrowUp,
  Brain,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  FileText,
  FolderDown,
  Menu,
  Mic,
  Orbit,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type { ModelOption } from '../lib/brain';
import {
  deleteConversation,
  deleteMemoryFact,
  exportLocalBackup,
  getDriveStatus,
  getMemoryMarkdown,
  listMemories,
  saveMemoryFact,
  saveMemoryMarkdown,
  searchAllMemory,
  syncDriveNow,
  type AxisChatMessage,
  type AxisConversation,
  type AxisDriveStatus,
  type AxisMemoryItem,
  type AxisSearchHit,
} from '../lib/axisMemory';
import {
  deleteAxisTask,
  exportWorkspaceFile,
  listAxisTaskRuns,
  listAxisTasks,
  listWorkspace,
  readWorkspaceFile,
  runAxisTaskNow,
  toggleAxisTask,
  TOOL_LABELS,
  type ApprovalChoice,
  type AxisSkill,
  type AxisTask,
  type AxisTaskRun,
  type AxisWorkspaceFile,
  type PendingApproval,
} from '../lib/axisTools';
import { CalendarClock, Pause, Play, ShieldAlert } from 'lucide-react';
import { getSearchMode, setSearchMode, type SearchMode } from '../lib/fastSearch';
import { exportChatAsDocument, generateFollowUpSuggestions } from '../lib/vaneFeatures';

export type ChatAttachment = {
  kind: 'image' | 'text';
  name: string;
  data: string; // data URL for image, UTF-8 text snippet for document
};

type Props = {
  open: boolean;
  phase: 'idle' | 'listening' | 'thinking' | 'speaking';
  conversations: AxisConversation[];
  activeId: string | null;
  messages: AxisChatMessage[];
  modelOptions: ModelOption[];
  selectedModel: string;
  liveActive?: boolean;
  pendingApprovals?: PendingApproval[];
  onApproval?: (item: PendingApproval, choice: ApprovalChoice) => void;
  onSelectModel: (modelId: string) => void;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onRefreshConversations: () => void;
  onSend: (text: string, attachment?: ChatAttachment | null) => void;
  onRegenerate: () => void;
  onStop: () => void;
  onSpeak: (text: string) => void;
  onMic: () => void;
  onCamera: () => void;
  onOpenMemorySettings: () => void;
  onClose: () => void;
};

const STARTERS: [title: string, prompt: string][] = [
  ['Memoria Cero Olvidos', '¿Qué recuerdas de mí y de mis proyectos actuales?'],
  ['Código y arquitectura', 'Escríbeme un ejemplo limpio en Kotlin con corrutinas y StateFlow'],
  ['Diagnóstico HyperOS', 'Hazme un resumen del estado actual de mi sistema Android'],
  ['Visión por cámara', 'Mira esto con la cámara y explícame qué ves'],
];

function extractThink(raw: string): { think: string; answer: string } {
  const m = raw.match(/^<think>([\s\S]*?)(?:<\/think>|$)([\s\S]*)$/i);
  if (!m) return { think: '', answer: raw };
  return { think: m[1].trim(), answer: m[2].trim() };
}

function getNodeText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(getNodeText).join('');
  if (node && typeof node === 'object' && 'props' in node) {
    return getNodeText((node as { props?: { children?: unknown } }).props?.children);
  }
  return '';
}

function CodeBlock({ children, ...rest }: React.HTMLAttributes<HTMLPreElement>) {
  const [copied, setCopied] = useState(false);
  const first = Array.isArray(children) ? children[0] : children;
  const cls = (first as { props?: { className?: string } })?.props?.className || '';
  const lang = /language-([\w+-]+)/.exec(cls)?.[1] || 'código';
  const raw = getNodeText((first as { props?: { children?: unknown } })?.props?.children).replace(/\n$/, '');

  const copy = () => {
    void navigator.clipboard?.writeText(raw).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="ac-code" dir="ltr">
      <div className="ac-code-bar">
        <span>{lang}</span>
        <button type="button" onClick={copy}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
      <pre {...rest}>{children}</pre>
    </div>
  );
}

function RichMessage({
  msg,
  isLastAssistant,
  onSpeak,
  onRegenerate,
}: {
  msg: AxisChatMessage;
  isLastAssistant: boolean;
  onSpeak: (text: string) => void;
  onRegenerate: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [showThink, setShowThink] = useState(false);
  const isUser = msg.role === 'user';
  const isSys = msg.role === 'system';
  const { think, answer } = useMemo(() => extractThink(msg.content), [msg.content]);

  if (isSys) {
    return <div className="ac-sys">{msg.content}</div>;
  }

  const time = msg.createdAt ? new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

  const copyMsg = () => {
    void navigator.clipboard?.writeText(answer || msg.content).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (isUser) {
    return (
      <div className="ac-row ac-row-user">
        <div className="ac-bubble-user">
          {msg.hasImage && <span className="ac-att-pill"><Camera size={12} /> Imagen adjunta</span>}
          <p>{msg.content}</p>
        </div>
      </div>
    );
  }

  return (
    <article className="ac-row ac-row-ai">
      <div className="ac-ai-head">
        <span className="ac-ai-badge">AXIS</span>
        {msg.model && <span className="ac-ai-model">{msg.model}</span>}
        {time && <time>{time}</time>}
      </div>

      {think && (
        <div className="ac-think">
          <button type="button" onClick={() => setShowThink((v) => !v)}>
            {showThink ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            Razonamiento interno
          </button>
          {showThink && <pre>{think}</pre>}
        </div>
      )}

      <div className="ac-md">
        {answer ? (
          <ReactMarkdown
            remarkPlugins={[remarkGfm, remarkMath]}
            rehypePlugins={[rehypeKatex, rehypeHighlight]}
            components={{ pre: CodeBlock }}
          >
            {answer}
          </ReactMarkdown>
        ) : (
          <span className="ac-typing">Pensando…</span>
        )}
      </div>

      {answer && (
        <div className="ac-actions">
          <button type="button" onClick={copyMsg} aria-label="Copiar respuesta" title={copied ? 'Copiado' : 'Copiar'}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>
          <button type="button" onClick={() => onSpeak(answer)} aria-label="Escuchar respuesta" title="Escuchar">
            <Volume2 size={14} />
          </button>
          <button
            type="button"
            onClick={() => exportChatAsDocument(`axis_${msg.id || Date.now()}.md`, answer)}
            aria-label="Exportar como documento"
            title="Guardar .md"
          >
            <FolderDown size={14} />
          </button>
          {isLastAssistant && (
            <button type="button" onClick={onRegenerate} aria-label="Regenerar respuesta" title="Regenerar">
              <RefreshCw size={14} />
            </button>
          )}
          {time && <span className="ac-action-time">{time}</span>}
        </div>
      )}
    </article>
  );
}

function groupConversations(list: AxisConversation[]): Array<[string, AxisConversation[]]> {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const groups: Record<string, AxisConversation[]> = { Hoy: [], Ayer: [], Anteriores: [] };
  for (const c of list) {
    if (c.updatedAt >= startOfToday) groups.Hoy.push(c);
    else if (c.updatedAt >= startOfYesterday) groups.Ayer.push(c);
    else groups.Anteriores.push(c);
  }
  return Object.entries(groups).filter(([, items]) => items.length > 0);
}

/**
 * Full-screen AXIS Pro Chat UI (Open WebUI + LobeChat + LibreChat + Hermes 3-Tier Memory).
 */
export function AxisChatView(p: Props) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'chats' | 'memory' | 'routines'>('chats');
  const [tasks, setTasks] = useState<AxisTask[]>([]);
  const [runs, setRuns] = useState<AxisTaskRun[]>([]);
  const [wsFiles, setWsFiles] = useState<AxisWorkspaceFile[]>([]);
  const [skills, setSkills] = useState<AxisSkill[]>([]);
  const [preview, setPreview] = useState<{ path: string; content: string } | null>(null);
  const refreshRoutines = async () => {
    const [t, r, ws] = await Promise.all([listAxisTasks(), listAxisTaskRuns(), listWorkspace()]);
    setTasks(t);
    setRuns(r);
    setWsFiles(ws.files);
    setSkills(ws.skills);
  };
  const [modelPicker, setModelPicker] = useState(false);
  const [draft, setDraft] = useState('');
  const [attachment, setAttachment] = useState<ChatAttachment | null>(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<AxisSearchHit[]>([]);
  const [memories, setMemories] = useState<AxisMemoryItem[]>([]);
  const [memoryMd, setMemoryMd] = useState('');
  const [editMd, setEditMd] = useState(false);
  const [newCat, setNewCat] = useState('Preferencias');
  const [newFact, setNewFact] = useState('');
  const [driveStatus, setDriveStatus] = useState<AxisDriveStatus | null>(null);
  const [statusToast, setStatusToast] = useState('');

  const listRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const busy = p.phase === 'thinking' || p.phase === 'speaking';

  useEffect(() => {
    if (!p.open) return;
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [p.open, p.messages.length, p.messages[p.messages.length - 1]?.content]);

  useEffect(() => {
    if (!p.open) return;
    void getDriveStatus().then(setDriveStatus).catch(() => undefined);
  }, [p.open]);

  const refreshMemoryDrawer = async () => {
    const [mems, md, ds] = await Promise.all([listMemories(), getMemoryMarkdown(), getDriveStatus()]);
    setMemories(mems);
    setMemoryMd(md.markdown);
    setDriveStatus(ds);
  };

  useEffect(() => {
    if (drawerOpen) void refreshMemoryDrawer();
    if (drawerOpen && drawerTab === 'routines') void refreshRoutines();
  }, [drawerOpen, drawerTab]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    const id = setTimeout(() => {
      void searchAllMemory(q).then(setHits);
    }, 180);
    return () => clearTimeout(id);
  }, [query]);

  if (!p.open) return null;

  const activeModel = p.modelOptions.find((m) => m.id === p.selectedModel) ?? p.modelOptions[0] ?? { id: 'auto', label: 'AXIS Auto', detail: '' };
  const grouped = groupConversations(p.conversations);
  const lastAssistantIdx = [...p.messages].map((m, idx) => (m.role !== 'user' && m.role !== 'system' ? idx : -1)).filter((i) => i >= 0).pop() ?? -1;

  const notify = (msg: string) => {
    setStatusToast(msg);
    setTimeout(() => setStatusToast((cur) => (cur === msg ? '' : cur)), 3200);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text && !attachment) return;
    const prompt = text || (attachment?.kind === 'image' ? 'Analiza esta imagen en detalle.' : `Analiza este archivo (${attachment?.name}).`);
    p.onSend(prompt, attachment);
    setDraft('');
    setAttachment(null);
  };

  const handleFilePick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') setAttachment({ kind: 'image', name: file.name, data: reader.result });
      };
      reader.readAsDataURL(file);
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setAttachment({ kind: 'text', name: file.name, data: reader.result.slice(0, 12_000) });
        }
      };
      reader.readAsText(file);
    }
  };

  const handleAddFact = async () => {
    if (!newFact.trim()) return;
    await saveMemoryFact(newCat.trim() || 'General', newFact.trim());
    setNewFact('');
    await refreshMemoryDrawer();
    notify('Hecho guardado en MEMORY.md + índice FTS');
  };

  const handleSaveMd = async () => {
    const res = await saveMemoryMarkdown(memoryMd);
    setEditMd(false);
    await refreshMemoryDrawer();
    notify(`MEMORY.md actualizado (${res.count} hechos indexados)`);
  };

  const handleExportLocal = async () => {
    try {
      const res = await exportLocalBackup();
      notify(`Exportados ${res.exported} archivos a ${res.path}`);
    } catch (e) {
      notify(`Error exportando: ${(e as Error).message}`);
    }
  };

  const handleSyncDrive = async () => {
    if (!driveStatus?.connected) {
      setDrawerOpen(false);
      p.onOpenMemorySettings();
      return;
    }
    try {
      const res = await syncDriveNow();
      setDriveStatus(res);
      notify(res.message || 'Respaldo en Google Drive completado');
    } catch (e) {
      notify(String((e as Error)?.message ?? e));
    }
  };

  return (
    <div className="ac" role="dialog" aria-modal="true" aria-label="Chat Pro de AXIS">
      <style>{CSS}</style>

      {/* Top Chat Header (compact, no duplicate model picker) */}
      <header className="ac-top">
        <button type="button" className="ac-ico" onClick={() => setDrawerOpen(true)} aria-label="Chats">
          <Menu size={20} />
        </button>

        <div className="ac-top-actions">
          <button
            type="button"
            className="ac-ico"
            onClick={() => {
              p.onNewConversation();
              setDrawerOpen(false);
            }}
            aria-label="Nueva conversación"
          >
            <Plus size={20} />
          </button>
          <button
            type="button"
            className={`ac-ico ${driveStatus?.connected ? 'ac-drive-ok' : ''}`}
            onClick={p.onOpenMemorySettings}
            aria-label="Ajustes de Memoria y Google Workspace"
          >
            <Settings2 size={18} />
          </button>
          <button type="button" className="ac-ico ac-orb-btn" onClick={p.onClose} aria-label="Volver al orbe principal">
            <Orbit size={19} />
          </button>
        </div>
      </header>

      {/* Dynamic Model Picker Dropdown */}
      {modelPicker && (
        <div className="ac-model-scrim" onClick={() => setModelPicker(false)}>
          <div className="ac-model-menu" onClick={(e) => e.stopPropagation()} role="menu" aria-label="Elegir modelo de IA">
            <div className="ac-model-head">
              <b>Modelo para este chat</b>
              <small>Cambio en caliente sin perder el hilo</small>
            </div>
            {p.modelOptions.map((opt) => {
              const on = opt.id === activeModel.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={on}
                  className={on ? 'on' : ''}
                  onClick={() => {
                    p.onSelectModel(opt.id);
                    setModelPicker(false);
                  }}
                >
                  <span>
                    <b>{opt.label}</b>
                    <small>{opt.detail}</small>
                  </span>
                  {on && <Check size={16} />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {statusToast && <div className="ac-toast" role="status">{statusToast}</div>}

      {/* Message Stream */}
      <main className="ac-stream" ref={listRef}>
        {p.messages.length === 0 ? (
          <section className="ac-empty">
            <div className="ac-emblem">A·X·I·S</div>
            <h2>Chat Pro · Cero Olvidos</h2>
            <p>
              Memoria persistente de 3 niveles ({driveStatus?.memories ?? memories.length} hechos en <code>MEMORY.md</code> ·{' '}
              {p.conversations.length} chats guardados).
            </p>
            <div className="ac-starters">
              {STARTERS.map(([title, prompt]) => (
                <button key={title} type="button" onClick={() => p.onSend(prompt, null)}>
                  <b>{title}</b>
                  <small>{prompt}</small>
                </button>
              ))}
            </div>
          </section>
        ) : (
          p.messages.map((m, idx) => (
            <RichMessage
              key={`${m.id}-${idx}`}
              msg={m}
              isLastAssistant={idx === lastAssistantIdx}
              onSpeak={p.onSpeak}
              onRegenerate={p.onRegenerate}
            />
          ))
        )}
      </main>

      {/* Human-in-the-Loop approval cards for sensitive autonomous actions */}
      {(p.pendingApprovals ?? []).length > 0 && (
        <div className="ac-hitl-stack" role="alertdialog" aria-label="Aprobaciones pendientes de AXIS">
          {(p.pendingApprovals ?? []).map((a) => (
            <div key={a.fingerprint} className={`ac-hitl ${a.isFinancial ? 'ac-hitl-fin' : ''}`}>
              <div className="ac-hitl-head">
                <ShieldAlert size={17} aria-hidden />
                <div>
                  <b>{TOOL_LABELS[a.toolName] || a.toolName} · requiere tu aprobación</b>
                  <small>{a.summary}</small>
                </div>
              </div>
              <p className="ac-hitl-reason">
                {a.reason} <em>Riesgo: {a.riskLevel}</em>
              </p>
              <div className="ac-hitl-btns">
                <button type="button" className="ok" onClick={() => p.onApproval?.(a, 'once')}>
                  Permitir una vez
                </button>
                {a.canAllowForTask && !a.isFinancial && (
                  <button type="button" onClick={() => p.onApproval?.(a, 'task')}>
                    Permitir en esta tarea
                  </button>
                )}
                <button type="button" className="no" onClick={() => p.onApproval?.(a, 'deny')}>
                  Rechazar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pending Attachment Preview */}
      {attachment && (
        <div className="ac-att-bar">
          {attachment.kind === 'image' ? (
            <img src={attachment.data} alt={attachment.name} className="ac-att-thumb" />
          ) : (
            <span className="ac-att-doc"><FileText size={16} /></span>
          )}
          <span className="ac-att-name">{attachment.name}</span>
          <button type="button" className="ac-att-rm" onClick={() => setAttachment(null)} aria-label="Quitar adjunto">
            <X size={16} />
          </button>
        </div>
      )}

      {/* Antigravity-style 2-row Chat Composer */}
      <form className="ac-composer" onSubmit={handleSubmit}>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,.txt,.md,.json,.csv,.py,.js,.ts,.tsx,.kt,.java,.html,.css,.xml,.yaml,.yml"
          hidden
          onChange={handleFilePick}
        />
        <textarea
          rows={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSubmit(e);
            }
          }}
          placeholder={p.liveActive ? 'AXIS Live activo · escribe o habla…' : 'Escribe a AXIS…'}
          aria-label="Mensaje para AXIS"
        />
        <div className="ac-composer-bar">
          <button type="button" className="ac-c-ico" onClick={() => fileInputRef.current?.click()} aria-label="Adjuntar imagen o archivo">
            <Plus size={18} />
          </button>
          <button type="button" className="ac-c-ico" onClick={p.onCamera} aria-label="Abrir cámara Visión IA">
            <Camera size={17} />
          </button>
          <button type="button" className="ac-inline-model" onClick={() => setModelPicker((v) => !v)} aria-expanded={modelPicker}>
            <Sparkles size={12} aria-hidden />
            <span>{activeModel.label}</span>
            <ChevronDown size={12} aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => {
              const cur = (() => { try { return localStorage.getItem('axis.internet.enabled') !== '0'; } catch { return true; } })();
              try { localStorage.setItem('axis.internet.enabled', cur ? '0' : '1'); } catch { /* ignore */ }
              window.dispatchEvent(new CustomEvent('axis:internet-changed', { detail: !cur }));
              notify(!cur ? 'Online' : 'Offline');
            }}
            aria-label="Alternar conexión a internet"
            style={{
              width: 10,
              height: 10,
              borderRadius: '50%',
              border: 0,
              padding: 0,
              marginLeft: 4,
              background: (() => { try { return localStorage.getItem('axis.internet.enabled') !== '0' ? '#24d676' : '#ff4040'; } catch { return '#24d676'; } })(),
              boxShadow: (() => { try { return localStorage.getItem('axis.internet.enabled') !== '0' ? '0 0 8px #24d676' : '0 0 8px #ff4040'; } catch { return '0 0 8px #24d676'; } })(),
              cursor: 'pointer',
              flex: 'none',
            }}
          />
          <div className="ac-bar-right">
            {busy ? (
              <button type="button" className="ac-send ac-stop" onClick={p.onStop} aria-label="Detener respuesta">
                <Square size={14} fill="currentColor" />
              </button>
            ) : draft.trim() || attachment ? (
              <button type="submit" className="ac-send" aria-label="Enviar mensaje">
                <ArrowUp size={18} />
              </button>
            ) : (
              <button type="button" className="ac-send ac-mic" onClick={p.onMic} aria-label="Hablar con AXIS">
                <Mic size={17} />
              </button>
            )}
          </div>
        </div>
      </form>

      {/* Slide-out Conversations & 3-Tier Memory Drawer */}
      {drawerOpen && (
        <div className="ac-drawer-scrim" onClick={() => setDrawerOpen(false)}>
          <aside className="ac-drawer" onClick={(e) => e.stopPropagation()} aria-label="Conversaciones y Memoria">
            <div className="ac-drawer-top">
              <div>
                <b>AXIS</b>
                <small>Open-Axis · Memoria 3 Niveles</small>
              </div>
              <button type="button" className="ac-ico" onClick={() => setDrawerOpen(false)} aria-label="Cerrar menú">
                <X size={20} />
              </button>
            </div>

            <div className="ac-dtabs" role="tablist">
              <button type="button" role="tab" aria-selected={drawerTab === 'chats'} onClick={() => setDrawerTab('chats')}>
                Chats ({p.conversations.length})
              </button>
              <button type="button" role="tab" aria-selected={drawerTab === 'memory'} onClick={() => setDrawerTab('memory')}>
                MEMORY.md ({memories.length})
              </button>
              <button type="button" role="tab" aria-selected={drawerTab === 'routines'} onClick={() => setDrawerTab('routines')}>
                Rutinas
              </button>
            </div>

            {drawerTab === 'chats' ? (
              <div className="ac-drawer-body">
                <button
                  type="button"
                  className="ac-new-chat"
                  onClick={() => {
                    p.onNewConversation();
                    setDrawerOpen(false);
                  }}
                >
                  <Plus size={17} /> Nueva conversación
                </button>

                <label className="ac-search">
                  <Search size={15} aria-hidden />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar en chats y memoria (FTS)…"
                  />
                  {query && (
                    <button type="button" onClick={() => setQuery('')} aria-label="Limpiar búsqueda">
                      <X size={14} />
                    </button>
                  )}
                </label>

                {query.trim().length >= 2 ? (
                  <div className="ac-hits">
                    {hits.length === 0 ? (
                      <p className="ac-muted">Sin resultados en SQLite FTS.</p>
                    ) : (
                      hits.map((h, i) => (
                        <button
                          key={`${h.kind}-${h.id}-${i}`}
                          type="button"
                          className="ac-hit"
                          onClick={() => {
                            if (h.kind === 'message' && h.conversationId) {
                              p.onSelectConversation(h.conversationId);
                              setDrawerOpen(false);
                            } else {
                              setDrawerTab('memory');
                            }
                          }}
                        >
                          <b>{h.title}</b>
                          <small>{h.snippet}</small>
                        </button>
                      ))
                    )}
                  </div>
                ) : (
                  <div className="ac-conv-list">
                    {grouped.length === 0 && <p className="ac-muted">Aún no hay conversaciones guardadas.</p>}
                    {grouped.map(([label, items]) => (
                      <div key={label} className="ac-group">
                        <span className="ac-group-label">{label}</span>
                        {items.map((c) => (
                          <div key={c.id} className={`ac-conv ${c.id === p.activeId ? 'on' : ''}`}>
                            <button
                              type="button"
                              className="ac-conv-main"
                              onClick={() => {
                                p.onSelectConversation(c.id);
                                setDrawerOpen(false);
                              }}
                            >
                              <b>{c.title || 'Conversación'}</b>
                              <small>{c.lastSnippet || `${c.messageCount} mensajes`}</small>
                            </button>
                            <button
                              type="button"
                              className="ac-conv-del"
                              aria-label="Eliminar conversación"
                              onClick={async () => {
                                await deleteConversation(c.id);
                                p.onRefreshConversations();
                              }}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : drawerTab === 'routines' ? (
              <div className="ac-drawer-body">
                <div className="ac-mem-actions">
                  <button type="button" onClick={() => void refreshRoutines()}>
                    <RefreshCw size={14} /> Actualizar
                  </button>
                </div>
                <span className="ac-group-label">Rutinas programadas ({tasks.length})</span>
                {tasks.length === 0 && (
                  <p className="ac-muted">Pídele a AXIS algo como “cada día a las 8:00 busca noticias de IA y guárdalas”.</p>
                )}
                {tasks.map((t) => (
                  <div key={t.id} className="ac-task">
                    <div className="ac-task-main">
                      <b>
                        <CalendarClock size={13} aria-hidden /> {t.name}
                      </b>
                      <small>
                        {t.enabled ? 'Activa' : 'Pausada'} · {t.scheduleType} {t.triggerSpec}
                        {t.nextRunAt > 0 && t.enabled
                          ? ` · próxima ${new Date(t.nextRunAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
                          : ''}
                      </small>
                      <small className="ac-task-ins">{t.instruction}</small>
                    </div>
                    <div className="ac-task-btns">
                      <button type="button" aria-label="Ejecutar ahora" onClick={() => void runAxisTaskNow(t.id).then(() => notify(`Ejecutando “${t.name}”…`))}>
                        <Play size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label={t.enabled ? 'Pausar rutina' : 'Reanudar rutina'}
                        onClick={() => void toggleAxisTask(t.id, !t.enabled).then(refreshRoutines)}
                      >
                        {t.enabled ? <Pause size={14} /> : <RefreshCw size={14} />}
                      </button>
                      <button type="button" aria-label="Eliminar rutina" onClick={() => void deleteAxisTask(t.id).then(refreshRoutines)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}

                {runs.length > 0 && <span className="ac-group-label">Ejecuciones recientes</span>}
                {runs.slice(0, 8).map((r) => (
                  <div key={r.id} className={`ac-run ${r.status === 'ok' ? '' : 'err'}`}>
                    <b>{r.taskName}</b>
                    <small>
                      {new Date(r.ranAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {r.status}
                    </small>
                    <small>{r.summary.slice(0, 160)}</small>
                  </div>
                ))}

                <span className="ac-group-label">Workspace ({wsFiles.length} archivos)</span>
                {wsFiles.length === 0 && <p className="ac-muted">Los archivos que cree AXIS aparecerán aquí (Axis_AI_Memory/workspace/).</p>}
                {wsFiles.slice(0, 30).map((f) => (
                  <div key={f.path} className="ac-conv">
                    <button
                      type="button"
                      className="ac-conv-main"
                      onClick={() => void readWorkspaceFile(f.path).then((content) => setPreview({ path: f.path, content }))}
                    >
                      <b>
                        <FileText size={12} aria-hidden /> {f.path}
                      </b>
                      <small>{(f.size / 1024).toFixed(1)} KB</small>
                    </button>
                    <button
                      type="button"
                      className="ac-conv-del"
                      aria-label="Exportar a Documents"
                      onClick={() => void exportWorkspaceFile(f.path).then(notify).catch((e) => notify(String(e)))}
                    >
                      <FolderDown size={15} />
                    </button>
                  </div>
                ))}
                {preview && (
                  <div className="ac-md-editor">
                    <div className="ac-preview-head">
                      <b>{preview.path}</b>
                      <button type="button" onClick={() => setPreview(null)} aria-label="Cerrar vista previa">
                        <X size={14} />
                      </button>
                    </div>
                    <pre className="ac-preview">{preview.content}</pre>
                  </div>
                )}

                {skills.length > 0 && <span className="ac-group-label">Habilidades SKILL.md ({skills.length})</span>}
                {skills.map((sk) => (
                  <div key={sk.path} className="ac-run">
                    <b>{sk.name}</b>
                    <small>
                      {sk.category} · {sk.description}
                    </small>
                  </div>
                ))}
              </div>
            ) : (
              <div className="ac-drawer-body">
                <div className="ac-mem-add">
                  <input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="Categoría (ej. Proyectos)" />
                  <input value={newFact} onChange={(e) => setNewFact(e.target.value)} placeholder="Nuevo hecho permanente…" />
                  <button type="button" onClick={() => void handleAddFact()} disabled={!newFact.trim()}>
                    Guardar en MEMORY.md
                  </button>
                </div>

                <div className="ac-mem-actions">
                  <button type="button" onClick={() => setEditMd((v) => !v)}>
                    <FileText size={14} /> {editMd ? 'Ver lista' : 'Editar MEMORY.md'}
                  </button>
                  <button type="button" onClick={() => void handleExportLocal()}>
                    <FolderDown size={14} /> Respaldo local
                  </button>
                  <button type="button" onClick={() => void handleSyncDrive()}>
                    <Cloud size={14} /> {driveStatus?.connected ? 'Subir Drive' : 'Conectar Drive'}
                  </button>
                </div>

                {editMd ? (
                  <div className="ac-md-editor">
                    <textarea value={memoryMd} onChange={(e) => setMemoryMd(e.target.value)} rows={12} />
                    <button type="button" className="ac-new-chat" onClick={() => void handleSaveMd()}>
                      Guardar cambios en MEMORY.md
                    </button>
                  </div>
                ) : (
                  <div className="ac-mem-list">
                    {memories.length === 0 && (
                      <p className="ac-muted">
                        AXIS guardará aquí tus preferencias, reglas y proyectos automáticamente (y puedes añadirlos arriba).
                      </p>
                    )}
                    {memories.map((m) => (
                      <div key={m.id} className="ac-mem-item">
                        <div>
                          <em>{m.category}</em>
                          <span>{m.fact}</span>
                        </div>
                        <button
                          type="button"
                          aria-label="Borrar recuerdo"
                          onClick={async () => {
                            await deleteMemoryFact(m.id);
                            await refreshMemoryDrawer();
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

const CSS = `
.ac{position:fixed;inset:0;z-index:8;display:flex;flex-direction:column;background:#0d0f12;color:#eceff4;
  font-family:"Geist Variable",Roboto,system-ui,sans-serif;padding-top:max(env(safe-area-inset-top),32px);padding-bottom:max(env(safe-area-inset-bottom),10px)}
.ac-top{display:flex;align-items:center;gap:8px;padding:6px 10px 8px;border-bottom:1px solid rgba(255,255,255,.07);background:#0f1216}
.ac-top-actions{display:flex;align-items:center;gap:2px;margin-left:auto}
.ac-ico{display:grid;place-items:center;width:36px;height:36px;padding:0;border:0;border-radius:10px;background:none;color:#cfd6e0}
.ac-ico:active{background:rgba(255,255,255,.08)}
.ac-drive-ok{color:#4be08a}
.ac-orb-btn{background:rgba(255,255,255,.07)}
.ac-model-btn{display:inline-flex;align-items:center;gap:6px;height:34px;max-width:52vw;padding:0 11px;border:1px solid rgba(255,255,255,.1);border-radius:10px;background:rgba(255,255,255,.04);color:#eceff4;font:500 13px "Geist Variable",sans-serif}
.ac-model-btn span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ac-model-scrim{position:fixed;inset:0;z-index:20;background:rgba(0,0,0,.6);display:flex;align-items:flex-end;justify-content:center;padding-bottom:max(env(safe-area-inset-bottom),86px)}
.ac-model-menu{width:min(360px,92vw);display:flex;flex-direction:column;gap:3px;padding:8px;border-radius:18px;background:#161a21;border:1px solid rgba(255,255,255,.12);box-shadow:0 20px 50px rgba(0,0,0,.7)}
.ac-model-head{padding:6px 10px 8px;border-bottom:1px solid rgba(255,255,255,.07)}
.ac-model-head b{display:block;font-size:13px}.ac-model-head small{font-size:11px;color:#8e99a8}
.ac-model-menu button{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 11px;border:0;border-radius:11px;background:none;color:#eceff4;text-align:left}
.ac-model-menu button.on{background:rgba(125,226,240,.14);color:#fff}
.ac-model-menu button b{display:block;font-size:13px;font-weight:500}.ac-model-menu button small{display:block;font-size:11px;color:#8e99a8}
.ac-toast{margin:8px 14px 0;padding:8px 14px;border-radius:12px;background:rgba(75,224,138,.12);border:1px solid rgba(75,224,138,.3);font-size:12px;color:#d6ffe7;text-align:center}
.ac-stream{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:18px;padding:16px 16px 20px}
.ac-empty{margin:auto 0;display:flex;flex-direction:column;align-items:center;text-align:center;gap:10px;padding:12px 6px}
.ac-emblem{font:300 26px/1 "Geist Variable",sans-serif;letter-spacing:.34em;color:#7de2f0}
.ac-empty h2{margin:0;font:500 20px/1.2 "Geist Variable",sans-serif;color:#eceff4}
.ac-empty p{margin:0;max-width:34ch;font-size:13px;color:#8e99a8;line-height:1.5}
.ac-empty code{padding:1px 5px;border-radius:6px;background:rgba(255,255,255,.07);font-size:12px}
.ac-starters{width:100%;display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}
.ac-starters button{display:flex;flex-direction:column;gap:4px;padding:12px;border:1px solid rgba(255,255,255,.09);border-radius:14px;background:#14171d;color:#eceff4;text-align:left}
.ac-starters button b{font-size:13px;font-weight:600}.ac-starters button small{font-size:12px;color:#8e99a8;line-height:1.35}
.ac-row{display:flex;flex-direction:column;gap:6px}
.ac-row-user{align-items:flex-end}
.ac-bubble-user{max-width:86%;padding:10px 14px;border-radius:18px 18px 5px 18px;background:#1c2129;border:1px solid rgba(255,255,255,.08)}
.ac-bubble-user p{margin:0;font-size:15px;line-height:1.48;white-space:pre-wrap;overflow-wrap:anywhere;color:#f3f6fa}
.ac-att-pill{display:inline-flex;align-items:center;gap:5px;margin-bottom:6px;padding:3px 8px;border-radius:99px;background:rgba(0,0,0,.32);font-size:11px;color:#cfd6e0}
.ac-sys{align-self:center;padding:6px 12px;border-radius:12px;background:rgba(255,255,255,.05);font-size:12px;color:#8e99a8;text-align:center}
.ac-row-ai{align-items:stretch;padding:2px 2px 4px}
.ac-ai-head{display:flex;align-items:center;gap:7px;font-size:12px;color:#cdaea9}
.ac-ai-badge{padding:2px 7px;border-radius:99px;background:color-mix(in srgb,var(--acc,#00b4ff) 24%,transparent);color:#fff;font-weight:600;font-size:11px;letter-spacing:.08em}
.ac-ai-model{font-size:11px;opacity:.85}
.ac-ai-head time{margin-left:auto;font-size:11px;opacity:.7}
.ac-tools{display:flex;flex-wrap:wrap;gap:6px;margin:2px 0}
.ac-tool-card{display:inline-flex;align-items:center;gap:7px;padding:6px 10px;border-radius:12px;background:rgba(75,224,138,.1);border:1px solid rgba(75,224,138,.26);font-size:12px;color:#d6ffe7}
.ac-tool-card b{display:block;font-weight:600}.ac-tool-card small{display:block;font-size:11px;color:#a5e5c1}
.ac-think{border:1px solid rgba(255,255,255,.1);border-radius:12px;background:rgba(255,255,255,.03);overflow:hidden}
.ac-think button{width:100%;display:flex;align-items:center;gap:6px;padding:7px 10px;border:0;background:none;color:#cdaea9;font-size:12px;text-align:left}
.ac-think pre{margin:0;padding:8px 10px;border-top:1px solid rgba(255,255,255,.08);font-size:12px;color:#cdaea9;white-space:pre-wrap;max-height:180px;overflow:auto}
.ac-md{font-size:15px;line-height:1.56;color:#fff4f1;overflow-wrap:anywhere}
.ac-md p{margin:0 0 10px}.ac-md p:last-child{margin-bottom:0}
.ac-md ul,.ac-md ol{margin:4px 0 10px;padding-left:20px}
.ac-md li{margin:3px 0}
.ac-md h1,.ac-md h2,.ac-md h3{margin:12px 0 6px;font-weight:600;line-height:1.3}
.ac-md h1{font-size:19px}.ac-md h2{font-size:17px}.ac-md h3{font-size:15px}
.ac-md code{padding:2px 5px;border-radius:6px;background:rgba(255,255,255,.1);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px}
.ac-md blockquote{margin:8px 0;padding:6px 12px;border-left:3px solid var(--acc,#00b4ff);background:rgba(255,255,255,.04);border-radius:0 10px 10px 0;color:#e6c8c3}
.ac-md table{width:100%;border-collapse:collapse;margin:8px 0;font-size:13px;display:block;overflow-x:auto}
.ac-md th,.ac-md td{padding:6px 9px;border:1px solid rgba(255,255,255,.14);text-align:left}
.ac-md th{background:rgba(255,255,255,.08)}
.ac-code{margin:10px 0;border-radius:14px;border:1px solid rgba(255,255,255,.12);background:#0f090a;overflow:hidden}
.ac-code-bar{display:flex;align-items:center;justify-content:space-between;padding:6px 10px;background:rgba(255,255,255,.06);font-size:11px;color:#cdaea9}
.ac-code-bar button{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border:0;border-radius:8px;background:rgba(255,255,255,.08);color:#fff4f1;font-size:11px}
.ac-code pre{margin:0;padding:10px 12px;overflow-x:auto;font-size:13px;line-height:1.45}
.ac-code pre code{padding:0;background:none}
.ac-typing{color:#cdaea9;font-style:italic}
.ac-actions{display:flex;align-items:center;gap:2px;margin-top:2px}
.ac-actions button{display:grid;place-items:center;width:30px;height:30px;padding:0;border:0;border-radius:8px;background:none;color:#8e99a8}
.ac-actions button:active{background:rgba(255,255,255,.08);color:#eceff4}
.ac-action-time{margin-left:6px;font-size:11px;color:#6c7684}
.ac-att-bar{display:flex;align-items:center;gap:10px;margin:0 12px 6px;padding:7px 10px;border-radius:14px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1)}
.ac-att-thumb{width:38px;height:38px;border-radius:8px;object-fit:cover}
.ac-att-doc{display:grid;place-items:center;width:36px;height:36px;border-radius:8px;background:rgba(255,255,255,.1)}
.ac-att-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
.ac-att-rm{display:grid;place-items:center;width:28px;height:28px;border:0;border-radius:50%;background:rgba(255,255,255,.1);color:#fff}
.ac-composer{display:flex;flex-direction:column;gap:4px;margin:0 10px;padding:10px 10px 8px;border-radius:20px;background:#14171d;border:1px solid rgba(255,255,255,.1);box-shadow:0 6px 24px rgba(0,0,0,.35)}
.ac-composer textarea{width:100%;max-height:120px;padding:2px 4px 6px;border:0;background:none;color:#f3f6fa;font:400 15px/1.38 "Geist Variable",sans-serif;resize:none;outline:none}
.ac-composer textarea::placeholder{color:#788392}
.ac-composer-bar{display:flex;align-items:center;gap:4px}
.ac-c-ico{flex:none;display:grid;place-items:center;width:32px;height:32px;border:0;border-radius:9px;background:none;color:#9aa5b4}
.ac-c-ico:active{background:rgba(255,255,255,.08);color:#fff}
.ac-inline-model{display:inline-flex;align-items:center;gap:5px;height:28px;max-width:48vw;padding:0 9px;border:1px solid rgba(255,255,255,.08);border-radius:8px;background:rgba(255,255,255,.04);color:#c8d1dc;font:500 12px "Geist Variable",sans-serif}
.ac-inline-model span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ac-bar-right{margin-left:auto;display:flex;align-items:center;gap:4px}
.ac-send{flex:none;display:grid;place-items:center;width:34px;height:34px;border:0;border-radius:50%;background:#eceff4;color:#0d0f12}
.ac-send.ac-mic{background:rgba(255,255,255,.1);color:#eceff4}
.ac-stop{border-radius:10px;background:#eceff4;color:#0d0f12}
.ac-drawer-scrim{position:fixed;inset:0;z-index:25;background:rgba(0,0,0,.62);display:flex}
.ac-drawer{width:min(330px,86vw);height:100%;display:flex;flex-direction:column;background:#0f1216;border-right:1px solid rgba(255,255,255,.08);padding:max(env(safe-area-inset-top),34px) 12px max(env(safe-area-inset-bottom),16px)}
.ac-drawer-top{display:flex;align-items:center;justify-content:space-between;padding:4px 4px 10px}
.ac-drawer-top b{display:block;font-size:15px;letter-spacing:.2em}.ac-drawer-top small{font-size:11px;color:#8e99a8}
.ac-dtabs{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;padding:3px;border-radius:12px;background:rgba(255,255,255,.05);margin-bottom:10px}
.ac-dtabs button{height:32px;border:0;border-radius:9px;background:none;color:#8e99a8;font:500 12px "Geist Variable",sans-serif}
.ac-dtabs button[aria-selected=true]{background:#eceff4;color:#0d0f12}
.ac-drawer-body{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:10px}
.ac-new-chat{display:flex;align-items:center;justify-content:center;gap:8px;height:44px;border:0;border-radius:14px;background:#fff4f1;color:#1a0505;font:600 14px "Geist Variable",sans-serif}
.ac-search{display:flex;align-items:center;gap:8px;padding:0 12px;height:40px;border-radius:12px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);color:#cdaea9}
.ac-search input{flex:1;min-width:0;border:0;background:none;color:#fff4f1;font-size:13px;outline:none}
.ac-search button{border:0;background:none;color:#cdaea9;padding:0}
.ac-group{display:flex;flex-direction:column;gap:5px}
.ac-group-label{font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#a88782;padding:4px 4px 0}
.ac-conv{display:flex;align-items:center;gap:4px;border-radius:12px;background:rgba(255,255,255,.03);border:1px solid transparent}
.ac-conv.on{background:color-mix(in srgb,var(--acc,#00b4ff) 18%,rgba(255,255,255,.05));border-color:color-mix(in srgb,var(--acc,#00b4ff) 45%,transparent)}
.ac-conv-main{flex:1;min-width:0;padding:9px 10px;border:0;background:none;color:#fff4f1;text-align:left}
.ac-conv-main b{display:block;font-size:13px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ac-conv-main small{display:block;font-size:11px;color:#cdaea9;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:2px}
.ac-conv-del{flex:none;width:34px;height:34px;display:grid;place-items:center;border:0;background:none;color:#cdaea9}
.ac-hits{display:flex;flex-direction:column;gap:6px}
.ac-hit{padding:9px 10px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04);color:#fff4f1;text-align:left}
.ac-hit b{display:block;font-size:12px;color:#ff9a5a}.ac-hit small{display:block;font-size:12px;color:#e6d0cc;margin-top:2px}
.ac-mem-add{display:flex;flex-direction:column;gap:6px;padding:10px;border-radius:14px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1)}
.ac-mem-add input{height:38px;padding:0 10px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:#0c0405;color:#fff4f1;font-size:13px}
.ac-mem-add button{height:38px;border:0;border-radius:10px;background:var(--acc,#00b4ff);color:#fff;font:600 13px "Geist Variable",sans-serif}
.ac-mem-add button:disabled{opacity:.45}
.ac-mem-actions{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}
.ac-mem-actions button{display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 4px;border:1px solid rgba(255,255,255,.1);border-radius:12px;background:rgba(255,255,255,.04);color:#fff4f1;font-size:11px}
.ac-md-editor{display:flex;flex-direction:column;gap:8px}
.ac-md-editor textarea{width:100%;padding:10px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:#090405;color:#fff4f1;font-family:ui-monospace,monospace;font-size:12px;line-height:1.45}
.ac-mem-list{display:flex;flex-direction:column;gap:6px}
.ac-mem-item{display:flex;align-items:flex-start;gap:8px;padding:9px 10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08)}
.ac-mem-item div{flex:1;min-width:0}.ac-mem-item em{display:block;font-style:normal;font-size:11px;color:#ff9a5a;font-weight:600}.ac-mem-item span{display:block;font-size:13px;line-height:1.4;margin-top:2px}
.ac-mem-item button{flex:none;border:0;background:none;color:#cdaea9;padding:4px}
.ac-muted{font-size:13px;color:#a88782;text-align:center;padding:12px 6px}
.ac-hitl-stack{display:flex;flex-direction:column;gap:8px;margin:0 12px 8px;max-height:46vh;overflow-y:auto}
.ac-hitl{display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:18px;background:linear-gradient(160deg,rgba(255,170,60,.16),rgba(30,12,8,.96));border:1px solid rgba(255,170,60,.45);box-shadow:0 10px 30px rgba(0,0,0,.5)}
.ac-hitl-fin{background:linear-gradient(160deg,rgba(255,42,31,.22),rgba(30,8,8,.96));border-color:rgba(255,80,60,.6)}
.ac-hitl-head{display:flex;gap:9px;align-items:flex-start;color:#ffc27a}
.ac-hitl-head b{display:block;font-size:14px;color:#fff4f1}.ac-hitl-head small{display:block;font-size:12px;color:#f0d2c4;margin-top:2px;overflow-wrap:anywhere}
.ac-hitl-reason{margin:0;font-size:12px;line-height:1.4;color:#e0c2b8}.ac-hitl-reason em{font-style:normal;color:#ffb36b;margin-left:4px}
.ac-hitl-btns{display:flex;flex-wrap:wrap;gap:6px}
.ac-hitl-btns button{flex:1 1 auto;min-height:38px;padding:0 12px;border-radius:12px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.07);color:#fff4f1;font-size:13px;font-weight:600}
.ac-hitl-btns button.ok{background:#4be08a;border-color:#4be08a;color:#06210f}
.ac-hitl-btns button.no{background:rgba(255,42,31,.2);border-color:rgba(255,80,60,.5)}
.ac-task{display:flex;gap:8px;align-items:flex-start;padding:10px;border-radius:14px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.08)}
.ac-task-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.ac-task-main b{display:flex;align-items:center;gap:5px;font-size:13px}.ac-task-main small{font-size:11px;color:#cdaea9;overflow-wrap:anywhere}
.ac-task-ins{color:#a88782!important}
.ac-task-btns{display:flex;gap:2px}.ac-task-btns button{display:grid;place-items:center;width:32px;height:32px;border:0;border-radius:10px;background:rgba(255,255,255,.07);color:#fff4f1}
.ac-run{display:flex;flex-direction:column;gap:2px;padding:8px 10px;border-radius:12px;background:rgba(75,224,138,.07);border:1px solid rgba(75,224,138,.18)}
.ac-run.err{background:rgba(255,42,31,.08);border-color:rgba(255,80,60,.25)}
.ac-run b{font-size:12px}.ac-run small{font-size:11px;color:#cdaea9;overflow-wrap:anywhere}
.ac-preview-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px}
.ac-preview-head button{border:0;background:none;color:#cdaea9}
.ac-preview{margin:0;max-height:40vh;overflow:auto;padding:10px;border-radius:12px;background:#0a0405;border:1px solid rgba(255,255,255,.1);font-size:11px;white-space:pre-wrap;overflow-wrap:anywhere;color:#ffd8d0}
`;
