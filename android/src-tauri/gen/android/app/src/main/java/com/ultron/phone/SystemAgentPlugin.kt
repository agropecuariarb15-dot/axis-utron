package com.ultron.phone

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.ActivityManager
import android.app.NotificationManager
import android.bluetooth.BluetoothManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.os.StatFs
import android.provider.Settings
import android.util.DisplayMetrics
import androidx.core.content.ContextCompat
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import kotlin.math.roundToInt

@InvokeArg
class SystemControlArgs {
    var action: String = ""
    var value: String = ""
    var number: Int = -1
    var lang: String = "es"
}

@InvokeArg
class HyperOsTargetArgs {
    var target: String = ""
    var packageName: String = ""
}

@InvokeArg
class AppQueryArgs {
    var query: String = ""
    var includeSystem: Boolean = false
}

@InvokeArg
class LaunchAppArgs {
    var packageName: String = ""
    var name: String = ""
}

@InvokeArg
class NotificationArgs {
    var key: String = ""
    var limit: Int = 15
}

/**
 * Native Android System Management Agent Plugin ("ultronsystem") tailored for
 * Xiaomi HyperOS 4.0 (e.g. Poco F8 Pro) with graceful fallback on all Android devices.
 *
 * Provides:
 * - Deep live telemetry (HyperOS/Android version, battery/thermal, RAM, storage, display Hz, network, audio, permissions)
 * - Direct system controls (brightness, timeout, ringer, DND, stream volumes, torch, clipboard, notifications, global actions, background agent)
 * - HyperOS 4.0 / Xiaomi Security Center deep links (AutoStart, Battery No-Restrictions, Other Permissions, Restricted Settings, Game Turbo, Notification Access)
 * - Installed App inspector & launcher
 */
@TauriPlugin(
    permissions = [
        Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications"),
        Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone"),
        Permission(strings = [Manifest.permission.CAMERA], alias = "camera"),
        Permission(
            strings = [
                Manifest.permission.RECORD_AUDIO,
                Manifest.permission.CAMERA,
                Manifest.permission.POST_NOTIFICATIONS,
            ],
            alias = "core",
        ),
        Permission(
            strings = [
                Manifest.permission.RECORD_AUDIO,
                Manifest.permission.CAMERA,
            ],
            alias = "mediaCore",
        ),
    ]
)
class SystemAgentPlugin(private val activity: Activity) : Plugin(activity) {
    private val audio get() = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val notifications get() = activity.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    private val power get() = activity.getSystemService(Context.POWER_SERVICE) as PowerManager
    private var torchOn = false

    @Command
    fun requestCorePermissions(invoke: Invoke) {
        val alias = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) "core" else "mediaCore"
        if (getPermissionState(alias) == PermissionState.GRANTED) {
            resolveCorePermissionState(invoke)
            return
        }
        requestPermissionForAlias(alias, invoke, "corePermissionsAnswered")
    }

    @PermissionCallback
    private fun corePermissionsAnswered(invoke: Invoke) {
        resolveCorePermissionState(invoke)
    }

    private fun resolveCorePermissionState(invoke: Invoke) {
        val mic = ContextCompat.checkSelfPermission(activity, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        val cam = ContextCompat.checkSelfPermission(activity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        val notif = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        } else true
        invoke.resolve(JSObject().apply {
            put("micGranted", mic)
            put("cameraGranted", cam)
            put("notificationsGranted", notif)
            put("allGranted", mic && cam && notif)
        })
    }

    @Command
    fun telemetry(invoke: Invoke) {
        try {
            invoke.resolve(collectTelemetry())
        } catch (e: Exception) {
            invoke.reject("Telemetry failed: ${e.message}")
        }
    }

    /** Freefall-inspired 1-tap AXIS Doctor: verifies every Android/HyperOS 4.0 subsystem in plain language. */
    @Command
    fun doctor(invoke: Invoke) {
        try {
            val tel = collectTelemetry()
            val ag = tel.getJSONObject("agent")
            val dev = tel.getJSONObject("device")
            val net = tel.getJSONObject("network")
            val speechServices = runCatching {
                activity.packageManager.queryIntentServices(Intent(android.speech.RecognitionService.SERVICE_INTERFACE), 0)
                    .mapNotNull { it.serviceInfo?.let { s -> s.packageName to s.name } }
            }.getOrDefault(emptyList())
            val onDevice = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                runCatching { android.speech.SpeechRecognizer.isOnDeviceRecognitionAvailable(activity) }.getOrDefault(false)
            val engines = VoiceRules.buildEngineChain(speechServices, activity.packageName, onDevice)
            val hasSpeechEngine = engines.any { it is SpeechEngineChoice.Service || it is SpeechEngineChoice.OnDevice }

            val checks = JSArray()
            fun addCheck(id: String, name: String, ok: Boolean, detail: String, fixTarget: String = "") {
                checks.put(JSObject().apply {
                    put("id", id)
                    put("name", name)
                    put("ok", ok)
                    put("detail", detail)
                    put("fixTarget", fixTarget)
                })
            }

            addCheck(
                "mic",
                "Micrófono y motor de voz",
                ag.optBoolean("micGranted") && hasSpeechEngine,
                if (!ag.optBoolean("micGranted")) "Falta permiso de micrófono"
                else if (!hasSpeechEngine) "Sin servicio de reconocimiento de voz"
                else if (onDevice) "Listo (Google + respaldo offline On-Device)"
                else "Listo (motor Google Speech)",
                if (!ag.optBoolean("micGranted")) "core" else "",
            )
            addCheck(
                "axis_control",
                "AXIS Control (Accesibilidad)",
                ag.optBoolean("pilotEnabled"),
                if (ag.optBoolean("pilotEnabled")) "Activo: control de apps, Modo Guía y capturas listos"
                else "Desactivado: habilita Ajustes restringidos y luego AXIS Control",
                "accessibility",
            )
            addCheck(
                "battery",
                "Batería HyperOS 4.0",
                ag.optBoolean("ignoringBatteryOpt"),
                if (ag.optBoolean("ignoringBatteryOpt")) "Sin restricciones (no se congela en 2º plano)"
                else "Con restricciones: exime a AXIS para evitar cortes",
                "battery_saver",
            )
            addCheck(
                "system_write",
                "Ajustes del sistema y No Molestar",
                ag.optBoolean("canWriteSettings") && ag.optBoolean("dndAccess"),
                if (ag.optBoolean("canWriteSettings") && ag.optBoolean("dndAccess")) "Brillo, pantalla y No Molestar activos"
                else "Falta permiso de brillo o No Molestar",
                if (!ag.optBoolean("canWriteSettings")) "write_settings" else "dnd_access",
            )
            addCheck(
                "notifications",
                "Notificaciones y Agente 2º plano",
                ag.optBoolean("notificationsGranted") && ag.optBoolean("notificationAccess"),
                if (ag.optBoolean("notificationsGranted") && ag.optBoolean("notificationAccess")) "Lectura segura (con privacidad OTP) activa"
                else "Activa acceso a notificaciones para leer y limpiar alertas",
                "notification_access",
            )
            addCheck(
                "network",
                "Conectividad (${dev.optString("displayModel", Build.MODEL)})",
                net.optBoolean("connected"),
                if (net.optBoolean("connected")) "Conectado vía ${net.optString("type")} · ${dev.optString("osLabel")}"
                else "Sin conexión (solo comandos locales y Gemma offline)",
                "internet_panel",
            )

            var passed = 0
            for (i in 0 until checks.length()) if (checks.getJSONObject(i).optBoolean("ok")) passed++
            invoke.resolve(JSObject().apply {
                put("passed", passed)
                put("total", checks.length())
                put("device", dev.optString("displayModel", Build.MODEL))
                put("os", dev.optString("osLabel"))
                put("checks", checks)
            })
        } catch (e: Exception) {
            invoke.reject("Axis Doctor failed: ${e.message}")
        }
    }

    @Command
    fun control(invoke: Invoke) {
        val a = invoke.parseArgs(SystemControlArgs::class.java)
        val es = a.lang.startsWith("es", ignoreCase = true)
        try {
            val result = executeControl(a, es)
            invoke.resolve(JSObject().apply {
                put("ok", result.first)
                put("said", result.second)
                if (result.third != null) put("data", result.third)
            })
        } catch (e: SecurityException) {
            invoke.resolve(JSObject().apply {
                put("ok", false)
                put("said", if (es) "Android no permitió esa acción. Verifica los permisos en el panel de sistema." else "Android blocked that action. Check permissions in the System panel.")
            })
        } catch (e: Exception) {
            invoke.reject("System control failed: ${e.message}")
        }
    }

    @Command
    fun startAgentService(invoke: Invoke) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            getPermissionState("notifications") != PermissionState.GRANTED
        ) {
            requestPermissionForAlias("notifications", invoke, "notificationsAnswered")
            return
        }
        AgentForegroundService.start(activity)
        invoke.resolve(JSObject().apply {
            put("running", true)
            put("said", "Axis background agent active.")
        })
    }

    @PermissionCallback
    private fun notificationsAnswered(invoke: Invoke) {
        try {
            AgentForegroundService.start(activity)
            invoke.resolve(JSObject().apply {
                put("running", true)
                put("said", "Axis background agent active.")
            })
        } catch (e: Exception) {
            invoke.reject("Could not start background agent: ${e.message}")
        }
    }

    @Command
    fun stopAgentService(invoke: Invoke) {
        AgentForegroundService.stop(activity)
        invoke.resolve(JSObject().apply {
            put("running", false)
            put("said", "Axis background agent stopped.")
        })
    }

    @Command
    fun openHyperOsSetting(invoke: Invoke) {
        val a = invoke.parseArgs(HyperOsTargetArgs::class.java)
        val opened = openTarget(a.target.lowercase().trim(), a.packageName.trim())
        invoke.resolve(JSObject().apply {
            put("ok", opened.first)
            put("said", opened.second)
        })
    }

    @Command
    fun listNotifications(invoke: Invoke) {
        val a = invoke.parseArgs(NotificationArgs::class.java)
        val enabled = UltronNotificationListener.isEnabled(activity)
        val items = if (enabled) UltronNotificationListener.snapshot(a.limit.coerceIn(1, 40)) else emptyList()
        val arr = JSArray()
        for (it in items) {
            arr.put(JSObject().apply {
                put("key", it.key)
                put("packageName", it.packageName)
                put("appName", it.appName)
                put("title", it.title)
                put("text", it.text)
                put("postedAt", it.postedAt)
            })
        }
        invoke.resolve(JSObject().apply {
            put("enabled", enabled)
            put("count", items.size)
            put("items", arr)
        })
    }

    @Command
    fun dismissNotification(invoke: Invoke) {
        val a = invoke.parseArgs(NotificationArgs::class.java)
        if (!UltronNotificationListener.isEnabled(activity)) {
            invoke.resolve(JSObject().apply { put("ok", false); put("said", "Notification access is off.") })
            return
        }
        if (a.key == "all" || a.key.isBlank()) {
            val count = UltronNotificationListener.dismissAll()
            invoke.resolve(JSObject().apply { put("ok", true); put("cleared", count); put("said", "Cleared $count notifications.") })
        } else {
            val ok = UltronNotificationListener.dismiss(a.key)
            invoke.resolve(JSObject().apply { put("ok", ok); put("said", if (ok) "Notification dismissed." else "Could not dismiss.") })
        }
    }

    @Command
    fun listApps(invoke: Invoke) {
        val a = invoke.parseArgs(AppQueryArgs::class.java)
        val pm = activity.packageManager
        val q = a.query.trim().lowercase()
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val list = pm.queryIntentActivities(intent, 0)
            .map { info ->
                val pkg = info.activityInfo.packageName
                val label = info.loadLabel(pm).toString()
                val sys = (info.activityInfo.applicationInfo.flags and ApplicationInfo.FLAG_SYSTEM) != 0
                Triple(label, pkg, sys)
            }
            .distinctBy { it.second }
            .filter { (label, pkg, sys) ->
                (a.includeSystem || !sys || pkg.startsWith("com.miui") || pkg.startsWith("com.xiaomi") || pkg.startsWith("com.android.settings") || pkg.startsWith("com.android.camera")) &&
                    (q.isEmpty() || label.lowercase().contains(q) || pkg.lowercase().contains(q))
            }
            .sortedBy { it.first.lowercase() }
            .take(120)

        val arr = JSArray()
        for ((label, pkg, sys) in list) {
            arr.put(JSObject().apply {
                put("name", label)
                put("packageName", pkg)
                put("system", sys)
            })
        }
        invoke.resolve(JSObject().apply {
            put("count", list.size)
            put("apps", arr)
        })
    }

    @Command
    fun launchApp(invoke: Invoke) {
        val a = invoke.parseArgs(LaunchAppArgs::class.java)
        val pm = activity.packageManager
        val pkg = a.packageName.ifBlank {
            val want = a.name.trim().lowercase()
            pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
                .map { it.loadLabel(pm).toString() to it.activityInfo.packageName }
                .firstOrNull { it.first.lowercase() == want || it.first.lowercase().contains(want) }
                ?.second ?: ""
        }
        if (pkg.isBlank()) {
            invoke.resolve(JSObject().apply { put("ok", false); put("said", "App not found.") })
            return
        }
        val launch = pm.getLaunchIntentForPackage(pkg)
        if (launch == null) {
            invoke.resolve(JSObject().apply { put("ok", false); put("said", "Cannot launch $pkg.") })
            return
        }
        activity.startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        val label = runCatching { pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString() }.getOrDefault(pkg)
        invoke.resolve(JSObject().apply { put("ok", true); put("said", "Opening $label.") })
    }

    // -------------------------------------------------------------- controls
    private fun executeControl(a: SystemControlArgs, es: Boolean): Triple<Boolean, String, String?> = when (a.action.lowercase()) {
        "brightness" -> setBrightness(a.number, a.value == "auto", es)
        "screen_timeout" -> setScreenTimeout(a.number, es)
        "ringer" -> setRinger(a.value.lowercase(), es)
        "dnd" -> setDnd(a.value.lowercase(), es)
        "stream_volume" -> setStreamVolume(a.value.lowercase(), a.number, es)
        "torch" -> toggleTorch(a.value.lowercase(), a.number, es)
        "global_action" -> doGlobalAction(a.value.lowercase(), es)
        "read_screen" -> readCurrentScreen(es)
        "notifications_summary" -> readNotificationsSummary(es)
        "dismiss_all_notifications" -> dismissAllNotifications(es)
        "clipboard_get" -> readClipboard(es)
        "clipboard_set" -> writeClipboard(a.value, es)
        "background_agent" -> handleBackgroundAgent(a.value.lowercase(), es)
        "speak_summary" -> {
            val summary = buildSpokenSummary(a.lang)
            Triple(true, summary, summary)
        }
        else -> Triple(false, if (es) "Acción de sistema no reconocida." else "Unknown system action.", null)
    }

    private fun setBrightness(percent: Int, auto: Boolean, es: Boolean): Triple<Boolean, String, String?> {
        if (!Settings.System.canWrite(activity)) {
            openTarget("write_settings", "")
            val msg = if (es) "Necesito permiso para modificar ajustes del sistema. Actívalo en la pantalla que acabo de abrir."
            else "I need Write System Settings permission. Please enable it on the screen I just opened."
            return Triple(false, msg, null)
        }
        val cr = activity.contentResolver
        return if (auto) {
            Settings.System.putInt(cr, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC)
            Triple(true, if (es) "Brillo automático activado." else "Auto brightness enabled.", null)
        } else {
            val pct = percent.coerceIn(0, 100)
            Settings.System.putInt(cr, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL)
            Settings.System.putInt(cr, Settings.System.SCREEN_BRIGHTNESS, SystemAgentRules.brightnessPercentToRaw(pct))
            Triple(true, if (es) "Brillo ajustado al $pct por ciento." else "Brightness set to $pct percent.", null)
        }
    }

    private fun setScreenTimeout(seconds: Int, es: Boolean): Triple<Boolean, String, String?> {
        if (!Settings.System.canWrite(activity)) {
            openTarget("write_settings", "")
            val msg = if (es) "Activa el permiso de modificar ajustes del sistema para cambiar el tiempo de espera de pantalla."
            else "Enable Modify System Settings to change screen timeout."
            return Triple(false, msg, null)
        }
        val ms = SystemAgentRules.clampTimeoutMs(seconds)
        Settings.System.putInt(activity.contentResolver, Settings.System.SCREEN_OFF_TIMEOUT, ms)
        val sec = ms / 1000
        return Triple(true, if (es) "Tiempo de pantalla ajustado a $sec segundos." else "Screen timeout set to $sec seconds.", null)
    }

    private fun setRinger(mode: String, es: Boolean): Triple<Boolean, String, String?> {
        if (mode == "silent" && !notifications.isNotificationPolicyAccessGranted) {
            openTarget("dnd_access", "")
            val msg = if (es) "Necesito acceso a No Molestar para activar el modo silencio. Actívalo en la pantalla abierta."
            else "I need Do Not Disturb access to switch to silent mode. Please allow it on the screen opened."
            return Triple(false, msg, null)
        }
        val target = when (mode) {
            "silent", "mute" -> AudioManager.RINGER_MODE_SILENT
            "vibrate" -> AudioManager.RINGER_MODE_VIBRATE
            else -> AudioManager.RINGER_MODE_NORMAL
        }
        audio.ringerMode = target
        val msg = when (target) {
            AudioManager.RINGER_MODE_SILENT -> if (es) "Modo silencio activado." else "Silent mode enabled."
            AudioManager.RINGER_MODE_VIBRATE -> if (es) "Modo vibración activado." else "Vibrate mode enabled."
            else -> if (es) "Modo sonido normal activado." else "Normal ringer mode enabled."
        }
        return Triple(true, msg, null)
    }

    private fun setDnd(mode: String, es: Boolean): Triple<Boolean, String, String?> {
        if (!notifications.isNotificationPolicyAccessGranted) {
            openTarget("dnd_access", "")
            val msg = if (es) "Activa el permiso de No Molestar para AXIS en la pantalla abierta."
            else "Please grant Do Not Disturb access to AXIS on the screen opened."
            return Triple(false, msg, null)
        }
        val currentOn = notifications.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL
        val turnOn = when (mode) {
            "on", "enable", "true" -> true
            "off", "disable", "false" -> false
            else -> !currentOn
        }
        notifications.setInterruptionFilter(
            if (turnOn) NotificationManager.INTERRUPTION_FILTER_PRIORITY
            else NotificationManager.INTERRUPTION_FILTER_ALL
        )
        return Triple(
            true,
            if (turnOn) (if (es) "Modo No Molestar activado." else "Do Not Disturb enabled.")
            else (if (es) "Modo No Molestar desactivado." else "Do Not Disturb disabled."),
            null,
        )
    }

    private fun setStreamVolume(streamName: String, percent: Int, es: Boolean): Triple<Boolean, String, String?> {
        val stream = when (streamName) {
            "ring", "ringer" -> AudioManager.STREAM_RING
            "alarm" -> AudioManager.STREAM_ALARM
            "notification", "notif" -> AudioManager.STREAM_NOTIFICATION
            "call", "voice" -> AudioManager.STREAM_VOICE_CALL
            else -> AudioManager.STREAM_MUSIC
        }
        val pct = percent.coerceIn(0, 100)
        val max = audio.getStreamMaxVolume(stream)
        val target = (pct * max / 100.0).roundToInt().coerceIn(0, max)
        audio.setStreamVolume(stream, target, AudioManager.FLAG_SHOW_UI)
        val labelEs = when (stream) {
            AudioManager.STREAM_RING -> "timbre"
            AudioManager.STREAM_ALARM -> "alarma"
            AudioManager.STREAM_NOTIFICATION -> "notificaciones"
            AudioManager.STREAM_VOICE_CALL -> "llamada"
            else -> "multimedia"
        }
        val labelEn = when (stream) {
            AudioManager.STREAM_RING -> "ring"
            AudioManager.STREAM_ALARM -> "alarm"
            AudioManager.STREAM_NOTIFICATION -> "notification"
            AudioManager.STREAM_VOICE_CALL -> "call"
            else -> "media"
        }
        return Triple(
            true,
            if (es) "Volumen de $labelEs al $pct por ciento." else "$labelEn volume set to $pct percent.",
            null,
        )
    }

    private fun toggleTorch(mode: String, num: Int, es: Boolean): Triple<Boolean, String, String?> {
        val cameras = activity.getSystemService(Context.CAMERA_SERVICE) as CameraManager
        val on = when {
            mode == "on" || num == 1 -> true
            mode == "off" || num == 0 -> false
            else -> !torchOn
        }
        return try {
            val ids = cameras.cameraIdList.filter {
                cameras.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
            }
            val id = ids.firstOrNull {
                cameras.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_BACK
            } ?: ids.firstOrNull()
                ?: return Triple(false, if (es) "Este teléfono no tiene linterna." else "No flashlight found.", null)
            cameras.setTorchMode(id, on)
            torchOn = on
            Triple(true, if (on) (if (es) "Linterna encendida." else "Flashlight on.") else (if (es) "Linterna apagada." else "Flashlight off."), null)
        } catch (_: Exception) {
            Triple(false, if (es) "La cámara está ocupada; no pude cambiar la linterna." else "Camera is busy; cannot toggle flashlight.", null)
        }
    }

    private fun readNotificationsSummary(es: Boolean): Triple<Boolean, String, String?> {
        if (!UltronNotificationListener.isEnabled(activity)) {
            openTarget("notification_access", "")
            val msg = if (es) "Activa el acceso a notificaciones para AXIS en la pantalla abierta."
            else "Please grant Notification Access to AXIS on the screen opened."
            return Triple(false, msg, null)
        }
        val items = UltronNotificationListener.snapshot(6)
        if (items.isEmpty()) {
            return Triple(true, if (es) "No tienes notificaciones pendientes." else "You have no pending notifications.", "")
        }
        val summary = items.joinToString(". ") { n ->
            val detail = listOf(n.title, n.text).filter { it.isNotBlank() }.joinToString(": ").take(90)
            "${n.appName}: $detail"
        }
        val spoken = if (es) "Tienes ${items.size} notificaciones. $summary." else "You have ${items.size} notifications. $summary."
        return Triple(true, spoken, summary)
    }

    private fun dismissAllNotifications(es: Boolean): Triple<Boolean, String, String?> {
        if (!UltronNotificationListener.isEnabled(activity)) {
            openTarget("notification_access", "")
            val msg = if (es) "Activa el acceso a notificaciones para limpiar alertas."
            else "Enable Notification Access to clear notifications."
            return Triple(false, msg, null)
        }
        val cleared = UltronNotificationListener.dismissAll()
        val msg = if (es) "Listo, limpié $cleared notificaciones." else "Cleared $cleared notifications."
        return Triple(true, msg, cleared.toString())
    }

    private fun doGlobalAction(action: String, es: Boolean): Triple<Boolean, String, String?> {
        val service = PilotService.on
        if (service == null) {
            val msg = if (es) "Activa AXIS Control en Accesibilidad de HyperOS para usar acciones del sistema como captura, bloqueo o centro de control."
            else "Enable AXIS Control in Android Accessibility settings to use system actions like screenshot, lock, or control center."
            return Triple(false, msg, null)
        }
        val ok = service.doGlobalAction(action)
        val msg = if (ok) {
            when (action) {
                "screenshot" -> if (es) "Captura de pantalla tomada." else "Screenshot captured."
                "lock" -> if (es) "Pantalla bloqueada." else "Screen locked."
                "quick_settings" -> if (es) "Abriendo Centro de Control." else "Opening Control Center."
                "notifications" -> if (es) "Abriendo notificaciones." else "Opening notifications."
                "recents" -> if (es) "Abriendo aplicaciones recientes." else "Opening recent apps."
                "power_dialog" -> if (es) "Abriendo menú de apagado." else "Opening power menu."
                "home" -> if (es) "Yendo al inicio." else "Going home."
                "back" -> if (es) "Volviendo atrás." else "Going back."
                else -> if (es) "Listo." else "Done."
            }
        } else {
            if (es) "No se pudo ejecutar esa acción de sistema." else "That system action could not be performed."
        }
        return Triple(ok, msg, null)
    }

    private fun readCurrentScreen(es: Boolean): Triple<Boolean, String, String?> {
        val service = PilotService.on ?: return Triple(
            false,
            if (es) "Activa AXIS Control en Accesibilidad para leer la pantalla." else "Enable AXIS Control in Accessibility to read the screen.",
            null,
        )
        val text = service.snapshotScreen()
        return Triple(true, if (es) "Pantalla leída." else "Screen read.", text)
    }

    private fun readClipboard(es: Boolean): Triple<Boolean, String, String?> {
        val cm = activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val raw = cm.primaryClip?.getItemAt(0)?.coerceToText(activity)?.toString()?.trim().orEmpty()
        if (raw.isEmpty()) {
            return Triple(true, if (es) "El portapapeles está vacío." else "Clipboard is empty.", "")
        }
        val safe = PilotRules.redact(raw).take(400)
        return Triple(true, if (es) "Portapapeles: $safe" else "Clipboard: $safe", safe)
    }

    private fun writeClipboard(text: String, es: Boolean): Triple<Boolean, String, String?> {
        val cm = activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText("AXIS", text))
        return Triple(true, if (es) "Copiado al portapapeles." else "Copied to clipboard.", null)
    }

    private fun handleBackgroundAgent(mode: String, es: Boolean): Triple<Boolean, String, String?> {
        return when (mode) {
            "start", "on" -> {
                AgentForegroundService.start(activity)
                Triple(true, if (es) "Agente en segundo plano activado para HyperOS." else "Background agent started.", "running")
            }
            "stop", "off" -> {
                AgentForegroundService.stop(activity)
                Triple(true, if (es) "Agente en segundo plano detenido." else "Background agent stopped.", "stopped")
            }
            else -> {
                val running = AgentForegroundService.running
                Triple(
                    true,
                    if (running) (if (es) "El agente en segundo plano está activo." else "Background agent is running.")
                    else (if (es) "El agente en segundo plano está detenido." else "Background agent is stopped."),
                    if (running) "running" else "stopped",
                )
            }
        }
    }

    // --------------------------------------------------------- HyperOS links
    private fun openTarget(target: String, extraPkg: String): Pair<Boolean, String> {
        val pkg = extraPkg.ifBlank { activity.packageName }
        val pkgUri = Uri.parse("package:$pkg")

        fun tryStart(vararg intents: Intent): Boolean {
            for (i in intents) {
                try {
                    activity.startActivity(i.addFlags(PilotGeometry.launchFlagsForAction(i.action)))
                    return true
                } catch (_: Exception) {
                    // try next fallback
                }
            }
            return false
        }

        val appInfo = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkgUri)

        return when (target) {
            "autostart" -> {
                val ok = tryStart(
                    Intent().setComponent(ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")),
                    Intent("miui.intent.action.OP_AUTO_START").addCategory(Intent.CATEGORY_DEFAULT),
                    appInfo,
                )
                ok to "Opening HyperOS AutoStart settings."
            }
            "battery_saver" -> {
                @SuppressLint("BatteryLife")
                val ok = tryStart(
                    Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkgUri),
                    Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
                    appInfo,
                )
                ok to "Opening battery optimization exemption."
            }
            "hyperos_battery" -> {
                val ok = tryStart(
                    Intent().setComponent(ComponentName("com.miui.powerkeeper", "com.miui.powerkeeper.ui.HiddenAppsConfigActivity"))
                        .putExtra("package_name", pkg)
                        .putExtra("package_label", "AXIS"),
                    Intent().setComponent(ComponentName("com.miui.powerkeeper", "com.miui.powerkeeper.ui.HiddenAppsContainerManagementActivity")),
                    Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
                    appInfo,
                )
                ok to "Opening HyperOS battery saver profile."
            }
            "hyperos_permissions" -> {
                val ok = tryStart(
                    Intent("miui.intent.action.APP_PERM_EDITOR")
                        .setClassName("com.miui.securitycenter", "com.miui.permcenter.permissions.PermissionsEditorActivity")
                        .putExtra("extra_pkgname", pkg),
                    Intent("miui.intent.action.APP_PERM_EDITOR").putExtra("extra_pkgname", pkg),
                    appInfo,
                )
                ok to "Opening HyperOS permissions editor."
            }
            "notification_access" -> tryStart(
                Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS),
                Intent(Settings.ACTION_SETTINGS),
            ) to "Opening Notification Access settings."
            "app_info" -> tryStart(appInfo) to "Opening App Info (tap 3 dots -> Allow restricted settings)."
            "accessibility" -> {
                val component = ComponentName(activity.packageName, "${activity.packageName}.PilotService").flattenToString()
                val args = android.os.Bundle().apply { putString(":settings:fragment_args_key", component) }
                val direct = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
                    putExtra(":settings:fragment_args_key", component)
                    putExtra(":settings:show_fragment_args", args)
                }
                tryStart(direct, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) to "Busca 'AXIS Control' en Accesibilidad (o baja en 'General' hasta 'Apps descargadas') y actívalo."
            }
            "write_settings" -> tryStart(Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, pkgUri), appInfo) to "Opening Modify System Settings."
            "dnd_access" -> tryStart(Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS), Intent(Settings.ACTION_SOUND_SETTINGS)) to "Opening Do Not Disturb access."
            "overlay" -> tryStart(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, pkgUri), appInfo) to "Opening Display Over Other Apps."
            "default_assistant" -> tryStart(Intent(Settings.ACTION_VOICE_INPUT_SETTINGS), Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)) to "Opening Default Digital Assistant settings."
            "developer" -> tryStart(Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS), Intent(Settings.ACTION_DEVICE_INFO_SETTINGS)) to "Opening Developer Options."
            "wifi_panel" -> {
                val ok = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    tryStart(Intent(Settings.Panel.ACTION_WIFI), Intent(Settings.ACTION_WIFI_SETTINGS))
                } else {
                    tryStart(Intent(Settings.ACTION_WIFI_SETTINGS))
                }
                ok to "Opening Wi-Fi panel."
            }
            "internet_panel" -> {
                val ok = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    tryStart(Intent(Settings.Panel.ACTION_INTERNET_CONNECTIVITY), Intent(Settings.ACTION_WIRELESS_SETTINGS))
                } else {
                    tryStart(Intent(Settings.ACTION_WIRELESS_SETTINGS))
                }
                ok to "Opening Internet connectivity panel."
            }
            "volume_panel" -> {
                val ok = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    tryStart(Intent(Settings.Panel.ACTION_VOLUME), Intent(Settings.ACTION_SOUND_SETTINGS))
                } else {
                    tryStart(Intent(Settings.ACTION_SOUND_SETTINGS))
                }
                ok to "Opening Volume panel."
            }
            "nfc_panel" -> {
                val ok = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    tryStart(Intent(Settings.Panel.ACTION_NFC), Intent(Settings.ACTION_NFC_SETTINGS))
                } else {
                    tryStart(Intent(Settings.ACTION_NFC_SETTINGS))
                }
                ok to "Opening NFC panel."
            }
            "security" -> {
                val launch = activity.packageManager.getLaunchIntentForPackage("com.miui.securitycenter")
                val ok = if (launch != null) tryStart(launch) else tryStart(Intent(Settings.ACTION_SECURITY_SETTINGS))
                ok to "Opening HyperOS Security."
            }
            "cleaner" -> {
                val ok = tryStart(
                    Intent("miui.intent.action.GARBAGE_CLEANUP"),
                    Intent(Settings.ACTION_INTERNAL_STORAGE_SETTINGS),
                )
                ok to "Opening HyperOS Cleaner / Storage."
            }
            "game_turbo" -> {
                val ok = tryStart(
                    Intent().setComponent(ComponentName("com.miui.securitycenter", "com.miui.gamebooster.ui.GameBoosterMainActivity")),
                    Intent().setComponent(ComponentName("com.miui.securitycenter", "com.miui.gamebooster.ui.GameBoosterRealMainActivity")),
                    activity.packageManager.getLaunchIntentForPackage("com.miui.securitycenter") ?: Intent(Settings.ACTION_SETTINGS),
                )
                ok to "Opening Game Turbo / Security Center."
            }
            else -> tryStart(Intent(Settings.ACTION_SETTINGS)) to "Opening Settings."
        }
    }

    // ------------------------------------------------------------- telemetry
    private fun collectTelemetry(): JSObject {
        val profile = SystemAgentRules.detectHyperOs(
            manufacturer = Build.MANUFACTURER ?: "",
            brand = Build.BRAND ?: "",
            model = Build.MODEL ?: "",
            marketName = sysProp("ro.product.marketname").ifBlank { sysProp("ro.product.vendor.marketname") },
            miOsVersionName = sysProp("ro.mi.os.version.name"),
            miOsIncremental = sysProp("ro.mi.os.version.incremental"),
            miuiVersionName = sysProp("ro.miui.ui.version.name"),
            androidRelease = Build.VERSION.RELEASE ?: "",
            sdkInt = Build.VERSION.SDK_INT,
        )

        val device = JSObject().apply {
            put("manufacturer", Build.MANUFACTURER)
            put("brand", Build.BRAND)
            put("model", Build.MODEL)
            put("displayModel", profile.displayModel)
            put("device", Build.DEVICE)
            put("androidVersion", Build.VERSION.RELEASE)
            put("sdkInt", Build.VERSION.SDK_INT)
            put("securityPatch", Build.VERSION.SECURITY_PATCH)
            put("isXiaomi", profile.isXiaomiFamily)
            put("isPoco", profile.isPoco)
            put("osLabel", profile.osLabel)
            put("hyperOsMajor", profile.hyperOsMajor)
            put("hyperOsIncremental", profile.hyperOsIncremental)
            put("abi", Build.SUPPORTED_ABIS.firstOrNull() ?: "arm64-v8a")
        }

        // Battery & thermal
        val bm = activity.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        val bIntent = activity.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
            .takeIf { it in 0..100 }
            ?: run {
                val l = bIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
                val s = bIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
                if (l >= 0 && s > 0) (l * 100) / s else 0
            }
        val plugged = bIntent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0
        val chargeSource = when (plugged) {
            BatteryManager.BATTERY_PLUGGED_AC -> "AC"
            BatteryManager.BATTERY_PLUGGED_USB -> "USB"
            BatteryManager.BATTERY_PLUGGED_WIRELESS -> "Wireless"
            else -> "Battery"
        }
        val tempC = (bIntent?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) ?: 0) / 10.0
        val voltageMv = bIntent?.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0) ?: 0
        val healthCode = bIntent?.getIntExtra(BatteryManager.EXTRA_HEALTH, BatteryManager.BATTERY_HEALTH_GOOD)
            ?: BatteryManager.BATTERY_HEALTH_GOOD
        val health = when (healthCode) {
            BatteryManager.BATTERY_HEALTH_GOOD -> "Good"
            BatteryManager.BATTERY_HEALTH_OVERHEAT -> "Overheat"
            BatteryManager.BATTERY_HEALTH_COLD -> "Cold"
            BatteryManager.BATTERY_HEALTH_DEAD -> "Dead"
            BatteryManager.BATTERY_HEALTH_OVER_VOLTAGE -> "Over Voltage"
            else -> "Normal"
        }
        val currentUa = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CURRENT_NOW)
        val battery = JSObject().apply {
            put("level", level)
            put("charging", bm.isCharging || plugged != 0)
            put("chargeSource", chargeSource)
            put("tempC", tempC)
            put("voltageMv", voltageMv)
            put("health", health)
            put("currentMa", currentUa / 1000)
        }

        // Memory
        val am = activity.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mi = ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
        val totalMb = (mi.totalMem / (1024 * 1024)).toInt()
        val availMb = (mi.availMem / (1024 * 1024)).toInt()
        val usedMemPct = if (mi.totalMem > 0) (((mi.totalMem - mi.availMem) * 100.0) / mi.totalMem).roundToInt() else 0
        val memory = JSObject().apply {
            put("totalMb", totalMb)
            put("availMb", availMb)
            put("totalGb", (mi.totalMem / 1_073_741_824.0 * 10).roundToInt() / 10.0)
            put("availGb", (mi.availMem / 1_073_741_824.0 * 10).roundToInt() / 10.0)
            put("usedPct", usedMemPct)
            put("lowMemory", mi.lowMemory)
        }

        // Storage
        val stat = StatFs(Environment.getDataDirectory().path)
        val totalBytes = stat.totalBytes.toDouble()
        val freeBytes = stat.availableBytes.toDouble()
        val usedStorPct = if (totalBytes > 0) (((totalBytes - freeBytes) * 100.0) / totalBytes).roundToInt() else 0
        val storage = JSObject().apply {
            put("totalGb", (totalBytes / 1_000_000_000.0 * 10).roundToInt() / 10.0)
            put("freeGb", (freeBytes / 1_000_000_000.0 * 10).roundToInt() / 10.0)
            put("usedPct", usedStorPct)
        }

        // Display
        val dm: DisplayMetrics = activity.resources.displayMetrics
        val refreshHz = runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) activity.display?.refreshRate?.roundToInt() ?: 60
            else @Suppress("DEPRECATION") activity.windowManager.defaultDisplay.refreshRate.roundToInt()
        }.getOrDefault(60)
        val rawBright = runCatching {
            Settings.System.getInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS)
        }.getOrDefault(128)
        val autoBright = runCatching {
            Settings.System.getInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS_MODE) == Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC
        }.getOrDefault(false)
        val timeoutSec = runCatching {
            Settings.System.getInt(activity.contentResolver, Settings.System.SCREEN_OFF_TIMEOUT) / 1000
        }.getOrDefault(60)
        val display = JSObject().apply {
            put("widthPx", dm.widthPixels)
            put("heightPx", dm.heightPixels)
            put("refreshRateHz", refreshHz)
            put("brightnessPct", SystemAgentRules.brightnessRawToPercent(rawBright))
            put("autoBrightness", autoBright)
            put("screenTimeoutSec", timeoutSec)
        }

        // Network
        val cm = activity.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val activeNet = cm.activeNetwork
        val caps = activeNet?.let { cm.getNetworkCapabilities(it) }
        val netType = when {
            caps == null -> "Offline"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "Cellular"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "Ethernet"
            else -> "Online"
        }
        val wifiEnabled = runCatching {
            (activity.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager).isWifiEnabled
        }.getOrDefault(false)
        val btEnabled = runCatching {
            (activity.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager).adapter?.isEnabled == true
        }.getOrDefault(false)
        val airplane = runCatching {
            Settings.Global.getInt(activity.contentResolver, Settings.Global.AIRPLANE_MODE_ON, 0) != 0
        }.getOrDefault(false)
        val network = JSObject().apply {
            put("connected", caps != null)
            put("type", netType)
            put("wifiEnabled", wifiEnabled)
            put("bluetoothEnabled", btEnabled)
            put("airplaneMode", airplane)
        }

        // Audio
        fun pct(stream: Int): Int {
            val max = audio.getStreamMaxVolume(stream)
            return if (max > 0) (audio.getStreamVolume(stream) * 100.0 / max).roundToInt() else 0
        }
        val ringerMode = when (audio.ringerMode) {
            AudioManager.RINGER_MODE_SILENT -> "silent"
            AudioManager.RINGER_MODE_VIBRATE -> "vibrate"
            else -> "normal"
        }
        val audioObj = JSObject().apply {
            put("mediaPct", pct(AudioManager.STREAM_MUSIC))
            put("ringPct", pct(AudioManager.STREAM_RING))
            put("alarmPct", pct(AudioManager.STREAM_ALARM))
            put("notifPct", pct(AudioManager.STREAM_NOTIFICATION))
            put("ringerMode", ringerMode)
            put("dndActive", notifications.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL)
        }

        // Agent Readiness
        val pilotEnabled = PilotService.on != null
        val ignoringBattery = power.isIgnoringBatteryOptimizations(activity.packageName)
        val canWrite = Settings.System.canWrite(activity)
        val dndAccess = notifications.isNotificationPolicyAccessGranted
        val canOverlay = Settings.canDrawOverlays(activity)
        val notificationAccess = UltronNotificationListener.isEnabled(activity)
        val micGranted = ContextCompat.checkSelfPermission(activity, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        val cameraGranted = ContextCompat.checkSelfPermission(activity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        val notifGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        } else true
        val isDefaultAssistant = runCatching {
            val a1 = Settings.Secure.getString(activity.contentResolver, "assistant").orEmpty()
            val a2 = Settings.Secure.getString(activity.contentResolver, "voice_interaction_service").orEmpty()
            a1.contains(activity.packageName) || a2.contains(activity.packageName)
        }.getOrDefault(false)
        val fgRunning = AgentForegroundService.running

        val score = SystemAgentRules.readinessScore(
            SystemAgentRules.ReadinessInput(
                pilotEnabled = pilotEnabled,
                ignoringBatteryOpt = ignoringBattery,
                canWriteSettings = canWrite,
                dndAccess = dndAccess,
                notificationsGranted = notifGranted,
                foregroundRunning = fgRunning,
            )
        )
        val agent = JSObject().apply {
            put("pilotEnabled", pilotEnabled)
            put("foregroundRunning", fgRunning)
            put("ignoringBatteryOpt", ignoringBattery)
            put("canWriteSettings", canWrite)
            put("dndAccess", dndAccess)
            put("canDrawOverlays", canOverlay)
            put("notificationAccess", notificationAccess)
            put("notificationsGranted", notifGranted)
            put("micGranted", micGranted)
            put("cameraGranted", cameraGranted)
            put("isDefaultAssistant", isDefaultAssistant)
            put("torchOn", torchOn)
            put("readinessScore", score)
        }

        return JSObject().apply {
            put("device", device)
            put("battery", battery)
            put("memory", memory)
            put("storage", storage)
            put("display", display)
            put("network", network)
            put("audio", audioObj)
            put("agent", agent)
        }
    }

    private fun buildSpokenSummary(lang: String): String {
        val t = collectTelemetry()
        val dev = t.getJSONObject("device")
        val bat = t.getJSONObject("battery")
        val mem = t.getJSONObject("memory")
        val stor = t.getJSONObject("storage")
        val disp = t.getJSONObject("display")
        val net = t.getJSONObject("network")
        val ag = t.getJSONObject("agent")
        return SystemAgentRules.spokenSummary(
            lang = lang,
            model = dev.optString("displayModel", Build.MODEL),
            batteryPct = bat.optInt("level", 0),
            charging = bat.optBoolean("charging", false),
            tempC = bat.optDouble("tempC", 0.0),
            ramAvailGb = mem.optDouble("availGb", 0.0),
            ramTotalGb = mem.optDouble("totalGb", 0.0),
            storageFreeGb = stor.optDouble("freeGb", 0.0),
            storageTotalGb = stor.optDouble("totalGb", 0.0),
            refreshHz = disp.optInt("refreshRateHz", 60),
            networkType = net.optString("type", "Offline"),
            pilotReady = ag.optBoolean("pilotEnabled", false),
        )
    }

    @SuppressLint("PrivateApi")
    private fun sysProp(key: String): String = try {
        val cls = Class.forName("android.os.SystemProperties")
        val get = cls.getMethod("get", String::class.java, String::class.java)
        (get.invoke(null, key, "") as? String).orEmpty()
    } catch (_: Exception) {
        ""
    }
}
