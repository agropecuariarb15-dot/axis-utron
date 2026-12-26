package com.ultron.phone

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.Uri
import android.provider.AlarmClock
import android.provider.Settings
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.Executors

@InvokeArg
class ExecuteToolArgs {
    var toolName: String = ""
    var argsJson: String = "{}"
    var taskSessionId: String = ""
    var explicitApproval: String = "" // "" | "once" | "task"
}

@InvokeArg
class TaskIdArgs {
    var id: String = ""
    var enabled: Boolean = true
}

@InvokeArg
class WorkspaceFileArgs {
    var relativePath: String = ""
    var maxChars: Int = 8000
}

@InvokeArg
class SecurityModeArgs {
    var mode: String = "auto"
}

/**
 * Phase 5: Unified Autonomous Agent Tools Tauri Plugin ("axistools") for AXIS (Open-Axis).
 *
 * Bridges:
 * - `create_scheduled_task` -> [AxisTaskDb] + [AxisTaskScheduler]
 * - `create_or_edit_file` -> [AxisWorkspaceManager] (workspace + skills/&lt;id&gt;/SKILL.md + MediaStore export)
 * - `web_search_and_scrape` -> [AxisWebResearcher] (multi-engine search + SSRF-safe scraper)
 * - `device_action` -> native Android/HyperOS intents & controls under [AxisSecurityGate] HITL
 *
 * Every state-changing or research execution automatically records a clean audit entry in
 * [AxisMemoryStore] (`MEMORY.md` + FTS4) and schedules [GoogleDriveRepository] background sync.
 */
@TauriPlugin
class AxisToolsPlugin(private val activity: Activity) : Plugin(activity) {
    private val io = Executors.newCachedThreadPool()
    private val taskDb: AxisTaskDb by lazy { AxisTaskDb.get(activity) }
    private val memory: AxisMemoryStore by lazy { AxisMemoryStore.get(activity) }
    private val drive: GoogleDriveRepository by lazy { GoogleDriveRepository(activity) }

    @Command
    fun getToolsSchema(invoke: Invoke) {
        invoke.resolve(
            JSObject()
                .put("schemaJson", AgentToolsSchema.openAiToolsJsonString())
                .put("securityMode", AxisSecurityGate.getMode(activity).name.lowercase()),
        )
    }

    @Command
    fun getSecurityMode(invoke: Invoke) {
        invoke.resolve(JSObject().put("mode", AxisSecurityGate.getMode(activity).name.lowercase()))
    }

    @Command
    fun setSecurityMode(invoke: Invoke) {
        val args = invoke.parseArgs(SecurityModeArgs::class.java)
        val updated = AxisSecurityGate.setMode(activity, args.mode)
        invoke.resolve(JSObject().put("mode", updated.name.lowercase()))
    }

    @Command
    fun executeTool(invoke: Invoke) {
        val req = invoke.parseArgs(ExecuteToolArgs::class.java)
        io.execute {
            runCatching {
                val json = runCatching { JSONObject(req.argsJson.ifBlank { "{}" }) }.getOrElse { JSONObject() }
                val argsMap = jsonToMap(json)
                val mode = AxisSecurityGate.getMode(activity)
                val gate = AxisSecurityGate.engine.evaluate(
                    toolName = req.toolName,
                    args = argsMap,
                    mode = mode,
                    taskSessionId = req.taskSessionId,
                )

                val approvedNow = req.explicitApproval.equals("once", ignoreCase = true) ||
                    req.explicitApproval.equals("task", ignoreCase = true)

                if (gate.decision == SecurityGateEngine.Decision.NEEDS_CONFIRMATION && !approvedNow) {
                    invoke.resolve(
                        JSObject()
                            .put("status", "needs_confirmation")
                            .put("toolName", req.toolName)
                            .put("argsJson", json.toString())
                            .put("fingerprint", gate.risk.fingerprint)
                            .put("riskLevel", gate.risk.level.name)
                            .put("confirmationScope", gate.risk.confirmation.name)
                            .put("reason", gate.risk.reason)
                            .put("isFinancial", gate.risk.isPaymentOrFinancial)
                            .put("canAllowForTask", gate.canAllowForTask),
                    )
                    return@execute
                }

                if (approvedNow) {
                    val isAlways = gate.risk.isPaymentOrFinancial ||
                        gate.risk.confirmation == AgentToolsSchema.ConfirmationScope.ALWAYS_ASK
                    AxisSecurityGate.engine.grantApproval(
                        fingerprint = gate.risk.fingerprint,
                        toolName = req.toolName,
                        scope = req.explicitApproval,
                        taskSessionId = req.taskSessionId,
                        isFinancialOrAlwaysAsk = isAlways,
                    )
                }

                val (output, shouldRecordMemory) = dispatchTool(req.toolName, json)
                var memoryLogged = false
                if (shouldRecordMemory && json.optBoolean("record_in_memory", true)) {
                    runCatching {
                        val (cat, fact) = AgentToolsSchema.formatMemoryAuditEntry(req.toolName, argsMap, output)
                        memory.saveMemory(cat, fact)
                        drive.scheduleDebouncedSync(60L)
                        memoryLogged = true
                    }
                }
                invoke.resolve(
                    JSObject()
                        .put("status", "ok")
                        .put("toolName", req.toolName)
                        .put("result", output)
                        .put("riskLevel", gate.risk.level.name)
                        .put("memoryLogged", memoryLogged),
                )
            }.onFailure { e ->
                invoke.resolve(
                    JSObject()
                        .put("status", "error")
                        .put("toolName", req.toolName)
                        .put("result", e.message ?: "Error ejecutando herramienta ${req.toolName}"),
                )
            }
        }
    }

    private fun dispatchTool(toolName: String, args: JSONObject): Pair<String, Boolean> = when (toolName) {
        AgentToolsSchema.TOOL_CREATE_SCHEDULED_TASK -> handleScheduledTask(args)
        AgentToolsSchema.TOOL_CREATE_OR_EDIT_FILE -> handleWorkspaceFile(args)
        AgentToolsSchema.TOOL_WEB_SEARCH_AND_SCRAPE -> handleWebResearch(args)
        AgentToolsSchema.TOOL_DEVICE_ACTION -> handleDeviceAction(args)
        else -> "Herramienta no reconocida: $toolName" to false
    }

    private fun handleScheduledTask(args: JSONObject): Pair<String, Boolean> {
        return when (args.optString("operation", "list").lowercase(Locale.US)) {
            "list" -> {
                val list = taskDb.listTasks()
                if (list.isEmpty()) "No hay rutinas programadas todavía." to false
                else buildString {
                    appendLine("Rutinas AXIS (${list.size}):")
                    for (t in list) {
                        val st = if (t.enabled) "Activa" else "Pausada"
                        appendLine("- [${t.id}] ${t.name} ($st · ${t.scheduleType} ${t.triggerSpec}) — ${t.instruction.take(80)}")
                    }
                }.trim() to false
            }
            "create", "update" -> {
                val name = args.optString("name", "Rutina AXIS")
                val instruction = args.optString("instruction", "")
                if (instruction.isBlank()) return "Falta la instrucción de la rutina." to false
                val scheduleType = args.optString("schedule_type", "once")
                val triggerSpec = args.optString("trigger_at_iso", "")
                val intervalMinutes = args.optInt("interval_minutes", 60)
                val allowTools = mutableListOf<String>()
                args.optJSONArray("allow_tools")?.let { arr ->
                    for (i in 0 until arr.length()) allowTools += arr.optString(i)
                }
                val task = taskDb.createTask(name, instruction, scheduleType, triggerSpec, intervalMinutes, allowTools)
                AxisTaskScheduler.schedule(activity, task)
                "Rutina '${task.name}' [${task.id}] programada (${task.scheduleType} ${task.triggerSpec}). Permisos: ${task.allowTools.joinToString(", ")}." to true
            }
            "pause" -> {
                val id = args.optString("task_id")
                val updated = taskDb.setEnabled(id, false) ?: return "Rutina no encontrada: $id" to false
                AxisTaskScheduler.cancel(activity, updated.id)
                "Rutina '${updated.name}' pausada." to true
            }
            "resume" -> {
                val id = args.optString("task_id")
                val updated = taskDb.setEnabled(id, true) ?: return "Rutina no encontrada: $id" to false
                AxisTaskScheduler.schedule(activity, updated)
                "Rutina '${updated.name}' reactivada." to true
            }
            "delete" -> {
                val id = args.optString("task_id")
                AxisTaskScheduler.cancel(activity, id)
                taskDb.deleteTask(id)
                "Rutina $id eliminada." to true
            }
            else -> "Operación de tarea desconocida." to false
        }
    }

    private fun handleWorkspaceFile(args: JSONObject): Pair<String, Boolean> {
        val op = args.optString("operation", "list").lowercase(Locale.US)
        val path = args.optString("relative_path", "")
        val content = args.optString("content", "")
        val syncDrive = args.optBoolean("sync_to_drive", true)
        return when (op) {
            "list" -> {
                val files = AxisWorkspaceManager.listFiles(activity, path)
                if (files.isEmpty()) "El workspace Axis_AI_Memory/workspace/ está vacío." to false
                else buildString {
                    appendLine("Archivos en Axis_AI_Memory/workspace/ (${files.size}):")
                    for ((p, sz, _) in files.take(30)) appendLine("- $p ($sz bytes)")
                }.trim() to false
            }
            "read" -> AxisWorkspaceManager.readFile(activity, path, args.optInt("max_chars", 8000)) to false
            "create", "overwrite" -> AxisWorkspaceManager.writeFile(activity, path, content, append = false, syncToDrive = syncDrive) to true
            "append" -> AxisWorkspaceManager.writeFile(activity, path, content, append = true, syncToDrive = syncDrive) to true
            "delete" -> AxisWorkspaceManager.deleteFile(activity, path) to true
            "export_shared" -> AxisWorkspaceManager.exportToSharedDocuments(activity, path) to true
            else -> "Operación de archivo desconocida: $op" to false
        }
    }

    private fun handleWebResearch(args: JSONObject): Pair<String, Boolean> {
        val mode = args.optString("mode", "search").lowercase(Locale.US)
        val query = args.optString("query", "")
        val url = args.optString("url", "")
        val maxResults = args.optInt("max_results", 5)
        val maxChars = args.optInt("max_chars", 3000)
        val offset = args.optInt("offset", 0)
        val saveAs = args.optString("save_report_as", "").trim()

        val result = when (mode) {
            "scrape" -> AxisWebResearcher.scrapeUrl(url, maxChars = maxChars, offset = offset)
            "search_and_read" -> {
                val searchRes = AxisWebResearcher.search(query, maxResults = maxResults)
                val firstUrl = Regex("""URL:\s*(https?://\S+)""").find(searchRes)?.groupValues?.get(1)
                if (firstUrl != null) {
                    val page = AxisWebResearcher.scrapeUrl(firstUrl, maxChars = maxChars.coerceAtMost(2500), offset = 0)
                    "$searchRes\n\n--- Extracto principal ---\n$page"
                } else searchRes
            }
            else -> AxisWebResearcher.search(query, maxResults = maxResults)
        }

        if (saveAs.isNotBlank() && AgentToolsSchema.isPathSafe(saveAs)) {
            AxisWorkspaceManager.writeFile(
                context = activity,
                relativePath = saveAs,
                content = "# Investigación AXIS: ${query.ifBlank { url }}\n\n$result\n",
                append = false,
                syncToDrive = true,
            )
            return "$result\n\n[Informe guardado en Axis_AI_Memory/workspace/$saveAs y en cola para Google Drive]" to true
        }
        return result to true
    }

    private fun handleDeviceAction(args: JSONObject): Pair<String, Boolean> {
        val cat = args.optString("category", "").lowercase(Locale.US)
        val action = args.optString("action", "").lowercase(Locale.US)
        val target = args.optString("target", "").trim()
        val value = args.optString("value", "").trim()

        return when (cat) {
            "open_app" -> {
                val pm = activity.packageManager
                val direct = pm.getLaunchIntentForPackage(target)
                val resolved = direct ?: pm.getInstalledApplications(PackageManager.GET_META_DATA)
                    .firstOrNull { pm.getApplicationLabel(it).toString().contains(target, ignoreCase = true) }
                    ?.let { pm.getLaunchIntentForPackage(it.packageName) }
                if (resolved != null) {
                    resolved.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    activity.startActivity(resolved)
                    "Aplicación '$target' abierta." to false
                } else "No encontré la aplicación '$target' instalada." to false
            }
            "system_setting" -> {
                when (action) {
                    "open_wifi" -> openSettings(Settings.ACTION_WIFI_SETTINGS, "Ajustes de Wi-Fi abiertos.")
                    "open_bluetooth" -> openSettings(Settings.ACTION_BLUETOOTH_SETTINGS, "Ajustes de Bluetooth abiertos.")
                    "open_battery" -> openSettings(Settings.ACTION_BATTERY_SAVER_SETTINGS, "Ajustes de batería abiertos.")
                    "open_accessibility" -> openSettings(Settings.ACTION_ACCESSIBILITY_SETTINGS, "Ajustes de Accesibilidad abiertos.")
                    "volume_up" -> adjustVolume(AudioManager.ADJUST_RAISE, "Volumen subido.")
                    "volume_down" -> adjustVolume(AudioManager.ADJUST_LOWER, "Volumen bajado.")
                    "mute" -> adjustVolume(AudioManager.ADJUST_MUTE, "Audio silenciado.")
                    else -> openSettings(Settings.ACTION_SETTINGS, "Ajustes de Android abiertos.")
                }
            }
            "alarm_timer" -> {
                val hhmm = Regex("""(\d{1,2}):(\d{2})""").find(value)
                if (hhmm != null) {
                    val intent = Intent(AlarmClock.ACTION_SET_ALARM)
                        .putExtra(AlarmClock.EXTRA_HOUR, hhmm.groupValues[1].toInt().coerceIn(0, 23))
                        .putExtra(AlarmClock.EXTRA_MINUTES, hhmm.groupValues[2].toInt().coerceIn(0, 59))
                        .putExtra(AlarmClock.EXTRA_MESSAGE, target.ifBlank { "AXIS" }.take(60))
                        .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    activity.startActivity(intent)
                    "Alarma creada para ${hhmm.value}." to true
                } else {
                    "Indica la hora en formato HH:mm para crear la alarma." to false
                }
            }
            "calendar" -> {
                val intent = Intent(Intent.ACTION_INSERT, android.provider.CalendarContract.Events.CONTENT_URI)
                    .putExtra(android.provider.CalendarContract.Events.TITLE, target.ifBlank { "Evento AXIS" })
                    .putExtra(android.provider.CalendarContract.Events.DESCRIPTION, value)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                activity.startActivity(intent)
                "Calendario abierto para crear el evento '${target.ifBlank { "Evento AXIS" }}'." to true
            }
            "communication" -> {
                when {
                    action.contains("call") && target.isNotBlank() -> {
                        val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:${Uri.encode(target)}"))
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        activity.startActivity(intent)
                        "Marcador abierto para $target." to true
                    }
                    action.contains("send") || action.contains("sms") -> {
                        val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:${Uri.encode(target)}"))
                            .putExtra("sms_body", value)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        activity.startActivity(intent)
                        "Borrador de mensaje abierto para $target." to true
                    }
                    else -> "Acción de comunicación '$action' preparada en pantalla." to false
                }
            }
            else -> "Acción de dispositivo '$cat/$action' delegada a AXIS Control." to false
        }
    }

    private fun openSettings(action: String, okMsg: String): Pair<String, Boolean> {
        activity.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return okMsg to false
    }

    private fun adjustVolume(dir: Int, okMsg: String): Pair<String, Boolean> {
        val audio = activity.getSystemService(android.content.Context.AUDIO_SERVICE) as AudioManager
        audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, dir, AudioManager.FLAG_SHOW_UI)
        return okMsg to false
    }

    // -------------------------------------------------------- UI Panel Inspection Commands
    @Command
    fun listTasks(invoke: Invoke) {
        io.execute {
            runCatching {
                val arr = JSArray()
                for (t in taskDb.listTasks()) {
                    arr.put(
                        JSObject()
                            .put("id", t.id)
                            .put("name", t.name)
                            .put("instruction", t.instruction)
                            .put("scheduleType", t.scheduleType)
                            .put("triggerSpec", t.triggerSpec)
                            .put("intervalMinutes", t.intervalMinutes)
                            .put("nextRunAt", t.nextRunAt)
                            .put("allowTools", JSArray(t.allowTools))
                            .put("enabled", t.enabled)
                            .put("lastRunAt", t.lastRunAt)
                            .put("lastResult", t.lastResult),
                    )
                }
                invoke.resolve(JSObject().put("tasks", arr))
            }.onFailure { invoke.reject(it.message ?: "listTasks error") }
        }
    }

    @Command
    fun toggleTask(invoke: Invoke) {
        val args = invoke.parseArgs(TaskIdArgs::class.java)
        io.execute {
            runCatching {
                val updated = taskDb.setEnabled(args.id, args.enabled)
                if (updated != null) {
                    if (updated.enabled) AxisTaskScheduler.schedule(activity, updated)
                    else AxisTaskScheduler.cancel(activity, updated.id)
                }
                invoke.resolve(JSObject().put("ok", updated != null))
            }.onFailure { invoke.reject(it.message ?: "toggleTask error") }
        }
    }

    @Command
    fun deleteTask(invoke: Invoke) {
        val args = invoke.parseArgs(TaskIdArgs::class.java)
        io.execute {
            runCatching {
                AxisTaskScheduler.cancel(activity, args.id)
                taskDb.deleteTask(args.id)
                invoke.resolve(JSObject().put("ok", true))
            }.onFailure { invoke.reject(it.message ?: "deleteTask error") }
        }
    }

    @Command
    fun runTaskNow(invoke: Invoke) {
        val args = invoke.parseArgs(TaskIdArgs::class.java)
        io.execute {
            runCatching {
                AxisTaskScheduler.enqueueImmediateRun(activity, args.id)
                invoke.resolve(JSObject().put("ok", true))
            }.onFailure { invoke.reject(it.message ?: "runTaskNow error") }
        }
    }

    @Command
    fun listTaskRuns(invoke: Invoke) {
        io.execute {
            runCatching {
                val arr = JSArray()
                for (r in taskDb.listRecentRuns(25)) {
                    arr.put(
                        JSObject()
                            .put("id", r.id)
                            .put("taskId", r.taskId)
                            .put("taskName", r.taskName)
                            .put("ranAt", r.ranAt)
                            .put("status", r.status)
                            .put("summary", r.summary),
                    )
                }
                invoke.resolve(JSObject().put("runs", arr))
            }.onFailure { invoke.reject(it.message ?: "listTaskRuns error") }
        }
    }

    @Command
    fun listWorkspaceFiles(invoke: Invoke) {
        io.execute {
            runCatching {
                val arr = JSArray()
                for ((path, size, mod) in AxisWorkspaceManager.listFiles(activity)) {
                    arr.put(JSObject().put("path", path).put("size", size).put("modifiedAt", mod))
                }
                val skillsArr = JSArray()
                for (s in AxisWorkspaceManager.listSkills(activity)) {
                    skillsArr.put(
                        JSObject()
                            .put("id", s.id)
                            .put("name", s.name)
                            .put("category", s.category)
                            .put("description", s.description)
                            .put("path", s.path),
                    )
                }
                invoke.resolve(
                    JSObject()
                        .put("files", arr)
                        .put("skills", skillsArr)
                        .put("totalBytes", AxisWorkspaceManager.workspaceSizeBytes(activity)),
                )
            }.onFailure { invoke.reject(it.message ?: "listWorkspaceFiles error") }
        }
    }

    @Command
    fun readWorkspaceFile(invoke: Invoke) {
        val args = invoke.parseArgs(WorkspaceFileArgs::class.java)
        io.execute {
            runCatching {
                val content = AxisWorkspaceManager.readFile(activity, args.relativePath, args.maxChars)
                invoke.resolve(JSObject().put("path", args.relativePath).put("content", content))
            }.onFailure { invoke.reject(it.message ?: "readWorkspaceFile error") }
        }
    }

    @Command
    fun exportWorkspaceFile(invoke: Invoke) {
        val args = invoke.parseArgs(WorkspaceFileArgs::class.java)
        io.execute {
            runCatching {
                val msg = AxisWorkspaceManager.exportToSharedDocuments(activity, args.relativePath)
                invoke.resolve(JSObject().put("ok", true).put("message", msg))
            }.onFailure { invoke.reject(it.message ?: "exportWorkspaceFile error") }
        }
    }

    private fun jsonToMap(obj: JSONObject): Map<String, Any?> {
        val map = mutableMapOf<String, Any?>()
        val keys = obj.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            val v = obj.opt(k)
            map[k] = when (v) {
                is JSONArray -> (0 until v.length()).map { v.opt(it) }
                JSONObject.NULL -> null
                else -> v
            }
        }
        return map
    }
}
