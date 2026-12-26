/**
 * Vane-inspired chat utilities for AXIS v3.1.0 (dragonFly Systems).
 *
 * Includes:
 * - Smart follow-up suggestions (no Discover/News feed as requested)
 * - Quick local document export (`.md`, `.txt`, `.csv`, `.html`)
 * - Instant safe calculator widget
 */

export function generateFollowUpSuggestions(lastUserPrompt: string): string[] {
  const q = lastUserPrompt.trim().toLowerCase();
  if (!q) return [];
  if (/busca|investiga|qué es|que es|cómo|como|restaurante|precio/.test(q)) {
    return ['Dame un resumen más corto', 'Compara las opciones', 'Guárdalo en un documento'];
  }
  if (/pdf|word|documento|archivo|reporte|nota/.test(q)) {
    return ['Generar en Markdown', 'Exportar como texto', 'Hacer una versión corta'];
  }
  return ['Explícame más detalles', 'Dame un ejemplo práctico', 'Guarda esto en memoria'];
}

/** Downloads text content as a real local file from the chat. */
export function exportChatAsDocument(filename: string, content: string, mime = 'text/markdown;charset=utf-8'): boolean {
  try {
    const safeName = filename.replace(/[^\w.\-]/g, '_').slice(0, 64) || 'axis_documento.md';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch {
    return false;
  }
}

/** Evaluates simple safe arithmetic expressions instantaneously without calling any LLM. */
export function tryQuickCalc(text: string): string | null {
  const cleaned = text
    .trim()
    .replace(/^(cuánto es|cuanto es|calcula|calc)\s+/i, '')
    .replace(/[?¿!¡]/g, '')
    .trim();
  if (!/^[\d\s+\-*/().]+$/.test(cleaned) || !/\d/.test(cleaned) || !/[+\-*/]/.test(cleaned)) {
    return null;
  }
  try {
    const res = Function(`"use strict"; return (${cleaned});`)() as unknown;
    if (typeof res === 'number' && Number.isFinite(res)) {
      return `${cleaned} = **${res}**`;
    }
  } catch {
    /* ignore */
  }
  return null;
}
