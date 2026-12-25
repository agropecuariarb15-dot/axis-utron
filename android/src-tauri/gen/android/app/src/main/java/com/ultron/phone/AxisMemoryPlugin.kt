package com.ultron.phone

import android.app.Activity
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.concurrent.Executors

@InvokeArg
class CreateConversationArgs {
    var title: String = "Nueva conversación"
    var model: String = "auto"
}

@InvokeArg
class RenameConversationArgs {
    var id: String = ""
    var title: String = ""
    var model: String? = null
}

@InvokeArg
class ConversationIdArgs {
    var id: String = ""
}

@InvokeArg
class AppendMessageArgs {
    var conversationId: String = ""
    var role: String = "user"
    var content: String = ""
    var model: String = ""
    var toolsJson: String = "[]"
    var hasImage: Boolean = false
}

@InvokeArg
class SaveMemoryArgs {
    var category: String = "General"
    var fact: String = ""
}

@InvokeArg
class UpdateMemoryArgs {
    var id: Long = 0L
    var fact: String = ""
    var category: String? = null
}

@InvokeArg
class DeleteMemoryArgs {
    var id: Long = 0L
}

@InvokeArg
class SaveMemoryMdArgs {
    var markdown: String = ""
}

@InvokeArg
class SearchMemoryArgs {
    var query: String = ""
    var limit: Int = 25
}

@InvokeArg
class ConfigureDriveArgs {
    var clientId: String? = null
    var accessToken: String? = null
    var refreshToken: String? = null
    var autoSync: Boolean? = null
}

/**
 * Tauri Android Plugin ("axismemory") bridging the 3-tier SQLite FTS4 + Markdown Memory Engine
 * and Google Drive / local backup directly into the AXIS Pro Chat UI.
 */
@TauriPlugin
class AxisMemoryPlugin(private val activity: Activity) : Plugin(activity) {
    private val io = Executors.newSingleThreadExecutor()
    private val store: AxisMemoryStore by lazy { AxisMemoryStore.get(activity) }
    private val drive: GoogleDriveRepository by lazy { GoogleDriveRepository(activity) }

    private fun convToJs(c: AxisMemoryStore.Conversation) = JSObject().apply {
        put("id", c.id)
        put("title", c.title)
        put("model", c.model)
        put("summary", c.summary)
        put("mdPath", c.mdPath)
        put("createdAt", c.createdAt)
        put("updatedAt", c.updatedAt)
        put("messageCount", c.messageCount)
        put("lastSnippet", c.lastSnippet)
    }

    private fun msgToJs(m: AxisMemoryStore.Message) = JSObject().apply {
        put("id", m.id)
        put("conversationId", m.conversationId)
        put("role", m.role)
        put("content", m.content)
        put("model", m.model)
        put("toolsJson", m.toolsJson)
        put("hasImage", m.hasImage)
        put("createdAt", m.createdAt)
    }

    private fun memToJs(m: AxisMemoryRules.MemoryItem) = JSObject().apply {
        put("id", m.id)
        put("category", m.category)
        put("fact", m.fact)
        put("updatedAt", m.updatedAt)
    }

    @Command
    fun listConversations(invoke: Invoke) {
        io.execute {
            runCatching {
                val arr = JSArray()
                for (c in store.listConversations()) arr.put(convToJs(c))
                invoke.resolve(JSObject().put("conversations", arr))
            }.onFailure { invoke.reject(it.message ?: "listConversations error") }
        }
    }

    @Command
    fun createConversation(invoke: Invoke) {
        val args = invoke.parseArgs(CreateConversationArgs::class.java)
        io.execute {
            runCatching {
                val c = store.createConversation(args.title, args.model)
                invoke.resolve(JSObject().put("conversation", convToJs(c)))
            }.onFailure { invoke.reject(it.message ?: "createConversation error") }
        }
    }

    @Command
    fun renameConversation(invoke: Invoke) {
        val args = invoke.parseArgs(RenameConversationArgs::class.java)
        io.execute {
            runCatching {
                store.renameConversation(args.id, args.title, args.model)
                val updated = store.getConversation(args.id)
                invoke.resolve(JSObject().put("conversation", updated?.let(::convToJs)))
            }.onFailure { invoke.reject(it.message ?: "renameConversation error") }
        }
    }

    @Command
    fun deleteConversation(invoke: Invoke) {
        val args = invoke.parseArgs(ConversationIdArgs::class.java)
        io.execute {
            runCatching {
                store.deleteConversation(args.id)
                invoke.resolve(JSObject().put("ok", true))
            }.onFailure { invoke.reject(it.message ?: "deleteConversation error") }
        }
    }

    @Command
    fun clearConversation(invoke: Invoke) {
        val args = invoke.parseArgs(ConversationIdArgs::class.java)
        io.execute {
            runCatching {
                store.clearConversation(args.id)
                invoke.resolve(JSObject().put("ok", true))
            }.onFailure { invoke.reject(it.message ?: "clearConversation error") }
        }
    }

    @Command
    fun getMessages(invoke: Invoke) {
        val args = invoke.parseArgs(ConversationIdArgs::class.java)
        io.execute {
            runCatching {
                val arr = JSArray()
                for (m in store.getMessages(args.id)) arr.put(msgToJs(m))
                invoke.resolve(JSObject().put("messages", arr))
            }.onFailure { invoke.reject(it.message ?: "getMessages error") }
        }
    }

    @Command
    fun appendMessage(invoke: Invoke) {
        val args = invoke.parseArgs(AppendMessageArgs::class.java)
        io.execute {
            runCatching {
                val msg = store.appendMessage(
                    conversationId = args.conversationId,
                    role = args.role,
                    content = args.content,
                    model = args.model,
                    toolsJson = args.toolsJson,
                    hasImage = args.hasImage,
                )
                drive.scheduleDebouncedSync(60L)
                val conv = store.getConversation(msg.conversationId)
                invoke.resolve(
                    JSObject()
                        .put("message", msgToJs(msg))
                        .put("conversation", conv?.let(::convToJs)),
                )
            }.onFailure { invoke.reject(it.message ?: "appendMessage error") }
        }
    }

    @Command
    fun saveMemory(invoke: Invoke) {
        val args = invoke.parseArgs(SaveMemoryArgs::class.java)
        io.execute {
            runCatching {
                val item = store.saveMemory(args.category, args.fact)
                drive.scheduleDebouncedSync(60L)
                invoke.resolve(JSObject().put("memory", memToJs(item)))
            }.onFailure { invoke.reject(it.message ?: "saveMemory error") }
        }
    }

    @Command
    fun updateMemory(invoke: Invoke) {
        val args = invoke.parseArgs(UpdateMemoryArgs::class.java)
        io.execute {
            runCatching {
                val item = store.updateMemory(args.id, args.fact, args.category)
                drive.scheduleDebouncedSync(60L)
                invoke.resolve(JSObject().put("memory", memToJs(item)))
            }.onFailure { invoke.reject(it.message ?: "updateMemory error") }
        }
    }

    @Command
    fun deleteMemory(invoke: Invoke) {
        val args = invoke.parseArgs(DeleteMemoryArgs::class.java)
        io.execute {
            runCatching {
                store.deleteMemory(args.id)
                drive.scheduleDebouncedSync(60L)
                invoke.resolve(JSObject().put("ok", true))
            }.onFailure { invoke.reject(it.message ?: "deleteMemory error") }
        }
    }

    @Command
    fun listMemories(invoke: Invoke) {
        io.execute {
            runCatching {
                val arr = JSArray()
                for (m in store.listMemories()) arr.put(memToJs(m))
                invoke.resolve(JSObject().put("memories", arr))
            }.onFailure { invoke.reject(it.message ?: "listMemories error") }
        }
    }

    @Command
    fun getMemoryMd(invoke: Invoke) {
        io.execute {
            runCatching {
                val (convs, msgs, mems) = store.stats()
                invoke.resolve(
                    JSObject()
                        .put("markdown", store.getMemoryMarkdown())
                        .put("path", store.memoryFile.absolutePath)
                        .put("conversations", convs)
                        .put("messages", msgs)
                        .put("memories", mems),
                )
            }.onFailure { invoke.reject(it.message ?: "getMemoryMd error") }
        }
    }

    @Command
    fun saveMemoryMd(invoke: Invoke) {
        val args = invoke.parseArgs(SaveMemoryMdArgs::class.java)
        io.execute {
            runCatching {
                val count = store.saveMemoryMarkdown(args.markdown)
                drive.scheduleDebouncedSync(60L)
                invoke.resolve(JSObject().put("count", count).put("markdown", store.getMemoryMarkdown()))
            }.onFailure { invoke.reject(it.message ?: "saveMemoryMd error") }
        }
    }

    @Command
    fun searchAll(invoke: Invoke) {
        val args = invoke.parseArgs(SearchMemoryArgs::class.java)
        io.execute {
            runCatching {
                val arr = JSArray()
                for (h in store.searchAll(args.query, args.limit)) {
                    arr.put(
                        JSObject()
                            .put("kind", h.kind)
                            .put("id", h.id)
                            .put("conversationId", h.conversationId)
                            .put("title", h.title)
                            .put("snippet", h.snippet)
                            .put("updatedAt", h.updatedAt),
                    )
                }
                invoke.resolve(JSObject().put("hits", arr))
            }.onFailure { invoke.reject(it.message ?: "searchAll error") }
        }
    }

    @Command
    fun exportLocalBackup(invoke: Invoke) {
        io.execute {
            runCatching {
                val (count, path) = store.exportLocalBackup()
                invoke.resolve(JSObject().put("exported", count).put("path", path))
            }.onFailure { invoke.reject(it.message ?: "exportLocalBackup error") }
        }
    }

    @Command
    fun configureDrive(invoke: Invoke) {
        val args = invoke.parseArgs(ConfigureDriveArgs::class.java)
        io.execute {
            runCatching {
                val cfg = drive.saveConfig(args.clientId, args.accessToken, args.refreshToken, args.autoSync)
                invoke.resolve(driveStatusObj(cfg))
            }.onFailure { invoke.reject(it.message ?: "configureDrive error") }
        }
    }

    @Command
    fun driveStatus(invoke: Invoke) {
        io.execute {
            runCatching {
                invoke.resolve(driveStatusObj(drive.loadConfig()))
            }.onFailure { invoke.reject(it.message ?: "driveStatus error") }
        }
    }

    @Command
    fun syncDriveNow(invoke: Invoke) {
        io.execute {
            runCatching {
                val (count, message) = drive.syncAll(store)
                invoke.resolve(driveStatusObj(drive.loadConfig()).put("uploaded", count).put("message", message))
            }.onFailure { invoke.reject(it.message ?: "syncDriveNow error") }
        }
    }

    @Command
    fun restoreDriveNow(invoke: Invoke) {
        io.execute {
            runCatching {
                val (count, message) = drive.restoreMemoryFromDrive(store)
                invoke.resolve(driveStatusObj(drive.loadConfig()).put("restored", count).put("message", message))
            }.onFailure { invoke.reject(it.message ?: "restoreDriveNow error") }
        }
    }

    private fun driveStatusObj(cfg: GoogleDriveRepository.DriveConfig): JSObject {
        val (convs, msgs, mems) = store.stats()
        return JSObject()
            .put("connected", cfg.accessToken.isNotBlank() || (cfg.clientId.isNotBlank() && cfg.refreshToken.isNotBlank()))
            .put("hasClientId", cfg.clientId.isNotBlank())
            .put("hasRefreshToken", cfg.refreshToken.isNotBlank())
            .put("autoSync", cfg.autoSync)
            .put("lastSyncAt", cfg.lastSyncAt)
            .put("lastUploaded", cfg.lastUploaded)
            .put("lastError", cfg.lastError)
            .put("conversations", convs)
            .put("messages", msgs)
            .put("memories", mems)
            .put("memoryPath", store.memoryFile.absolutePath)
    }
}
