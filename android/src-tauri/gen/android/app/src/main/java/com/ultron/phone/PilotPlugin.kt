package com.ultron.phone

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.concurrent.Executors
import org.json.JSONObject

@InvokeArg
class RouteArgs {
    var url: String = ""
    var key: String = ""
    var body: String = ""
}

@InvokeArg
class FlyArgs {
    var request: String = ""
    var mode: String = "auto" // "auto" | "guide"
    var routes: Array<RouteArgs> = emptyArray()
}

@InvokeArg
class ScrollArgs {
    var direction: String = "down" // "down" | "up" | "left" | "right"
}

/** Hands AXIS's screen & visual guide requests to PilotService (AXIS Control Accessibility). */
@TauriPlugin
class PilotPlugin(private val activity: Activity) : Plugin(activity) {
    private val work = Executors.newSingleThreadExecutor()

    @Command
    fun state(invoke: Invoke) = invoke.resolve(JSObject().apply {
        put("state", if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) "old" else if (PilotService.on == null) "off" else "ready")
    })

    /** Android's own Accessibility page: only the user can switch AXIS Control on there. */
    @Command
    fun allow(invoke: Invoke) {
        activity.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        invoke.resolve()
    }

    @Command
    fun fly(invoke: Invoke) {
        val args = invoke.parseArgs(FlyArgs::class.java)
        val service = PilotService.on ?: return invoke.reject("off")
        val routes = args.routes.filter { val u = Uri.parse(it.url); u.scheme == "https" && u.authority in CLOUDS && u.path?.endsWith("/chat/completions") == true }
            .map { PilotRoute(it.url, it.key, JSONObject(it.body)) }
        if (routes.isEmpty() || args.request.isBlank()) return invoke.reject("no AI")
        val mode = if (args.mode.equals("guide", ignoreCase = true)) "guide" else "auto"
        work.execute { invoke.resolve(JSObject().apply { put("said", service.fly(args.request, routes, mode)) }) }
    }

    @Command
    fun clearGuide(invoke: Invoke) {
        PilotService.on?.clearVisualOverlay()
        invoke.resolve()
    }

    @Command
    fun instantScroll(invoke: Invoke) {
        val args = invoke.parseArgs(ScrollArgs::class.java)
        val service = PilotService.on ?: return invoke.reject("off")
        work.execute {
            val ok = service.instantNavigate(args.direction)
            invoke.resolve(JSObject().apply { put("ok", ok) })
        }
    }

    @Command
    fun halt(invoke: Invoke) {
        PilotService.on?.halt("Detenido por ti.")
        invoke.resolve()
    }

    private companion object {
        val CLOUDS = setOf("integrate.api.nvidia.com", "openrouter.ai", "generativelanguage.googleapis.com", "api.anthropic.com", "api.openai.com", "api.z.ai")
    }
}

