package com.ultron.phone

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import java.io.File
import java.util.UUID

/**
 * 3-Tier Persistent Memory Store ("Cero Olvidos") for AXIS (Open-Axis · Eduardo Pecchio).
 *
 * - Tier 1 (Working Memory): SQLite `conversations` + `messages` with fast session retrieval.
 * - Tier 2 (Semantic Memory): SQLite `memories` + `memories_fts` (FTS4) synchronized in real time with `core/MEMORY.md`.
 * - Tier 3 (Episodic History): Full Markdown sessions under `historiales/YYYY-MM/YYYY-MM-DD_HH-mm_<slug>.md`
 *   with YAML frontmatter + `messages_fts` (FTS4) for instant LibreChat-style global search.
 */
class AxisMemoryStore(private val context: Context) :
    SQLiteOpenHelper(context, "axis_memory.db", null, 1) {

    data class Conversation(
        val id: String,
        val title: String,
        val model: String,
        val summary: String,
        val mdPath: String,
        val createdAt: Long,
        val updatedAt: Long,
        val messageCount: Int,
        val lastSnippet: String,
    )

    data class Message(
        val id: Long,
        val conversationId: String,
        val role: String,
        val content: String,
        val model: String,
        val toolsJson: String,
        val hasImage: Boolean,
        val createdAt: Long,
    )

    data class SearchHit(
        val kind: String, // "memory" or "message"
        val id: String,
        val conversationId: String,
        val title: String,
        val snippet: String,
        val updatedAt: Long,
    )

    val rootDir: File = File(context.filesDir, "Axis_AI_Memory").apply { mkdirs() }
    val coreDir: File = File(rootDir, "core").apply { mkdirs() }
    val historyDir: File = File(rootDir, "historiales").apply { mkdirs() }
    val backupDir: File = File(rootDir, "backup").apply { mkdirs() }
    val memoryFile: File = File(coreDir, "MEMORY.md")
    val skillsFile: File = File(coreDir, "SKILLS_INDEX.md")

    init {
        if (!skillsFile.exists()) {
            skillsFile.writeText(AxisMemoryRules.DEFAULT_SKILLS_INDEX_MD, Charsets.UTF_8)
        }
        if (!memoryFile.exists()) {
            syncMemoryMarkdown()
        }
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE conversations (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                model TEXT NOT NULL DEFAULT 'auto',
                summary TEXT NOT NULL DEFAULT '',
                md_path TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """.trimIndent(),
        )
        db.execSQL(
            """
            CREATE TABLE messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                conversation_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                model TEXT NOT NULL DEFAULT '',
                tools_json TEXT NOT NULL DEFAULT '[]',
                has_image INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE INDEX idx_messages_conv ON messages(conversation_id, created_at)")
        db.execSQL("CREATE VIRTUAL TABLE messages_fts USING fts4(conversation_id, role, content, tokenize=unicode61)")
        db.execSQL(
            """
            CREATE TABLE memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category TEXT NOT NULL DEFAULT 'General',
                fact TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE VIRTUAL TABLE memories_fts USING fts4(category, fact, tokenize=unicode61)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Schema v1
    }

    // --------------------------------------------------------- Conversations (Tier 1 + Tier 3)
    @Synchronized
    fun createConversation(title: String = "Nueva conversación", model: String = "auto"): Conversation {
        val now = System.currentTimeMillis()
        val id = UUID.randomUUID().toString().take(12)
        val (month, file) = AxisMemoryRules.historyPath(now, title)
        val relPath = "historiales/$month/$file"
        val cv = ContentValues().apply {
            put("id", id)
            put("title", title.ifBlank { "Nueva conversación" })
            put("model", model.ifBlank { "auto" })
            put("summary", "")
            put("md_path", relPath)
            put("created_at", now)
            put("updated_at", now)
        }
        writableDatabase.insertOrThrow("conversations", null, cv)
        writeConversationMarkdown(id)
        return getConversation(id)!!
    }

    @Synchronized
    fun getConversation(id: String): Conversation? {
        val sql = """
            SELECT c.id, c.title, c.model, c.summary, c.md_path, c.created_at, c.updated_at,
                   (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS cnt,
                   COALESCE((SELECT m2.content FROM messages m2 WHERE m2.conversation_id = c.id ORDER BY m2.id DESC LIMIT 1), '') AS last_msg
            FROM conversations c WHERE c.id = ?
        """.trimIndent()
        readableDatabase.rawQuery(sql, arrayOf(id)).use { cur ->
            if (!cur.moveToFirst()) return null
            return Conversation(
                id = cur.getString(0),
                title = cur.getString(1),
                model = cur.getString(2),
                summary = cur.getString(3),
                mdPath = cur.getString(4),
                createdAt = cur.getLong(5),
                updatedAt = cur.getLong(6),
                messageCount = cur.getInt(7),
                lastSnippet = cur.getString(8).replace("\n", " ").take(90),
            )
        }
    }

    @Synchronized
    fun listConversations(limit: Int = 80): List<Conversation> {
        val out = mutableListOf<Conversation>()
        val sql = """
            SELECT c.id, c.title, c.model, c.summary, c.md_path, c.created_at, c.updated_at,
                   (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS cnt,
                   COALESCE((SELECT m2.content FROM messages m2 WHERE m2.conversation_id = c.id ORDER BY m2.id DESC LIMIT 1), '') AS last_msg
            FROM conversations c
            ORDER BY c.updated_at DESC
            LIMIT ?
        """.trimIndent()
        readableDatabase.rawQuery(sql, arrayOf(limit.toString())).use { cur ->
            while (cur.moveToNext()) {
                out += Conversation(
                    id = cur.getString(0),
                    title = cur.getString(1),
                    model = cur.getString(2),
                    summary = cur.getString(3),
                    mdPath = cur.getString(4),
                    createdAt = cur.getLong(5),
                    updatedAt = cur.getLong(6),
                    messageCount = cur.getInt(7),
                    lastSnippet = cur.getString(8).replace("\n", " ").take(90),
                )
            }
        }
        return out
    }

    @Synchronized
    fun renameConversation(id: String, title: String, model: String? = null) {
        val cv = ContentValues().apply {
            if (title.isNotBlank()) put("title", title.trim().take(80))
            if (!model.isNullOrBlank()) put("model", model.trim())
            put("updated_at", System.currentTimeMillis())
        }
        writableDatabase.update("conversations", cv, "id = ?", arrayOf(id))
        writeConversationMarkdown(id)
    }

    @Synchronized
    fun deleteConversation(id: String) {
        val conv = getConversation(id)
        writableDatabase.delete("messages", "conversation_id = ?", arrayOf(id))
        writableDatabase.delete("messages_fts", "conversation_id = ?", arrayOf(id))
        writableDatabase.delete("conversations", "id = ?", arrayOf(id))
        if (conv != null && conv.mdPath.isNotBlank()) {
            runCatching { File(rootDir, conv.mdPath).delete() }
        }
    }

    @Synchronized
    fun clearConversation(id: String) {
        writableDatabase.delete("messages", "conversation_id = ?", arrayOf(id))
        writableDatabase.delete("messages_fts", "conversation_id = ?", arrayOf(id))
        writableDatabase.update(
            "conversations",
            ContentValues().apply { put("updated_at", System.currentTimeMillis()) },
            "id = ?",
            arrayOf(id),
        )
        writeConversationMarkdown(id)
    }

    // --------------------------------------------------------- Messages (Tier 1 + Tier 3 FTS)
    @Synchronized
    fun getMessages(conversationId: String, limit: Int = 200): List<Message> {
        val out = mutableListOf<Message>()
        readableDatabase.rawQuery(
            "SELECT id, conversation_id, role, content, model, tools_json, has_image, created_at FROM messages WHERE conversation_id = ? ORDER BY id ASC LIMIT ?",
            arrayOf(conversationId, limit.toString()),
        ).use { cur ->
            while (cur.moveToNext()) {
                out += Message(
                    id = cur.getLong(0),
                    conversationId = cur.getString(1),
                    role = cur.getString(2),
                    content = cur.getString(3),
                    model = cur.getString(4),
                    toolsJson = cur.getString(5),
                    hasImage = cur.getInt(6) != 0,
                    createdAt = cur.getLong(7),
                )
            }
        }
        return out
    }

    @Synchronized
    fun appendMessage(
        conversationId: String,
        role: String,
        content: String,
        model: String = "",
        toolsJson: String = "[]",
        hasImage: Boolean = false,
    ): Message {
        val now = System.currentTimeMillis()
        val conv = getConversation(conversationId) ?: createConversation(
            title = if (role == "user") content.trim().take(48) else "Nueva conversación",
            model = model.ifBlank { "auto" },
        )
        val cid = conv.id
        val cv = ContentValues().apply {
            put("conversation_id", cid)
            put("role", role)
            put("content", content)
            put("model", model)
            put("tools_json", toolsJson.ifBlank { "[]" })
            put("has_image", if (hasImage) 1 else 0)
            put("created_at", now)
        }
        val rowId = writableDatabase.insertOrThrow("messages", null, cv)
        writableDatabase.insert(
            "messages_fts",
            null,
            ContentValues().apply {
                put("docid", rowId)
                put("conversation_id", cid)
                put("role", role)
                put("content", content)
            },
        )
        // Auto-title conversation from the first real user prompt
        val nextTitle = if (role == "user" && (conv.title == "Nueva conversación" || conv.title.isBlank())) {
            content.replace("\n", " ").trim().take(54).ifBlank { conv.title }
        } else {
            conv.title
        }
        val convPatch = ContentValues().apply {
            put("title", nextTitle)
            if (model.isNotBlank()) put("model", model)
            put("updated_at", now)
        }
        writableDatabase.update("conversations", convPatch, "id = ?", arrayOf(cid))
        writeConversationMarkdown(cid)
        return Message(rowId, cid, role, content, model, toolsJson, hasImage, now)
    }

    private fun writeConversationMarkdown(conversationId: String) {
        val conv = getConversation(conversationId) ?: return
        val msgs = getMessages(conversationId, 500).map {
            AxisMemoryRules.MessageRecord(it.id, it.role, it.content, it.model, it.createdAt)
        }
        val relPath = conv.mdPath.ifBlank {
            val (m, f) = AxisMemoryRules.historyPath(conv.createdAt, conv.title)
            "historiales/$m/$f"
        }
        val outFile = File(rootDir, relPath)
        outFile.parentFile?.mkdirs()
        val md = AxisMemoryRules.formatConversationMarkdown(
            id = conv.id,
            title = conv.title,
            model = conv.model,
            summary = conv.summary,
            createdAtMs = conv.createdAt,
            messages = msgs,
        )
        outFile.writeText(md, Charsets.UTF_8)
    }

    // --------------------------------------------------------- Semantic Memory (Tier 2)
    @Synchronized
    fun listMemories(): List<AxisMemoryRules.MemoryItem> {
        val out = mutableListOf<AxisMemoryRules.MemoryItem>()
        readableDatabase.rawQuery(
            "SELECT id, category, fact, updated_at FROM memories ORDER BY category ASC, updated_at DESC",
            null,
        ).use { cur ->
            while (cur.moveToNext()) {
                out += AxisMemoryRules.MemoryItem(cur.getLong(0), cur.getString(1), cur.getString(2), cur.getLong(3))
            }
        }
        return out
    }

    @Synchronized
    fun saveMemory(category: String, fact: String): AxisMemoryRules.MemoryItem {
        val cleanCat = category.trim().ifBlank { "General" }.take(40)
        val cleanFact = fact.trim().take(600)
        val now = System.currentTimeMillis()
        // Deduplicate identical fact (case-insensitive)
        readableDatabase.rawQuery(
            "SELECT id FROM memories WHERE LOWER(fact) = LOWER(?) LIMIT 1",
            arrayOf(cleanFact),
        ).use { cur ->
            if (cur.moveToFirst()) {
                val existingId = cur.getLong(0)
                return updateMemory(existingId, cleanFact, cleanCat)
            }
        }
        val cv = ContentValues().apply {
            put("category", cleanCat)
            put("fact", cleanFact)
            put("created_at", now)
            put("updated_at", now)
        }
        val id = writableDatabase.insertOrThrow("memories", null, cv)
        writableDatabase.insert(
            "memories_fts",
            null,
            ContentValues().apply {
                put("docid", id)
                put("category", cleanCat)
                put("fact", cleanFact)
            },
        )
        syncMemoryMarkdown()
        return AxisMemoryRules.MemoryItem(id, cleanCat, cleanFact, now)
    }

    @Synchronized
    fun updateMemory(id: Long, newFact: String, category: String? = null): AxisMemoryRules.MemoryItem {
        val now = System.currentTimeMillis()
        val cleanFact = newFact.trim().take(600)
        val existingCat = readableDatabase.rawQuery("SELECT category FROM memories WHERE id = ?", arrayOf(id.toString())).use {
            if (it.moveToFirst()) it.getString(0) else "General"
        }
        val finalCat = category?.trim()?.ifBlank { existingCat } ?: existingCat
        val cv = ContentValues().apply {
            put("category", finalCat)
            put("fact", cleanFact)
            put("updated_at", now)
        }
        writableDatabase.update("memories", cv, "id = ?", arrayOf(id.toString()))
        writableDatabase.delete("memories_fts", "docid = ?", arrayOf(id.toString()))
        writableDatabase.insert(
            "memories_fts",
            null,
            ContentValues().apply {
                put("docid", id)
                put("category", finalCat)
                put("fact", cleanFact)
            },
        )
        syncMemoryMarkdown()
        return AxisMemoryRules.MemoryItem(id, finalCat, cleanFact, now)
    }

    @Synchronized
    fun deleteMemory(id: Long) {
        writableDatabase.delete("memories", "id = ?", arrayOf(id.toString()))
        writableDatabase.delete("memories_fts", "docid = ?", arrayOf(id.toString()))
        syncMemoryMarkdown()
    }

    @Synchronized
    fun getMemoryMarkdown(): String {
        if (!memoryFile.exists()) syncMemoryMarkdown()
        return memoryFile.readText(Charsets.UTF_8)
    }

    /** Saves direct user edits to MEMORY.md and rebuilds the SQLite + FTS4 memories table cleanly. */
    @Synchronized
    fun saveMemoryMarkdown(rawMarkdown: String): Int {
        val parsed = AxisMemoryRules.parseMemoryMarkdown(rawMarkdown)
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.delete("memories", null, null)
            db.delete("memories_fts", null, null)
            val now = System.currentTimeMillis()
            for ((cat, fact) in parsed) {
                val id = db.insertOrThrow(
                    "memories",
                    null,
                    ContentValues().apply {
                        put("category", cat)
                        put("fact", fact)
                        put("created_at", now)
                        put("updated_at", now)
                    },
                )
                db.insert(
                    "memories_fts",
                    null,
                    ContentValues().apply {
                        put("docid", id)
                        put("category", cat)
                        put("fact", fact)
                    },
                )
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        syncMemoryMarkdown()
        return parsed.size
    }

    @Synchronized
    fun syncMemoryMarkdown() {
        val md = AxisMemoryRules.formatMemoryMarkdown(listMemories())
        coreDir.mkdirs()
        memoryFile.writeText(md, Charsets.UTF_8)
    }

    // --------------------------------------------------------- Instant FTS4 Search (LibreChat + Hermes)
    @Synchronized
    fun searchAll(rawQuery: String, limit: Int = 25): List<SearchHit> {
        val fts = AxisMemoryRules.sanitizeFtsQuery(rawQuery)
        if (fts.isBlank()) return emptyList()
        val hits = mutableListOf<SearchHit>()
        // 1. Search Tier-2 permanent memories first
        runCatching {
            readableDatabase.rawQuery(
                """
                SELECT m.id, m.category, m.fact, m.updated_at
                FROM memories_fts f
                JOIN memories m ON m.id = f.docid
                WHERE memories_fts MATCH ?
                ORDER BY m.updated_at DESC
                LIMIT ?
                """.trimIndent(),
                arrayOf(fts, (limit / 2).coerceAtLeast(8).toString()),
            ).use { cur ->
                while (cur.moveToNext()) {
                    hits += SearchHit(
                        kind = "memory",
                        id = cur.getLong(0).toString(),
                        conversationId = "",
                        title = "Memoria · ${cur.getString(1)}",
                        snippet = cur.getString(2),
                        updatedAt = cur.getLong(3),
                    )
                }
            }
        }
        // 2. Search Tier-1 / Tier-3 conversation messages
        runCatching {
            readableDatabase.rawQuery(
                """
                SELECT m.id, m.conversation_id, COALESCE(c.title, 'Conversación'), m.content, m.created_at
                FROM messages_fts f
                JOIN messages m ON m.id = f.docid
                LEFT JOIN conversations c ON c.id = m.conversation_id
                WHERE messages_fts MATCH ?
                ORDER BY m.created_at DESC
                LIMIT ?
                """.trimIndent(),
                arrayOf(fts, limit.toString()),
            ).use { cur ->
                while (cur.moveToNext()) {
                    hits += SearchHit(
                        kind = "message",
                        id = cur.getLong(0).toString(),
                        conversationId = cur.getString(1),
                        title = cur.getString(2),
                        snippet = cur.getString(3).replace("\n", " ").take(180),
                        updatedAt = cur.getLong(4),
                    )
                }
            }
        }
        return hits
    }

    // --------------------------------------------------------- Snapshot & Local Export
    @Synchronized
    fun snapshotDatabaseForBackup(): File {
        backupDir.mkdirs()
        val src = context.getDatabasePath("axis_memory.db")
        val dst = File(backupDir, "axis_memory.db")
        if (src.exists()) src.copyTo(dst, overwrite = true)
        return dst
    }

    /** Exports MEMORY.md, SKILLS_INDEX.md, and all conversation .md histories into Android's public Documents/Axis_AI_Memory/. */
    @Synchronized
    fun exportLocalBackup(): Pair<Int, String> {
        syncMemoryMarkdown()
        snapshotDatabaseForBackup()
        val filesToExport = mutableListOf<Pair<String, File>>()
        if (memoryFile.exists()) filesToExport += "Axis_AI_Memory/core" to memoryFile
        if (skillsFile.exists()) filesToExport += "Axis_AI_Memory/core" to skillsFile
        historyDir.walkTopDown().filter { it.isFile && it.extension == "md" }.forEach { f ->
            val relParent = f.parentFile?.relativeTo(rootDir)?.path ?: "historiales"
            filesToExport += "Axis_AI_Memory/$relParent" to f
        }
        var exported = 0
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = context.contentResolver
            for ((relDir, src) in filesToExport) {
                val relativePath = "${Environment.DIRECTORY_DOCUMENTS}/$relDir/"
                runCatching {
                    resolver.delete(
                        MediaStore.Files.getContentUri("external"),
                        "${MediaStore.MediaColumns.RELATIVE_PATH}=? AND ${MediaStore.MediaColumns.DISPLAY_NAME}=?",
                        arrayOf(relativePath, src.name),
                    )
                    val values = ContentValues().apply {
                        put(MediaStore.MediaColumns.DISPLAY_NAME, src.name)
                        put(MediaStore.MediaColumns.MIME_TYPE, "text/markdown")
                        put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath)
                    }
                    val uri = resolver.insert(MediaStore.Files.getContentUri("external"), values)
                    if (uri != null) {
                        resolver.openOutputStream(uri)?.use { out ->
                            src.inputStream().use { it.copyTo(out) }
                        }
                        exported++
                    }
                }
            }
            return exported to "Documents/Axis_AI_Memory/"
        } else {
            val dstRoot = File(context.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS), "Axis_AI_Memory")
            for ((relDir, src) in filesToExport) {
                val sub = relDir.removePrefix("Axis_AI_Memory").trimStart('/')
                val dst = File(File(dstRoot, sub), src.name)
                dst.parentFile?.mkdirs()
                src.copyTo(dst, overwrite = true)
                exported++
            }
            return exported to dstRoot.absolutePath
        }
    }

    @Synchronized
    fun stats(): Triple<Int, Int, Int> {
        val convs = readableDatabase.rawQuery("SELECT COUNT(*) FROM conversations", null).use { if (it.moveToFirst()) it.getInt(0) else 0 }
        val msgs = readableDatabase.rawQuery("SELECT COUNT(*) FROM messages", null).use { if (it.moveToFirst()) it.getInt(0) else 0 }
        val mems = readableDatabase.rawQuery("SELECT COUNT(*) FROM memories", null).use { if (it.moveToFirst()) it.getInt(0) else 0 }
        return Triple(convs, msgs, mems)
    }

    companion object {
        @Volatile private var instance: AxisMemoryStore? = null

        fun get(context: Context): AxisMemoryStore =
            instance ?: synchronized(this) {
                instance ?: AxisMemoryStore(context.applicationContext).also { instance = it }
            }
    }
}
