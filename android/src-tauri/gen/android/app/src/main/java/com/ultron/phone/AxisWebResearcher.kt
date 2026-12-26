package com.ultron.phone

import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

/**
 * Phase 4: Clean Multi-Engine Web Search & SSRF-Safe Web Scraper for AXIS (Open-Axis).
 *
 * Synthesizes:
 * - Nyral's multi-engine cascade (DuckDuckGo HTML -> Bing RSS -> Wikipedia), anti-loop streak guard,
 *   SSRF host blocking, and `[UNTRUSTED_WEB_CONTENT]` boundary fencing
 * - Mika's bounded pagination (`offset` + `maxChars`) so external pages never overflow LLM context.
 */
object AxisWebResearcher {
    private const val UA = "Mozilla/5.0 (Linux; Android 15; Poco F8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
    private val http = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(18, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    private val searchStreak = AtomicInteger(0)
    private val lastSearchAt = AtomicLong(0L)

    data class SearchResult(val title: String, val url: String, val snippet: String)

    /** Multi-engine web search returning clean, fenced results with anti-loop streak protection. */
    fun search(query: String, maxResults: Int = 5): String {
        val q = query.trim()
        if (q.isEmpty()) return "Error: consulta vacía."
        if (q.length > 200) return "Error: consulta demasiado larga (máximo 200 caracteres)."
        val limit = maxResults.coerceIn(1, 8)

        val now = System.currentTimeMillis()
        val prev = lastSearchAt.getAndSet(now)
        val streak = if (now - prev in 1..180_000L) searchStreak.incrementAndGet() else {
            searchStreak.set(1)
            1
        }

        val attempts: List<Pair<String, () -> List<SearchResult>>> = listOf(
            "DuckDuckGo" to { searchDuckDuckGo(q, limit) },
            "Bing RSS" to { searchBingRss(q, limit) },
            "Wikipedia" to { searchWikipedia(q, limit) },
        )

        var results: List<SearchResult> = emptyList()
        var engineUsed = ""
        val errs = mutableListOf<String>()
        for ((name, fn) in attempts) {
            try {
                val found = fn()
                if (found.isNotEmpty()) {
                    results = found.take(limit)
                    engineUsed = name
                    break
                }
            } catch (e: Exception) {
                errs += "$name: ${e.message}"
            }
        }
        if (results.isEmpty()) {
            return "Sin resultados web para \"$q\". Detalles: ${errs.joinToString("; ")}"
        }

        val formatted = buildString {
            appendLine("Resultados de búsqueda ($engineUsed) para \"$q\":")
            results.forEachIndexed { idx, r ->
                appendLine("${idx + 1}. ${r.title}")
                appendLine("   URL: ${r.url}")
                if (r.snippet.isNotBlank()) appendLine("   Resumen: ${r.snippet}")
            }
            if (streak >= 4) {
                appendLine("\n[Aviso de convergencia: $streak búsquedas consecutivas; responde con lo ya encontrado si es suficiente.]")
            }
        }
        return AgentToolsSchema.fenceUntrustedWebContent("search:$engineUsed", formatted, maxChars = 4000, offset = 0)
    }

    /** SSRF-protected URL scraper with HTML->clean-text extraction and bounded pagination. */
    fun scrapeUrl(rawUrl: String, maxChars: Int = 3000, offset: Int = 0): String {
        val url = rawUrl.trim()
        if (!AgentToolsSchema.isUrlSafeForFetch(url)) {
            return "Bloqueado por protección SSRF: solo se permiten URLs públicas http/https (se bloquean localhost, redes privadas y file://)."
        }
        val req = Request.Builder()
            .url(url)
            .header("User-Agent", UA)
            .header("Accept", "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8")
            .header("Accept-Language", "es-419,es;q=0.9,en;q=0.8")
            .get()
            .build()
        return try {
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return "Error HTTP ${resp.code} al leer $url"
                val finalUrl = resp.request.url.toString()
                if (!AgentToolsSchema.isUrlSafeForFetch(finalUrl)) {
                    return "Redirección bloqueada por protección SSRF."
                }
                val raw = resp.body?.string()?.take(250_000) ?: ""
                val clean = htmlToCleanText(raw)
                if (clean.isBlank()) {
                    return "La página no devolvió texto visible (puede requerir renderizado JS)."
                }
                AgentToolsSchema.fenceUntrustedWebContent(finalUrl, clean, maxChars = maxChars, offset = offset)
            }
        } catch (e: Exception) {
            "Error al descargar $url: ${PilotRules.scrubSecrets(e.message ?: "fallo de red")}"
        }
    }

    /**
     * Obscura-inspired structural HTML -> clean Markdown extractor.
     * Drops boilerplate containers (script, style, nav, header, footer, aside, form, svg, noscript),
     * preserves headings (`#`), list items (`- `), paragraphs, and decodes entities cleanly.
     */
    fun htmlToCleanText(html: String): String {
        val stripped = html
            // Drop non-content and boilerplate layout blocks
            .replace(Regex("""<(script|style|noscript|svg|head|nav|footer|header|aside|form|button|iframe)[^>]*>[\s\S]*?</\1>""", RegexOption.IGNORE_CASE), "\n")
            // Strip HTML comments
            .replace(Regex("""<!--[\s\S]*?-->"""), "")
            // Convert headings to Markdown
            .replace(Regex("""<h1[^>]*>([\s\S]*?)</h1>""", RegexOption.IGNORE_CASE)) { "\n\n# ${it.groupValues[1].trim()}\n\n" }
            .replace(Regex("""<h2[^>]*>([\s\S]*?)</h2>""", RegexOption.IGNORE_CASE)) { "\n\n## ${it.groupValues[1].trim()}\n\n" }
            .replace(Regex("""<h3[^>]*>([\s\S]*?)</h3>""", RegexOption.IGNORE_CASE)) { "\n\n### ${it.groupValues[1].trim()}\n\n" }
            .replace(Regex("""<h[4-6][^>]*>([\s\S]*?)</h[4-6]>""", RegexOption.IGNORE_CASE)) { "\n\n#### ${it.groupValues[1].trim()}\n\n" }
            // Preserve list items and blockquotes
            .replace(Regex("""<li[^>]*>""", RegexOption.IGNORE_CASE), "\n- ")
            .replace(Regex("""<blockquote[^>]*>""", RegexOption.IGNORE_CASE), "\n> ")
            .replace(Regex("""<(br|p|div|tr|section|article)[^>]*>""", RegexOption.IGNORE_CASE), "\n")
            // Strip remaining tags
            .replace(Regex("""<[^>]+>"""), " ")
        return decodeEntities(stripped)
            .lines()
            .map { it.replace(Regex("""[ \t]+"""), " ").trim() }
            .filter { it.isNotBlank() && it != "-" && it != ">" }
            .joinToString("\n")
            .replace(Regex("""\n{3,}"""), "\n\n")
            .trim()
    }

    private fun searchDuckDuckGo(query: String, limit: Int): List<SearchResult> {
        val url = "https://html.duckduckgo.com/html/?q=${URLEncoder.encode(query, "UTF-8")}"
        val req = Request.Builder().url(url).header("User-Agent", UA).get().build()
        val html = http.newCall(req).execute().use { if (it.isSuccessful) it.body?.string() ?: "" else "" }
        if (html.isBlank() || html.contains("please prove you are human", ignoreCase = true)) return emptyList()
        val links = Regex("""class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)</a>""").findAll(html).toList()
        val snips = Regex("""class="result__snippet"[^>]*>([\s\S]*?)</(?:a|div|span)>""").findAll(html).map { decodeEntities(it.groupValues[1].replace(Regex("<[^>]+>"), "")) }.toList()
        return links.take(limit).mapIndexed { i, m ->
            val rawHref = decodeEntities(m.groupValues[1])
            val target = Regex("""uddg=([^&]+)""").find(rawHref)?.groupValues?.get(1)?.let { java.net.URLDecoder.decode(it, "UTF-8") } ?: rawHref
            val title = decodeEntities(m.groupValues[2].replace(Regex("<[^>]+>"), "")).trim()
            SearchResult(title, target, snips.getOrElse(i) { "" }.trim())
        }.filter { it.title.isNotBlank() && it.url.startsWith("http") }
    }

    private fun searchBingRss(query: String, limit: Int): List<SearchResult> {
        val url = "https://www.bing.com/search?format=rss&q=${URLEncoder.encode(query, "UTF-8")}"
        val req = Request.Builder().url(url).header("User-Agent", UA).get().build()
        val xml = http.newCall(req).execute().use { if (it.isSuccessful) it.body?.string() ?: "" else "" }
        val items = Regex("""<item>([\s\S]*?)</item>""").findAll(xml).take(limit).toList()
        return items.mapNotNull { m ->
            val block = m.groupValues[1]
            val title = Regex("""<title>([\s\S]*?)</title>""").find(block)?.groupValues?.get(1)?.let(::decodeEntities)?.trim() ?: return@mapNotNull null
            val link = Regex("""<link>([\s\S]*?)</link>""").find(block)?.groupValues?.get(1)?.let(::decodeEntities)?.trim() ?: return@mapNotNull null
            val desc = Regex("""<description>([\s\S]*?)</description>""").find(block)?.groupValues?.get(1)?.let(::decodeEntities)?.replace(Regex("<[^>]+>"), "")?.trim() ?: ""
            SearchResult(title, link, desc)
        }
    }

    private fun searchWikipedia(query: String, limit: Int): List<SearchResult> {
        val url = "https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=${URLEncoder.encode(query, "UTF-8")}&utf8=&format=json&srlimit=$limit"
        val req = Request.Builder().url(url).header("User-Agent", UA).get().build()
        val body = http.newCall(req).execute().use { if (it.isSuccessful) it.body?.string() ?: "" else "" }
        if (body.isBlank()) return emptyList()
        val arr = JSONObject(body).optJSONObject("query")?.optJSONArray("search") ?: return emptyList()
        val out = mutableListOf<SearchResult>()
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            val title = o.optString("title")
            val snippet = decodeEntities(o.optString("snippet").replace(Regex("<[^>]+>"), ""))
            out += SearchResult(title, "https://es.wikipedia.org/wiki/${URLEncoder.encode(title.replace(" ", "_"), "UTF-8")}", snippet)
        }
        return out
    }

    private fun decodeEntities(s: String): String = s
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&nbsp;", " ")
        .replace("<![CDATA[", "")
        .replace("]]>", "")
}
