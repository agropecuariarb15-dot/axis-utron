package com.ultron.phone

import java.text.Normalizer
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Pure Kotlin rules for AXIS 3-Tier Persistent Memory ("Cero Olvidos", Open-Axis by Eduardo Pecchio).
 * Inspired by Hermes Agent (3-tier SQLite FTS + curated MEMORY.md + episodic Markdown) and OpenClaw.
 * Kept Android-free so every formatter, parser, and sanitizer is covered by fast JVM unit tests.
 */
object AxisMemoryRules {
    data class MemoryItem(
        val id: Long,
        val category: String,
        val fact: String,
        val updatedAt: Long,
    )

    data class MessageRecord(
        val id: Long,
        val role: String,
        val content: String,
        val model: String = "",
        val createdAt: Long = 0L,
    )

    const val MAX_WORKING_MESSAGES = 24
    const val MAX_WORKING_CHARS = 28_000

    val DEFAULT_SKILLS_INDEX_MD = """
        # AXIS · Índice de Habilidades Activas (Open-Axis)

        Creado por **Eduardo Pecchio** · Solo para Android & HyperOS 4.0

        ## Herramientas de Memoria ("Cero Olvidos")
        - `save_memory(categoria, hecho)` — Guarda preferencias, reglas, proyectos y hechos permanentes en `MEMORY.md` + índice SQLite FTS4.
        - `update_memory(id, nuevo_hecho)` — Actualiza un dato permanente existente cuando cambia.
        - `search_memory(consulta)` — Busca al instante en `MEMORY.md` y en todos los historiales pasados vía FTS4.

        ## Habilidades Nativas de Android
        - **AXIS Live:** Voz realista full-duplex (Gemini Live / OpenAI Realtime) con cancelación de eco por hardware.
        - **Visión IA:** Análisis de fotos, documentos y cámara en tiempo real.
        - **Modo Guía Visual:** Anillo pulsante con puntero sin tocar nada.
        - **AXIS Control (HyperOS 4.0):** Control de apps, brillo, volumen, DND, capturas, notificaciones y `AXIS Doctor`.
    """.trimIndent() + "\n"

    /** Generates a clean filesystem-safe slug for episodic history Markdown filenames. */
    fun slugify(input: String, maxLen: Int = 42): String {
        val normalized = Normalizer.normalize(input.trim(), Normalizer.Form.NFD)
            .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
            .lowercase(Locale.US)
            .replace(Regex("[^a-z0-9]+"), "-")
            .trim('-')
        val safe = if (normalized.isBlank()) "sesion" else normalized
        return safe.take(maxLen).trimEnd('-').ifBlank { "sesion" }
    }

    /** Formats epoch milliseconds as YYYY-MM and YYYY-MM-DD_HH-mm for /historiales/YYYY-MM/... */
    fun historyPath(createdAtMs: Long, title: String): Pair<String, String> {
        val d = Date(createdAtMs)
        val month = SimpleDateFormat("yyyy-MM", Locale.US).format(d)
        val stamp = SimpleDateFormat("yyyy-MM-dd_HH-mm", Locale.US).format(d)
        val file = "${stamp}_${slugify(title)}.md"
        return month to file
    }

    /** Formats Tier 2 permanent memories into human-readable & LLM-friendly MEMORY.md. */
    fun formatMemoryMarkdown(items: List<MemoryItem>): String {
        val sb = StringBuilder()
        sb.appendLine("# AXIS · Memoria Permanente (MEMORY.md)")
        sb.appendLine()
        sb.appendLine("> Generado automáticamente por **AXIS (Open-Axis · Eduardo Pecchio)**. Puedes editar este archivo desde la app.")
        sb.appendLine()
        if (items.isEmpty()) {
            sb.appendLine("_Todavía no hay hechos permanentes guardados._")
            return sb.toString()
        }
        val grouped = items.groupBy { it.category.trim().ifBlank { "General" } }
        for ((category, list) in grouped) {
            sb.appendLine("## $category")
            for (m in list) {
                sb.appendLine("- [#${m.id}] ${m.fact.replace("\n", " ").trim()}")
            }
            sb.appendLine()
        }
        return sb.toString()
    }

    /** Parses an edited MEMORY.md file back into (category, fact) pairs so user edits sync into SQLite + FTS. */
    fun parseMemoryMarkdown(raw: String): List<Pair<String, String>> {
        val out = mutableListOf<Pair<String, String>>()
        var category = "General"
        for (line in raw.lines()) {
            val trimmed = line.trim()
            if (trimmed.startsWith("## ")) {
                category = trimmed.removePrefix("## ").trim().ifBlank { "General" }
            } else if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
                val cleaned = trimmed.substring(2).replace(Regex("""^\[#\d+\]\s*"""), "").trim()
                if (cleaned.isNotBlank() && !cleaned.startsWith("_")) {
                    out += category to cleaned
                }
            }
        }
        return out
    }

    /** Formats Tier 3 full episodic conversation history with YAML frontmatter. */
    fun formatConversationMarkdown(
        id: String,
        title: String,
        model: String,
        summary: String,
        createdAtMs: Long,
        messages: List<MessageRecord>,
    ): String {
        val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).format(Date(createdAtMs))
        val safeTitle = title.replace("\"", "'").ifBlank { "Conversación con AXIS" }
        val safeModel = model.replace("\"", "'").ifBlank { "auto" }
        val safeSummary = summary.replace("\"", "'").replace("\n", " ").trim()
        val sb = StringBuilder()
        sb.appendLine("---")
        sb.appendLine("id: \"$id\"")
        sb.appendLine("title: \"$safeTitle\"")
        sb.appendLine("date: \"$iso\"")
        sb.appendLine("model: \"$safeModel\"")
        sb.appendLine("summary: \"$safeSummary\"")
        sb.appendLine("agent: \"AXIS (Open-Axis · Eduardo Pecchio)\"")
        sb.appendLine("---")
        sb.appendLine()
        sb.appendLine("# $safeTitle")
        sb.appendLine()
        val timeFmt = SimpleDateFormat("HH:mm", Locale.US)
        for (msg in messages) {
            val who = when (msg.role) {
                "user" -> "Usuario"
                "assistant", "ultron" -> if (msg.model.isNotBlank()) "AXIS (${msg.model})" else "AXIS"
                else -> "Sistema"
            }
            val at = if (msg.createdAt > 0L) " · ${timeFmt.format(Date(msg.createdAt))}" else ""
            sb.appendLine("### $who$at")
            sb.appendLine()
            sb.appendLine(msg.content.trim())
            sb.appendLine()
        }
        return sb.toString()
    }

    /** Sanitizes user search text into a safe SQLite FTS4 prefix query so special chars never throw SQLiteException. */
    fun sanitizeFtsQuery(raw: String): String {
        val tokens = Normalizer.normalize(raw, Normalizer.Form.NFD)
            .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
            .lowercase(Locale.US)
            .replace(Regex("[^a-z0-9\\s]"), " ")
            .trim()
            .split(Regex("\\s+"))
            .filter { it.length >= 2 }
            .distinct()
            .take(8)
        if (tokens.isEmpty()) return ""
        return tokens.joinToString(" ") { "$it*" }
    }

    /** True when Tier-1 working memory is approaching context budget and should compact older turns. */
    fun needsCompaction(messageCount: Int, totalChars: Int): Boolean =
        messageCount > MAX_WORKING_MESSAGES || totalChars > MAX_WORKING_CHARS
}
