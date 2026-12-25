package com.ultron.phone

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.File
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

/**
 * Offline-first Google Drive REST API v3 sync repository & WorkManager worker for AXIS.
 *
 * Syncs `/Axis_AI_Memory/` with minimal `drive.file` scope:
 *   /Axis_AI_Memory/
 *   ├── core/MEMORY.md
 *   ├── core/SKILLS_INDEX.md
 *   ├── historiales/YYYY-MM/YYYY-MM-DD_HH-mm_tema.md
 *   └── backup/axis_memory.db
 */
class GoogleDriveRepository(private val context: Context) {
    private val prefs = context.getSharedPreferences("axis_drive_sync", Context.MODE_PRIVATE)
    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    data class DriveConfig(
        val clientId: String,
        val accessToken: String,
        val refreshToken: String,
        val autoSync: Boolean,
        val lastSyncAt: Long,
        val lastUploaded: Int,
        val lastError: String,
    )

    fun loadConfig(): DriveConfig = DriveConfig(
        clientId = prefs.getString("client_id", "") ?: "",
        accessToken = prefs.getString("access_token", "") ?: "",
        refreshToken = prefs.getString("refresh_token", "") ?: "",
        autoSync = prefs.getBoolean("auto_sync", true),
        lastSyncAt = prefs.getLong("last_sync_at", 0L),
        lastUploaded = prefs.getInt("last_uploaded", 0),
        lastError = prefs.getString("last_error", "") ?: "",
    )

    fun saveConfig(
        clientId: String? = null,
        accessToken: String? = null,
        refreshToken: String? = null,
        autoSync: Boolean? = null,
    ): DriveConfig {
        prefs.edit().apply {
            if (clientId != null) putString("client_id", clientId.trim())
            if (accessToken != null) putString("access_token", accessToken.trim())
            if (refreshToken != null) putString("refresh_token", refreshToken.trim())
            if (autoSync != null) putBoolean("auto_sync", autoSync)
            putString("last_error", "")
        }.apply()
        return loadConfig()
    }

    fun isConfigured(): Boolean {
        val c = loadConfig()
        return c.accessToken.isNotBlank() || (c.clientId.isNotBlank() && c.refreshToken.isNotBlank())
    }

    /** Schedules a debounced 60-second WorkManager upload whenever network is available. */
    fun scheduleDebouncedSync(delaySeconds: Long = 60L) {
        val cfg = loadConfig()
        if (!cfg.autoSync || !isConfigured()) return
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        val req = OneTimeWorkRequestBuilder<DriveSyncWorker>()
            .setInitialDelay(delaySeconds, TimeUnit.SECONDS)
            .setConstraints(constraints)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            "axis_drive_auto_sync",
            ExistingWorkPolicy.REPLACE,
            req,
        )
    }

    private fun validToken(): String {
        val cfg = loadConfig()
        if (cfg.accessToken.isNotBlank()) return cfg.accessToken
        if (cfg.clientId.isNotBlank() && cfg.refreshToken.isNotBlank()) {
            return refreshAccessToken(cfg.clientId, cfg.refreshToken)
        }
        throw IllegalStateException("Google Drive no está conectado. Configura tu token OAuth2 o Client ID en Ajustes -> Memoria y Google Drive.")
    }

    private fun refreshAccessToken(clientId: String, refreshToken: String): String {
        val body = "client_id=${enc(clientId)}&refresh_token=${enc(refreshToken)}&grant_type=refresh_token"
            .toRequestBody("application/x-www-form-urlencoded".toMediaType())
        val req = Request.Builder().url("https://oauth2.googleapis.com/token").post(body).build()
        http.newCall(req).execute().use { resp ->
            val txt = resp.body?.string() ?: ""
            if (!resp.isSuccessful) throw IllegalStateException("Error renovando token OAuth2 (${resp.code})")
            val token = JSONObject(txt).optString("access_token", "")
            if (token.isBlank()) throw IllegalStateException("Google OAuth2 no devolvió access_token")
            prefs.edit().putString("access_token", token).apply()
            return token
        }
    }

    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    private fun findOrCreateFolder(token: String, name: String, parentId: String?): String {
        val q = buildString {
            append("mimeType='application/vnd.google-apps.folder' and name='${name.replace("'", "\\'")}' and trashed=false")
            if (parentId != null) append(" and '$parentId' in parents")
        }
        val queryReq = Request.Builder()
            .url("https://www.googleapis.com/drive/v3/files?q=${enc(q)}&fields=files(id,name)&pageSize=1")
            .header("Authorization", "Bearer $token")
            .get()
            .build()
        http.newCall(queryReq).execute().use { resp ->
            val txt = resp.body?.string() ?: "{}"
            if (resp.code == 401) throw UnauthorizedDriveException()
            if (resp.isSuccessful) {
                val arr = JSONObject(txt).optJSONArray("files")
                if (arr != null && arr.length() > 0) return arr.getJSONObject(0).getString("id")
            }
        }
        val meta = JSONObject().apply {
            put("name", name)
            put("mimeType", "application/vnd.google-apps.folder")
            if (parentId != null) put("parents", org.json.JSONArray().put(parentId))
        }
        val createReq = Request.Builder()
            .url("https://www.googleapis.com/drive/v3/files?fields=id")
            .header("Authorization", "Bearer $token")
            .post(meta.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
            .build()
        http.newCall(createReq).execute().use { resp ->
            val txt = resp.body?.string() ?: ""
            if (!resp.isSuccessful) throw IllegalStateException("Drive createFolder $name failed (${resp.code})")
            return JSONObject(txt).getString("id")
        }
    }

    private fun findFileId(token: String, name: String, parentId: String): String? {
        val q = "name='${name.replace("'", "\\'")}' and '$parentId' in parents and trashed=false"
        val req = Request.Builder()
            .url("https://www.googleapis.com/drive/v3/files?q=${enc(q)}&fields=files(id)&pageSize=1")
            .header("Authorization", "Bearer $token")
            .get()
            .build()
        http.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) return null
            val arr = JSONObject(resp.body?.string() ?: "{}").optJSONArray("files")
            return if (arr != null && arr.length() > 0) arr.getJSONObject(0).getString("id") else null
        }
    }

    private fun upsertFile(token: String, file: File, parentId: String, mimeType: String) {
        val existingId = findFileId(token, file.name, parentId)
        val bytes = file.readBytes()
        if (existingId != null) {
            val req = Request.Builder()
                .url("https://www.googleapis.com/upload/drive/v3/files/$existingId?uploadType=media")
                .header("Authorization", "Bearer $token")
                .patch(bytes.toRequestBody(mimeType.toMediaType()))
                .build()
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) throw IllegalStateException("Drive update ${file.name} failed (${resp.code})")
            }
        } else {
            val boundary = "axis_boundary_${System.currentTimeMillis()}"
            val metaJson = JSONObject().apply {
                put("name", file.name)
                put("parents", org.json.JSONArray().put(parentId))
            }.toString()
            val headerPart = "--$boundary\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n$metaJson\r\n--$boundary\r\nContent-Type: $mimeType\r\n\r\n"
            val tailPart = "\r\n--$boundary--"
            val payload = headerPart.toByteArray(Charsets.UTF_8) + bytes + tailPart.toByteArray(Charsets.UTF_8)
            val req = Request.Builder()
                .url("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id")
                .header("Authorization", "Bearer $token")
                .post(payload.toRequestBody("multipart/related; boundary=$boundary".toMediaType()))
                .build()
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) throw IllegalStateException("Drive upload ${file.name} failed (${resp.code})")
            }
        }
    }

    /** Uploads MEMORY.md, SKILLS_INDEX.md, all session .md histories, and SQLite backup to /Axis_AI_Memory/ in Google Drive. */
    fun syncAll(store: AxisMemoryStore): Pair<Int, String> {
        return try {
            store.syncMemoryMarkdown()
            val dbBackup = store.snapshotDatabaseForBackup()
            var token = validToken()
            val uploaded = try {
                performUpload(token, store, dbBackup)
            } catch (_: UnauthorizedDriveException) {
                val cfg = loadConfig()
                if (cfg.clientId.isNotBlank() && cfg.refreshToken.isNotBlank()) {
                    token = refreshAccessToken(cfg.clientId, cfg.refreshToken)
                    performUpload(token, store, dbBackup)
                } else {
                    throw IllegalStateException("Token de Google Drive expirado. Vuelve a renovarlo en Ajustes.")
                }
            }
            prefs.edit()
                .putLong("last_sync_at", System.currentTimeMillis())
                .putInt("last_uploaded", uploaded)
                .putString("last_error", "")
                .apply()
            uploaded to "Sincronizado con /Axis_AI_Memory/ en Google Drive ($uploaded archivos)."
        } catch (e: Exception) {
            val msg = PilotRules.scrubSecrets(e.message ?: "Error sincronizando con Google Drive")
            prefs.edit().putString("last_error", msg).apply()
            throw IllegalStateException(msg)
        }
    }

    private fun performUpload(token: String, store: AxisMemoryStore, dbBackup: File): Int {
        var count = 0
        val rootId = findOrCreateFolder(token, "Axis_AI_Memory", null)
        val coreId = findOrCreateFolder(token, "core", rootId)
        val histId = findOrCreateFolder(token, "historiales", rootId)
        val backupId = findOrCreateFolder(token, "backup", rootId)

        if (store.memoryFile.exists()) {
            upsertFile(token, store.memoryFile, coreId, "text/markdown")
            count++
        }
        if (store.skillsFile.exists()) {
            upsertFile(token, store.skillsFile, coreId, "text/markdown")
            count++
        }
        if (dbBackup.exists()) {
            upsertFile(token, dbBackup, backupId, "application/x-sqlite3")
            count++
        }
        val monthFolders = mutableMapOf<String, String>()
        store.historyDir.walkTopDown().filter { it.isFile && it.extension == "md" }.forEach { f ->
            val month = f.parentFile?.name ?: "general"
            val mId = monthFolders.getOrPut(month) { findOrCreateFolder(token, month, histId) }
            upsertFile(token, f, mId, "text/markdown")
            count++
        }
        return count
    }

    /** Restores MEMORY.md from Google Drive /Axis_AI_Memory/core/MEMORY.md into local SQLite + FTS4. */
    fun restoreMemoryFromDrive(store: AxisMemoryStore): Pair<Int, String> {
        val token = validToken()
        val rootId = findOrCreateFolder(token, "Axis_AI_Memory", null)
        val coreId = findOrCreateFolder(token, "core", rootId)
        val memId = findFileId(token, "MEMORY.md", coreId)
            ?: return 0 to "No se encontró core/MEMORY.md en Google Drive todavía."
        val req = Request.Builder()
            .url("https://www.googleapis.com/drive/v3/files/$memId?alt=media")
            .header("Authorization", "Bearer $token")
            .get()
            .build()
        http.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw IllegalStateException("No se pudo descargar MEMORY.md (${resp.code})")
            val md = resp.body?.string() ?: ""
            val count = store.saveMemoryMarkdown(md)
            return count to "Restaurados $count recuerdos desde Google Drive (/Axis_AI_Memory/core/MEMORY.md)."
        }
    }

    private class UnauthorizedDriveException : Exception()
}

class DriveSyncWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        val repo = GoogleDriveRepository(applicationContext)
        if (!repo.isConfigured()) return Result.success()
        return runCatching {
            repo.syncAll(AxisMemoryStore.get(applicationContext))
            Result.success()
        }.getOrElse {
            Result.retry()
        }
    }
}
