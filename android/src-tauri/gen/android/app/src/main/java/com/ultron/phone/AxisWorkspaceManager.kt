package com.ultron.phone

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import java.io.File

/**
 * Phase 3: Safe Android Workspace & SKILL.md Manager for AXIS (Open-Axis by Eduardo Pecchio).
 *
 * Synthesizes:
 * - Mika's `WorkspaceFileGate` / `WorkspacePathCheck` (strict traversal guard + size quota)
 * - OpenDroid's `StorageWorkspaceProvider` (zero MANAGE_EXTERNAL_STORAGE required)
 * - Nyral's `WorkTools` MediaStore shared export (`Documents/Axis_AI_Memory/workspace/`)
 * - Sanna's declarative YAML frontmatter `SKILL.md` dynamic skills under `Axis_AI_Memory/skills/`
 */
object AxisWorkspaceManager {
    private const val MAX_WORKSPACE_BYTES = 50L * 1024L * 1024L // 50 MB quota
    private const val MAX_SINGLE_FILE_BYTES = 2L * 1024L * 1024L // 2 MB text/doc limit

    data class SkillSummary(
        val id: String,
        val name: String,
        val category: String,
        val description: String,
        val path: String,
    )

    fun workspaceRoot(context: Context): File =
        File(AxisMemoryStore.get(context).rootDir, "workspace").apply { mkdirs() }

    fun skillsRoot(context: Context): File =
        File(AxisMemoryStore.get(context).rootDir, "skills").apply { mkdirs() }

    private fun resolveSafeFile(context: Context, relativePath: String): File {
        require(AgentToolsSchema.isPathSafe(relativePath)) {
            "Ruta rechazada por seguridad (prohibido '..' o rutas absolutas): $relativePath"
        }
        val clean = relativePath.trim().replace('\\', '/')
        val base = when {
            clean.startsWith("skills/") -> AxisMemoryStore.get(context).rootDir
            clean == "core/MEMORY.md" || clean == "core/SKILLS_INDEX.md" -> AxisMemoryStore.get(context).rootDir
            else -> workspaceRoot(context)
        }
        val target = File(base, clean).canonicalFile
        val canonicalBase = base.canonicalFile
        require(target.path.startsWith(canonicalBase.path + File.separator) || target.path == canonicalBase.path) {
            "Intento de escape fuera del workspace bloqueado."
        }
        return target
    }

    fun workspaceSizeBytes(context: Context): Long =
        workspaceRoot(context).walkTopDown().filter { it.isFile }.sumOf { it.length() }

    fun writeFile(
        context: Context,
        relativePath: String,
        content: String,
        append: Boolean = false,
        syncToDrive: Boolean = true,
    ): String {
        val target = resolveSafeFile(context, relativePath)
        val bytes = content.toByteArray(Charsets.UTF_8)
        require(bytes.size <= MAX_SINGLE_FILE_BYTES) { "El archivo supera el límite de 2 MB." }
        if (!append && workspaceSizeBytes(context) + bytes.size > MAX_WORKSPACE_BYTES) {
            throw IllegalStateException("Cuota de workspace (50 MB) alcanzada. Elimina archivos antiguos primero.")
        }
        target.parentFile?.mkdirs()
        if (append && target.exists()) target.appendText(content, Charsets.UTF_8)
        else target.writeText(content, Charsets.UTF_8)

        if (relativePath.trim().startsWith("skills/") && relativePath.endsWith("SKILL.md")) {
            rebuildSkillsIndex(context)
        }
        if (syncToDrive) {
            GoogleDriveRepository(context).scheduleDebouncedSync(60L)
        }
        return "Guardado en Axis_AI_Memory/${target.relativeTo(AxisMemoryStore.get(context).rootDir).path} (${target.length()} bytes)."
    }

    fun readFile(context: Context, relativePath: String, maxChars: Int = 8_000): String {
        val target = resolveSafeFile(context, relativePath)
        if (!target.exists() || !target.isFile) return "Archivo no encontrado: $relativePath"
        val safeMax = maxChars.coerceIn(500, 20_000)
        val raw = target.readText(Charsets.UTF_8)
        return if (raw.length > safeMax) raw.substring(0, safeMax) + "\n...[truncado a $safeMax/${raw.length} chars]" else raw
    }

    fun listFiles(context: Context, subDir: String = ""): List<Triple<String, Long, Long>> {
        val root = workspaceRoot(context)
        val dir = if (subDir.isBlank()) root else resolveSafeFile(context, subDir)
        if (!dir.exists()) return emptyList()
        return dir.walkTopDown()
            .filter { it.isFile }
            .sortedByDescending { it.lastModified() }
            .take(100)
            .map { f -> Triple(f.relativeTo(root).path, f.length(), f.lastModified()) }
            .toList()
    }

    fun deleteFile(context: Context, relativePath: String): String {
        val target = resolveSafeFile(context, relativePath)
        if (!target.exists()) return "El archivo no existía: $relativePath"
        val ok = target.delete()
        if (ok && relativePath.trim().startsWith("skills/")) rebuildSkillsIndex(context)
        return if (ok) "Eliminado: $relativePath" else "No se pudo eliminar: $relativePath"
    }

    /** Exports a workspace file to Android's public Documents/Axis_AI_Memory/workspace/ via MediaStore (Android 10+). */
    fun exportToSharedDocuments(context: Context, relativePath: String): String {
        val src = resolveSafeFile(context, relativePath)
        if (!src.exists() || !src.isFile) throw IllegalArgumentException("Archivo no encontrado: $relativePath")
        val mime = when (src.extension.lowercase()) {
            "md" -> "text/markdown"
            "json" -> "application/json"
            "csv" -> "text/csv"
            "html" -> "text/html"
            else -> "text/plain"
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val relDir = "${Environment.DIRECTORY_DOCUMENTS}/Axis_AI_Memory/workspace/"
            val resolver = context.contentResolver
            resolver.delete(
                MediaStore.Files.getContentUri("external"),
                "${MediaStore.MediaColumns.RELATIVE_PATH}=? AND ${MediaStore.MediaColumns.DISPLAY_NAME}=?",
                arrayOf(relDir, src.name),
            )
            val cv = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, src.name)
                put(MediaStore.MediaColumns.MIME_TYPE, mime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, relDir)
            }
            val uri = resolver.insert(MediaStore.Files.getContentUri("external"), cv)
                ?: throw IllegalStateException("MediaStore no devolvió URI")
            resolver.openOutputStream(uri)?.use { out -> src.inputStream().use { it.copyTo(out) } }
            return "Exportado a Documents/Axis_AI_Memory/workspace/${src.name}"
        } else {
            val dst = File(File(context.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS), "Axis_AI_Memory/workspace"), src.name)
            dst.parentFile?.mkdirs()
            src.copyTo(dst, overwrite = true)
            return "Exportado a ${dst.absolutePath}"
        }
    }

    // --------------------------------------------------------- Sanna-style SKILL.md Registry
    fun listSkills(context: Context): List<SkillSummary> {
        val root = skillsRoot(context)
        return root.walkTopDown()
            .filter { it.isFile && it.name.equals("SKILL.md", ignoreCase = true) }
            .map { file ->
                val raw = runCatching { file.readText(Charsets.UTF_8) }.getOrDefault("")
                val fm = parseFrontmatter(raw)
                val id = file.parentFile?.name ?: "skill"
                SkillSummary(
                    id = id,
                    name = fm["name"] ?: id,
                    category = fm["category"] ?: "general",
                    description = fm["description"] ?: raw.lines().firstOrNull { it.isNotBlank() && !it.startsWith("---") }?.take(120) ?: "",
                    path = file.relativeTo(AxisMemoryStore.get(context).rootDir).path,
                )
            }
            .sortedBy { it.name.lowercase() }
            .toList()
    }

    fun rebuildSkillsIndex(context: Context): String {
        val skills = listSkills(context)
        val sb = StringBuilder(AxisMemoryRules.DEFAULT_SKILLS_INDEX_MD)
        if (skills.isNotEmpty()) {
            sb.appendLine()
            sb.appendLine("## Habilidades Dinámicas Instaladas (`skills/*/SKILL.md`)")
            for (s in skills) {
                sb.appendLine("- **${s.name}** (`${s.category}`): ${s.description} — `${s.path}`")
            }
        }
        val out = sb.toString()
        AxisMemoryStore.get(context).skillsFile.writeText(out, Charsets.UTF_8)
        return out
    }

    fun parseFrontmatter(markdown: String): Map<String, String> {
        val m = Regex("""^---\s*\n([\s\S]*?)\n---""").find(markdown.trimStart()) ?: return emptyMap()
        val map = mutableMapOf<String, String>()
        for (line in m.groupValues[1].lines()) {
            val idx = line.indexOf(':')
            if (idx > 0) {
                val k = line.substring(0, idx).trim().lowercase()
                val v = line.substring(idx + 1).trim().trim('"', '\'')
                if (k.isNotBlank() && v.isNotBlank()) map[k] = v
            }
        }
        return map
    }
}
