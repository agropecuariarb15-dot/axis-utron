package com.ultron.phone

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.Region
import android.graphics.RegionIterator
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Base64
import android.view.Display
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject

/** An AI to ask: the address, key and settings the app already uses for chat. */
class PilotRoute(val url: String, val key: String, val body: JSONObject)

/**
 * Pilot on the phone: reads the screen as a numbered list, asks the AI for the next steps, does them.
 * Upgraded with battle-tested techniques from OpenPhoneUse (MIT, Copyright (c) 2026 joungminsung,
 * github.com/joungminsung/OpenPhoneUse):
 * - EdgeGuard system-gesture strip protection (HyperOS 4.0 full-screen gestures)
 * - Window Occlusion filtering & uncovered tap targeting
 * - Clickable parent escalation & Android 13+ clearCache() recovery
 * - Robust tap-to-focus typing fallback for search/placeholder editors
 * - Long-click, two-finger pinch, and safe open_uri with CLEAR_TASK for Settings
 * - Bounded ScreenAwake WakeLock during active automation runs
 * - Native visual touch ripple marks & Accessibility takeScreenshot (API 30+)
 *
 * Stop: the STOP button, or Volume Down twice.
 */
class PilotService : AccessibilityService() {
    private class Item(val node: AccessibilityNodeInfo, val label: String, val pkg: String, val tapBox: PilotGeometry.Box)
    private class Screen(val pkg: String, val text: String, val items: List<Item>)
    private class Stopped(why: String) : Exception(why)
    private class ReadBudget(val deadlineMs: Long, val maxNodes: Int = 1500) {
        var visited = 0
        var truncated = false
        fun spend(): Boolean {
            if (++visited > maxNodes || SystemClock.uptimeMillis() > deadlineMs) {
                truncated = true
                return true
            }
            return false
        }
    }

    private val main = Handler(Looper.getMainLooper())
    private val shotExec = Executors.newSingleThreadExecutor()
    @Volatile private var lastEvent = 0L
    @Volatile private var lastShotAt = 0L
    @Volatile private var stopped = ""
    private val calls: MutableSet<HttpURLConnection> = ConcurrentHashMap.newKeySet()
    @Volatile private var refused = 0
    @Volatile private var running = false
    private var volumeAt = 0L
    private var bar: LinearLayout? = null
    private var touchOverlay: TouchMarkView? = null
    private val answers = SynchronousQueue<Boolean>()

    @Suppress("DEPRECATION")
    private val wakeLock by lazy {
        getSystemService(PowerManager::class.java).newWakeLock(
            PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ON_AFTER_RELEASE,
            "AXIS:ControlRun",
        ).apply { setReferenceCounted(false) }
    }

    override fun onServiceConnected() { on = this }
    override fun onUnbind(intent: Intent?): Boolean {
        on = null
        halt("AXIS Control fue desactivado.")
        hideTouchOverlay()
        return super.onUnbind(intent)
    }
    override fun onInterrupt() = halt("Android detuvo el servicio.")
    override fun onAccessibilityEvent(event: AccessibilityEvent?) { lastEvent = SystemClock.uptimeMillis() }

    override fun onKeyEvent(event: KeyEvent): Boolean {
        if (BuildConfig.DEBUG) android.util.Log.d("AxisControl", "KEY ${event.keyCode} ${event.action} running=$running")
        if (running && event.action == KeyEvent.ACTION_DOWN && event.keyCode == KeyEvent.KEYCODE_VOLUME_DOWN && event.repeatCount == 0) {
            if (event.eventTime - volumeAt < 700) halt("Pulsaste Volumen Abajo dos veces; AXIS se detuvo.")
            volumeAt = event.eventTime
        }
        return false // the volume still changes
    }

    fun halt(why: String) {
        if (!running) return
        stopped = why
        answers.offer(false)
        hangUp()
    }

    fun clearVisualOverlay() {
        hideTouchOverlay()
        hide()
    }

    /** Freefall-inspired 1ms instant navigation without calling an LLM. */
    fun instantNavigate(direction: String): Boolean {
        val (w, h) = displaySize()
        val rect = Rect(0, 0, w, h)
        return when (direction.lowercase()) {
            "up" -> swipeVertical(rect, up = true)
            "down" -> swipeVertical(rect, up = false)
            "left" -> swipeHorizontal(rect, left = true)
            "right" -> swipeHorizontal(rect, left = false)
            else -> false
        }
    }

    private fun hangUp() = calls.toList().forEach { c -> Thread { c.disconnect() }.start() }

    /** Does the request (mode = "auto" or Freefall "guide"), off the main thread. Returns what to tell the user. */
    fun fly(request: String, routes: List<PilotRoute>, mode: String = "auto"): String {
        synchronized(this) {
            if (running) return "Ya estoy ejecutando una tarea. Pulsa STOP primero."
            running = true
            stopped = ""
        }
        val guideOnly = mode.equals("guide", ignoreCase = true)
        runCatching { wakeLock.acquire(10 * 60 * 1000L) }
        val said = try {
            drive(request, routes.toMutableList(), guideOnly)
        } catch (e: Stopped) {
            e.message!!
        } catch (_: Exception) {
            "AXIS encontró un problema y se detuvo."
        } finally {
            runCatching { if (wakeLock.isHeld) wakeLock.release() }
            running = false
        }
        show(said, null)
        main.postDelayed({ if (!running) { hide(); hideTouchOverlay() } }, if (guideOnly) 10_000L else 7_000L)
        return said
    }

    private fun drive(request: String, routes: MutableList<PilotRoute>, guideOnly: Boolean): String {
        val did = ArrayList<String>()
        var last = ""
        var same = 0
        var doubted = false
        if (!guideOnly) {
            // The app named first needs no AI to find it, and a slow one makes you wait.
            PilotRules.firstApp(request, apps().map { it.first })?.let { app ->
                show("abriendo \"$app\"", listOf("STOP"))
                did.add("open \"$app\" -> ${open(app, "")}")
                settle()
            }
        }
        val maxRounds = if (guideOnly) 3 else ROUNDS
        repeat(maxRounds) {
            show(if (guideOnly) "Analizando pantalla (Guía)" else "Observando pantalla", listOf("STOP"))
            var screen = read()
            // Android hides some private screens (passwords, payments) from apps like this one.
            if (screen.items.isEmpty() && screen.pkg != packageName)
                return if (did.isEmpty() && screen.pkg.isEmpty()) "Android no me está mostrando la pantalla. En Accesibilidad, desactiva y vuelve a activar AXIS Control."
                else "No puedo ver esta pantalla porque Android la protege como privada. Haz esta parte tú mismo."
            show(if (guideOnly) "Buscando dónde señalar" else "Pensando", listOf("STOP"))
            val prompt = if (guideOnly) PilotRules.GUIDE_PROMPT else PilotRules.PROMPT
            val reply = ask(routes, prompt, "Request: $request\n\nDone so far:\n${did.takeLast(12).joinToString("\n").ifEmpty { "(nothing yet)" }}\n\nScreen now:\n${screen.text}")
            if (BuildConfig.DEBUG) android.util.Log.d("AxisControl", "SCREEN\n${screen.text}\nREPLY\n$reply")
            var acted = false
            for (line in PilotRules.commands(reply)) {
                val step = PilotRules.parse(line) ?: continue
                check()
                if (step.cmd == "done") {
                    if (acted && !guideOnly) break
                    val missing = PilotRules.unproved(step.text, screen.text) ?: return step.text
                    if (doubted || guideOnly) return "${step.text.trimEnd('.')}. Verifica en pantalla: $missing."
                    doubted = true
                    did.add("done -> NOT accepted: the screen doesn't show $missing. Read what it shows, and do it again if it's wrong")
                    acted = true
                    break
                }
                if (guideOnly && step.cmd != "point") {
                    // Freefall Guide Mode safety: never click, type, or navigate in Guide Mode.
                    continue
                }
                if (step.cmd == "open" && did.any { it.startsWith("${line.trim()} -> $NO_APP") }) return "No encuentro ninguna app llamada ${step.text} en este teléfono."
                same = if (line.trim() + screen.text == last) same + 1 else 1
                last = line.trim() + screen.text
                if (same >= 3 && step.cmd == "open" && screen.pkg != packageName) return "${appName(screen.pkg)} está abierta, pero no pude determinar el siguiente paso."
                if (same >= 3 && did.last().endsWith(OPEN_ALREADY)) return "${step.text} ya está abierta. Dime si necesitas algo más."
                if (same >= 3) return "Intenté ${line.trim().take(40)} tres veces sin cambios y me detuve."
                val safeDisplay = if (step.cmd == "type") "escribiendo ${PilotRules.logTyped(step.text)}" else line.trim().take(60)
                show(safeDisplay, listOf("STOP"))
                val result = act(step, screen)
                val logEntry = if (step.cmd == "type") "type #${step.id} ${PilotRules.logTyped(step.text)}" else line.trim().take(120)
                did.add("$logEntry -> $result")
                acted = true
                if (step.cmd == "point") continue
                settle()
                if (step.cmd == "type" || step.cmd == "wait") continue
                val now = if (step.cmd == "click") read() else break
                if (now.pkg != screen.pkg || !PilotRules.sameControls(screen.items.map { it.label }, now.items.map { it.label })) break
                screen = now
            }
            if (!acted) return "No pude determinar el siguiente paso y me detuve."
        }
        return "Me detuve tras $maxRounds pasos. Dime si deseas continuar."
    }

    private fun check() {
        if (stopped.isNotEmpty()) throw Stopped(stopped)
        if (!getSystemService(PowerManager::class.java).isInteractive || getSystemService(KeyguardManager::class.java).isKeyguardLocked)
            throw Stopped("El teléfono se bloqueó y AXIS se detuvo.")
    }

    private fun clearNodeCache() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            runCatching { clearCache() }
        }
    }

    // -------------------------------------------------------------- reading
    /** Mid-animation a screen can read as empty, and the AI then guesses: look again first. */
    private fun read(): Screen {
        repeat(3) { attempt ->
            readOnce().let { if (it.items.isNotEmpty()) return it }
            if (attempt == 1) clearNodeCache()
            SystemClock.sleep(600)
        }
        return readOnce()
    }

    private fun readOnce(): Screen {
        check()
        val items = ArrayList<Item>()
        val out = StringBuilder()
        var front = ""
        val seen = HashSet<String>()
        val (dispW, dispH) = displaySize()
        val allWindows = windows
        // Track higher-layer windows to avoid tapping nodes hidden under keyboard/dialogs/system bars.
        val covers = allWindows.map { w -> w.layer to (if (coversBelow(w)) windowRects(w) else emptyList()) }
        val keyboardUp = allWindows.any { it.type == AccessibilityWindowInfo.TYPE_INPUT_METHOD }
        val budget = ReadBudget(SystemClock.uptimeMillis() + 2500L)

        for (w in allWindows) {
            if (w.type == AccessibilityWindowInfo.TYPE_INPUT_METHOD || w.type == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY) continue
            val root = w.root ?: continue
            val pkg = root.packageName?.toString() ?: continue
            if (w.type != AccessibilityWindowInfo.TYPE_APPLICATION && !w.isActive) continue
            guard(pkg)
            if (front.isEmpty() || w.isActive) front = pkg
            if (pkg == packageName) { out.append("(AXIS itself is in front: open the app you need)\n"); continue }
            out.append("App: ${appName(pkg)}")
            if (keyboardUp) out.append(" [keyboard open]")
            out.append('\n')
            val above = covers.filter { it.first > w.layer }.flatMap { it.second }
            walk(root, pkg, above, dispW, dispH, budget, items, out, seen)
        }
        if (out.isEmpty()) out.append("(this screen shows me no buttons or text)")
        return Screen(front, PilotRules.listed(out.toString()).take(9000), items)
    }

    private fun coversBelow(w: AccessibilityWindowInfo): Boolean = when (w.type) {
        AccessibilityWindowInfo.TYPE_APPLICATION,
        AccessibilityWindowInfo.TYPE_INPUT_METHOD,
        AccessibilityWindowInfo.TYPE_SYSTEM,
        AccessibilityWindowInfo.TYPE_SPLIT_SCREEN_DIVIDER,
        -> true
        else -> false
    }

    private fun windowRects(w: AccessibilityWindowInfo): List<PilotGeometry.Box> {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val region = Region()
            w.getRegionInScreen(region)
            val out = ArrayList<PilotGeometry.Box>()
            val it = RegionIterator(region)
            val r = Rect()
            while (it.next(r)) out.add(PilotGeometry.Box(r.left, r.top, r.right, r.bottom))
            return out
        }
        val r = Rect()
        w.getBoundsInScreen(r)
        return listOf(PilotGeometry.Box(r.left, r.top, r.right, r.bottom))
    }

    @Suppress("DEPRECATION")
    private fun walk(
        n: AccessibilityNodeInfo,
        pkg: String,
        above: List<PilotGeometry.Box>,
        dispW: Int,
        dispH: Int,
        budget: ReadBudget,
        items: MutableList<Item>,
        out: StringBuilder,
        seen: MutableSet<String>,
    ) {
        if (!n.isVisibleToUser || items.size >= 120 || budget.spend()) return
        val rect = Rect().also { n.getBoundsInScreen(it) }
        val box = PilotGeometry.Box(rect.left, rect.top, rect.right, rect.bottom)
        val clipped = box.clippedTo(dispW, dispH)
        val visible = if (above.isNotEmpty() && !clipped.isEmpty) PilotGeometry.visiblePart(clipped, above) else clipped
        val covered = !clipped.isEmpty && visible == null
        val tapBox = visible ?: clipped

        val own = own(n)
        val use = n.isClickable || n.isLongClickable || n.isEditable || n.isCheckable || n.rangeInfo != null
        if (!covered && (use || n.isScrollable)) {
            val label = own.ifEmpty { if (use) inside(n) else "" }
            val kind = when {
                n.isEditable -> "field"
                n.rangeInfo != null -> "slider"
                n.isCheckable -> "switch"
                n.isClickable || n.isLongClickable -> "button"
                else -> "scroll area"
            }
            items.add(Item(n, label, pkg, tapBox))
            out.append("#${items.size} $kind \"${PilotRules.redact(label.ifEmpty { codeName(n) })}\"")
            if (n.isPassword) out.append(" (password: only the user may fill this)")
            else if (n.isEditable && !n.text.isNullOrEmpty() && !n.isShowingHintText) out.append(" = \"${PilotRules.redact(n.text.toString().take(200))}\"")
            n.rangeInfo?.let { ri -> out.append(" (${ri.current.toInt()}/${ri.max.toInt()})") }
            if (n.isCheckable) out.append(if (n.isChecked) " on" else " off")
            if (n.isSelected) out.append(" selected")
            if (!n.isEnabled) out.append(" greyed out")
            if (n.isScrollable) {
                val acts = n.actionList
                val moreDown = acts.any { it.id == AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_DOWN.id || it.id == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD }
                val moreUp = acts.any { it.id == AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_UP.id || it.id == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD }
                if (moreDown || moreUp) out.append(" [${listOfNotNull("more below".takeIf { moreDown }, "more above".takeIf { moreUp }).joinToString(", ")}]")
            }
            out.append('\n')
            seen.add(label)
        } else if (!covered && own.isNotEmpty() && seen.none { own in it }) {
            out.append("text \"${PilotRules.redact(own)}\"\n")
        }
        for (i in 0 until n.childCount) {
            if (budget.truncated) break
            n.getChild(i)?.let { walk(it, pkg, above, dispW, dispH, budget, items, out, seen) }
        }
    }

    private fun own(n: AccessibilityNodeInfo): String {
        val hint = if (Build.VERSION.SDK_INT >= 26) n.hintText else null
        val words = if (n.isEditable) n.contentDescription ?: hint ?: n.text?.takeIf { n.isShowingHintText } else n.contentDescription?.takeIf { it.isNotBlank() } ?: n.text
        return words?.toString()?.replace(Regex("\\s+"), " ")?.trim()?.take(120) ?: ""
    }

    /** A row's words sit in its children. */
    private fun inside(n: AccessibilityNodeInfo, depth: Int = 0): String {
        if (depth > 4) return ""
        val parts = ArrayList<String>()
        for (i in 0 until n.childCount) {
            val c = n.getChild(i) ?: continue
            if (c.isVisibleToUser && !c.isPassword) (own(c).ifEmpty { inside(c, depth + 1) }).takeIf { it.isNotEmpty() }?.let { parts.add(it) }
        }
        return parts.joinToString(", ").take(160)
    }

    private fun codeName(n: AccessibilityNodeInfo) = n.viewIdResourceName?.substringAfterLast('/') ?: ""

    private fun appName(pkg: String) = try { packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString() } catch (_: Exception) { pkg }

    private fun guard(pkg: String) {
        if (PilotRules.blocked(pkg, appName(pkg)))
            throw Stopped("I stay out of money, password and permission screens. Please do that part yourself.")
    }

    /** Performs Android global system actions (screenshot, lock, quick_settings, recents, power_dialog, notifications, home, back). */
    fun doGlobalAction(action: String): Boolean {
        val code = when (action.lowercase()) {
            "back" -> GLOBAL_ACTION_BACK
            "home" -> GLOBAL_ACTION_HOME
            "recents" -> GLOBAL_ACTION_RECENTS
            "notifications" -> GLOBAL_ACTION_NOTIFICATIONS
            "quick_settings" -> GLOBAL_ACTION_QUICK_SETTINGS
            "power_dialog" -> GLOBAL_ACTION_POWER_DIALOG
            "lock" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) GLOBAL_ACTION_LOCK_SCREEN else return false
            "screenshot" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) GLOBAL_ACTION_TAKE_SCREENSHOT else return false
            else -> return false
        }
        return performGlobalAction(code)
    }

    /** Captures a safe redacted text snapshot of the current foreground screen for the Personal Agent. */
    fun snapshotScreen(): String = try {
        readOnce().text
    } catch (e: Stopped) {
        e.message ?: "Private screen."
    } catch (_: Exception) {
        "(could not read screen)"
    }

    /**
     * Captures a live downscaled JPEG screenshot via AccessibilityService.takeScreenshot (API 30+),
     * hiding Ultron's overlay briefly and handling the 350ms platform rate-limit interval (from OpenPhoneUse).
     */
    fun captureScreenshotBase64(maxDim: Int = 1024): String? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return null
        // Freefall Password & Banking Blackout: never capture or send frames while a password manager or banking app is visible.
        val privateVisible = runCatching {
            windows.any { w ->
                val pkg = w.root?.packageName?.toString() ?: return@any false
                PilotRules.blocked(pkg, appName(pkg))
            }
        }.getOrDefault(false)
        if (privateVisible) return null
        val elapsed = SystemClock.uptimeMillis() - lastShotAt
        if (elapsed in 0..345L) SystemClock.sleep(350L - elapsed)
        val wasVisible = bar?.visibility == View.VISIBLE
        if (wasVisible) main.post { bar?.visibility = View.INVISIBLE }
        SystemClock.sleep(60)
        return try {
            val done = SynchronousQueue<String>()
            takeScreenshot(
                Display.DEFAULT_DISPLAY,
                shotExec,
                object : TakeScreenshotCallback {
                    override fun onSuccess(result: ScreenshotResult) {
                        lastShotAt = SystemClock.uptimeMillis()
                        val buf = result.hardwareBuffer
                        val encoded = try {
                            val hw = Bitmap.wrapHardwareBuffer(buf, result.colorSpace)
                            val copy = hw?.copy(Bitmap.Config.ARGB_8888, false)
                            hw?.recycle()
                            if (copy != null) {
                                val scale = minOf(1f, maxDim.toFloat() / maxOf(copy.width, copy.height).toFloat())
                                val bmp = if (scale < 0.99f) {
                                    Bitmap.createScaledBitmap(copy, (copy.width * scale).toInt().coerceAtLeast(1), (copy.height * scale).toInt().coerceAtLeast(1), true)
                                } else copy
                                val baos = ByteArrayOutputStream()
                                bmp.compress(Bitmap.CompressFormat.JPEG, 72, baos)
                                if (bmp !== copy) bmp.recycle()
                                copy.recycle()
                                Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
                            } else ""
                        } catch (_: Throwable) {
                            ""
                        } finally {
                            buf.close()
                        }
                        done.offer(encoded, 2, TimeUnit.SECONDS)
                    }

                    override fun onFailure(errorCode: Int) {
                        done.offer("", 2, TimeUnit.SECONDS)
                    }
                },
            )
            done.poll(3, TimeUnit.SECONDS)?.takeIf { it.isNotEmpty() }
        } catch (_: Throwable) {
            null
        } finally {
            if (wasVisible) main.post { bar?.visibility = View.VISIBLE }
        }
    }

    // --------------------------------------------------------------- acting
    private fun act(s: PilotRules.Step, screen: Screen): String {
        val item = if (s.cmd == "click" || s.cmd == "long_click" || s.cmd == "point") {
            val (at, problem) = PilotRules.pick(screen.items.map { PilotRules.redact(it.label.ifEmpty { codeName(it.node) }) }, s.id, s.text)
            screen.items[at ?: return problem]
        } else s.id?.let { screen.items.getOrNull(it - 1) ?: return "there is no #$it" }
        if (item != null && (!item.node.refresh() || !item.node.isVisibleToUser)) {
            clearNodeCache()
            return "#${s.id} is gone, look again"
        }
        if (item != null) guard(item.pkg)
        return when (s.cmd) {
            "open" -> open(s.text, screen.pkg)
            "open_uri" -> openUri(s.text)
            "point" -> {
                val target = item!!
                val label = PilotRules.redact(target.label.ifEmpty { s.text.ifEmpty { "Aquí" } }).take(36)
                showGuide(target.tapBox, label)
                "pointed at \"$label\""
            }
            "click" -> {
                val n = item!!.node
                if (n.isPassword) return "that is a password box: only the user may touch it"
                val label = own(n).ifEmpty { inside(n) }
                val drafted = screen.items.any { it.node.isEditable && it.node.refresh() && !it.node.isShowingHintText && !it.node.text.isNullOrBlank() && !PilotRules.enterIsSafe(it.label, codeName(it.node)) }
                if (!n.isEditable && PilotRules.risky(label, codeName(n), drafted) && !yes("¿Tocar \"${label.ifEmpty { "botón sin nombre" }}\" en ${appName(item.pkg)}?"))
                    throw Stopped("Entendido, no lo hice.")
                val already = if (n.isSelected) OPEN_ALREADY else ""
                if (n.refresh() && (press(n, item.tapBox, long = false) || tap(item.tapBox, long = false))) "tapped \"${PilotRules.redact(label)}\"$already" else "the tap didn't work"
            }
            "long_click" -> {
                val n = item!!.node
                if (n.isPassword) return "that is a password box: only the user may touch it"
                val label = own(n).ifEmpty { inside(n) }
                if (PilotRules.risky(label, codeName(n)) && !yes("Long-press \"${label.ifEmpty { "a button with no name" }}\" in ${appName(item.pkg)}?"))
                    throw Stopped("Okay, I didn't do it.")
                if (n.refresh() && (press(n, item.tapBox, long = true) || tap(item.tapBox, long = true))) "long-pressed \"${PilotRules.redact(label)}\"" else "long-press didn't work"
            }
            "type" -> typeInto(item!!, s.text, s.id)
            "press" -> when (s.text) {
                "enter" -> enter()
                else -> if (doGlobalAction(s.text)) "ok" else "that didn't work"
            }
            "swipe" -> {
                val r = Rect().also { item?.node?.getBoundsInScreen(it) }
                val (w, h) = displaySize()
                if (r.isEmpty) r.set(0, 0, w, h)
                if (swipeHorizontal(r, s.text == "left")) { settle(); "ok" } else "swipe didn't work"
            }
            "pinch" -> {
                val (w, h) = displaySize()
                val box = item?.tapBox ?: PilotGeometry.Box(0, 0, w, h)
                if (pinchAt(box.centerX, box.centerY, zoomIn = s.text == "out")) { settle(); "ok" } else "pinch didn't work"
            }
            "scroll" -> {
                val target = item?.node ?: screen.items.map { it.node }.filter { it.isScrollable }.maxByOrNull { val r = Rect(); it.getBoundsInScreen(r); r.width() * r.height() }
                val way = (if (s.text == "up") AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_UP else AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_DOWN).id
                if (target != null && target.actionList.any { it.id == way } && target.performAction(way)) {
                    if (target.className?.contains("WebView") == true) repeat(2) { SystemClock.sleep(150); target.performAction(way) }
                    settle()
                    if (readOnce().text != screen.text) return "ok"
                }
                val r = Rect().also { target?.getBoundsInScreen(it) }
                val (w, h) = displaySize()
                if (r.isEmpty) r.set(0, 0, w, h)
                if (swipeVertical(r, s.text == "up")) { settle(); if (readOnce().text != screen.text) return "ok" }
                if (target == null) "nothing scrolls here" else "it doesn't scroll further"
            }
            else -> { SystemClock.sleep(s.text.toLong()); "ok" }
        }
    }

    /** Robust typing with tap-to-focus fallback for placeholder search bars (adapted from OpenPhoneUse). */
    private fun typeInto(item: Item, text: String, id: Int?): String {
        val n = item.node
        if (n.isPassword) throw Stopped("That's a password box. Please fill it in yourself.")
        if (!PilotRules.typable(text)) throw Stopped("That looks like a card number. Please type it yourself.")
        if (!n.isEditable) return "#$id is not a field"
        val args = Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text) }
        n.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        if (n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) {
            SystemClock.sleep(120)
            if (n.refresh() && !n.isShowingHintText && !n.text.isNullOrEmpty()) return "ok"
        }
        // Fallback: tap the field so expanding search bars (YouTube, Settings, Chrome) open their real editor.
        if (tap(item.tapBox, long = false)) {
            SystemClock.sleep(280)
            val focused = findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
            if (focused != null && focused.refresh() && focused.isEditable && !focused.isPassword) {
                guard(focused.packageName?.toString() ?: "")
                if (focused.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) return "ok"
            }
        }
        return "typing didn't work"
    }

    private fun enter(): String {
        val f = findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: return "no field is selected"
        guard(f.packageName?.toString() ?: "")
        if (f.isPassword) throw Stopped("That's a password box. Please finish it yourself.")
        if (!PilotRules.enterIsSafe(own(f), codeName(f)) && !yes("Press Enter in ${appName(f.packageName.toString())}? It may send this."))
            throw Stopped("Okay, I didn't send it.")
        return if (f.refresh() && f.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)) "ok" else "Enter didn't work"
    }

    /** Walks up to 3 parent nodes to find an enabled clickable/long-clickable container (from OpenPhoneUse). */
    private fun press(n: AccessibilityNodeInfo, box: PilotGeometry.Box, long: Boolean): Boolean {
        val action = if (long) AccessibilityNodeInfo.ACTION_LONG_CLICK else AccessibilityNodeInfo.ACTION_CLICK
        var cur: AccessibilityNodeInfo? = n
        for (depth in 0..3) {
            val node = cur ?: return false
            if (node.isEnabled && node.isVisibleToUser && (if (long) node.isLongClickable else node.isClickable)) {
                showTouch(box.centerX.toFloat(), box.centerY.toFloat(), null, null, long)
                return node.performAction(action)
            }
            cur = node.parent
        }
        return false
    }

    private fun tap(box: PilotGeometry.Box, long: Boolean): Boolean {
        if (box.isEmpty) return false
        val x = box.centerX.toFloat()
        val y = box.centerY.toFloat()
        showTouch(x, y, null, null, long)
        return gesture(Path().apply { moveTo(x, y) }, if (long) 600L else 60L)
    }

    /** Vertical swipe protected by EdgeGuard against HyperOS status bar & home pill strips. */
    private fun swipeVertical(r: Rect, up: Boolean): Boolean {
        val (from, to) = if (up) 0.3f to 0.7f else 0.7f to 0.3f
        val raw = PilotGeometry.Stroke(
            r.centerX(),
            (r.top + r.height() * from).toInt(),
            r.centerX(),
            (r.top + r.height() * to).toInt(),
        )
        val g = guardStroke(raw)
        showTouch(g.x1.toFloat(), g.y1.toFloat(), g.x2.toFloat(), g.y2.toFloat(), false)
        return gesture(Path().apply { moveTo(g.x1.toFloat(), g.y1.toFloat()); lineTo(g.x2.toFloat(), g.y2.toFloat()) }, 650L)
    }

    /** Horizontal swipe protected by EdgeGuard against HyperOS side Back-gesture strips. */
    private fun swipeHorizontal(r: Rect, left: Boolean): Boolean {
        val (from, to) = if (left) 0.80f to 0.20f else 0.20f to 0.80f
        val raw = PilotGeometry.Stroke(
            (r.left + r.width() * from).toInt(),
            r.centerY(),
            (r.left + r.width() * to).toInt(),
            r.centerY(),
        )
        val g = guardStroke(raw)
        showTouch(g.x1.toFloat(), g.y1.toFloat(), g.x2.toFloat(), g.y2.toFloat(), false)
        return gesture(Path().apply { moveTo(g.x1.toFloat(), g.y1.toFloat()); lineTo(g.x2.toFloat(), g.y2.toFloat()) }, 450L)
    }

    /** Two-finger pinch zoom protected by EdgeGuard. */
    private fun pinchAt(x: Int, y: Int, zoomIn: Boolean): Boolean {
        val (w, h, side, top, bottom) = edgeMargins()
        val (a, b) = PilotGeometry.pinchStrokes(x, y, zoomIn, w, h, side, top, bottom)
        val pa = Path().apply { moveTo(a.x1.toFloat(), a.y1.toFloat()); lineTo(a.x2.toFloat(), a.y2.toFloat()) }
        val pb = Path().apply { moveTo(b.x1.toFloat(), b.y1.toFloat()); lineTo(b.x2.toFloat(), b.y2.toFloat()) }
        showTouch(a.x1.toFloat(), a.y1.toFloat(), a.x2.toFloat(), a.y2.toFloat(), false)
        val done = SynchronousQueue<Boolean>()
        val g = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(pa, 0, 420L))
            .addStroke(GestureDescription.StrokeDescription(pb, 0, 420L))
            .build()
        return dispatchGesture(g, object : GestureResultCallback() {
            override fun onCompleted(d: GestureDescription?) { done.offer(true, 1, TimeUnit.SECONDS) }
            override fun onCancelled(d: GestureDescription?) { done.offer(false, 1, TimeUnit.SECONDS) }
        }, null) && done.poll(2, TimeUnit.SECONDS) == true
    }

    private data class Margins(val w: Int, val h: Int, val side: Int, val top: Int, val bottom: Int)

    private fun displaySize(): Pair<Int, Int> {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val b = getSystemService(WindowManager::class.java).currentWindowMetrics.bounds
            return b.width() to b.height()
        }
        val dm = resources.displayMetrics
        return dm.widthPixels to dm.heightPixels
    }

    private fun edgeMargins(): Margins {
        val d = resources.displayMetrics.density
        fun dp(v: Int) = (v * d).toInt()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val m = getSystemService(WindowManager::class.java).currentWindowMetrics
            val insets = m.windowInsets.getInsets(WindowInsets.Type.systemGestures())
            return Margins(
                m.bounds.width(),
                m.bounds.height(),
                side = maxOf(insets.left, insets.right, dp(40)),
                top = maxOf(insets.top, dp(48)),
                bottom = maxOf(insets.bottom, dp(56)),
            )
        }
        val dm = resources.displayMetrics
        return Margins(dm.widthPixels, dm.heightPixels, dp(40), dp(48), dp(56))
    }

    private fun guardStroke(s: PilotGeometry.Stroke): PilotGeometry.Stroke {
        val m = edgeMargins()
        return PilotGeometry.keepOffEdges(s, m.w, m.h, m.side, m.top, m.bottom)
    }

    private fun gesture(path: Path, ms: Long): Boolean {
        val done = SynchronousQueue<Boolean>()
        val g = GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(path, 0, ms)).build()
        return dispatchGesture(g, object : GestureResultCallback() {
            override fun onCompleted(d: GestureDescription?) { done.offer(true, 1, TimeUnit.SECONDS) }
            override fun onCancelled(d: GestureDescription?) { done.offer(false, 1, TimeUnit.SECONDS) }
        }, null) && done.poll(2, TimeUnit.SECONDS) == true
    }

    private fun apps() = packageManager.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0).map { it.loadLabel(packageManager).toString() to it.activityInfo.packageName }

    /** Opens a safe Settings action (with CLEAR_TASK) or URI guarded by OpenUriPolicy. */
    private fun openUri(uri: String): String {
        val clean = uri.trim()
        PilotGeometry.uriRefusal(clean, packageName)?.let { return it }
        val intent = try {
            when {
                SETTINGS_ACTION.matches(clean) -> Intent(clean)
                clean.startsWith("intent:") -> Intent.parseUri(clean, Intent.URI_INTENT_SCHEME).apply { selector = null; clipData = null }
                else -> Intent(Intent.ACTION_VIEW, Uri.parse(clean))
            }
        } catch (_: Exception) {
            return "invalid uri"
        }
        if (intent.component?.packageName == packageName || intent.`package` == packageName) return "cannot open own screen"
        intent.flags = PilotGeometry.launchFlagsForAction(intent.action)
        val before = SystemClock.uptimeMillis()
        try { startActivity(intent) } catch (_: Exception) { return "could not open $clean" }
        while (lastEvent < before && SystemClock.uptimeMillis() - before < 3000) SystemClock.sleep(50)
        SystemClock.sleep(450)
        return "ok"
    }

    private fun open(name: String, front: String): String {
        val site = Regex("""^(https?://)?([\w-]+(\.[\w-]+)+(/\S*)?)$""").find(name.trim())
        val intent = if (site != null) Intent(Intent.ACTION_VIEW, Uri.parse("https://" + site.groupValues[2])) else {
            val apps = apps()
            val want = name.trim().lowercase()
            val (label, pkg) = apps.firstOrNull { it.first.lowercase() == want } ?: apps.filter { want in it.first.lowercase() || it.first.lowercase() in want }.maxByOrNull { it.first.length }
                ?: return "$NO_APP \"$name\" on this phone"
            if (PilotRules.blocked(pkg, label)) throw Stopped("I stay out of money, password and permission apps. Please open $label yourself.")
            if (pkg == front) return "$label is already open and in front: go on from this screen, don't open it again"
            packageManager.getLaunchIntentForPackage(pkg) ?: return "$label can't be opened"
        }
        val before = SystemClock.uptimeMillis()
        try { startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { return "it didn't open" }
        while (lastEvent < before && SystemClock.uptimeMillis() - before < 4000) SystemClock.sleep(50)
        SystemClock.sleep(600)
        return "ok"
    }

    /** Waits until the screen has been quiet for a moment, 3 seconds at most. */
    private fun settle() {
        val t = SystemClock.uptimeMillis()
        SystemClock.sleep(250)
        while (SystemClock.uptimeMillis() - lastEvent < 350 && SystemClock.uptimeMillis() - t < 3000) SystemClock.sleep(50)
        check()
    }

    // --------------------------------------------------------------- asking
    private fun ask(routes: MutableList<PilotRoute>, systemPrompt: String, user: String): String {
        refused = 0
        val said = PilotRules.quickest(routes, 6_000, { check(); SystemClock.sleep(2_000) }) { r ->
            check()
            var c: HttpURLConnection? = null
            try {
                c = URL(r.url).openConnection() as HttpURLConnection
                calls.add(c)
                c.instanceFollowRedirects = false
                c.connectTimeout = 8_000
                c.readTimeout = 25_000
                c.requestMethod = "POST"
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.setRequestProperty("Authorization", "Bearer ${r.key}")
                val messages = JSONArray().put(JSONObject().put("role", "system").put("content", systemPrompt)).put(JSONObject().put("role", "user").put("content", user))
                val body = JSONObject(r.body.toString()).put("messages", messages).put("stream", false)
                c.outputStream.use { it.write(body.toString().toByteArray()) }
                if (c.responseCode != 200) { refused = c.responseCode; return@quickest null }
                val text = JSONObject(c.inputStream.bufferedReader().readText()).getJSONArray("choices").getJSONObject(0).getJSONObject("message").optString("content")
                val plain = text.replace(Regex("(?s)<think>.*?</think>"), "").trim()
                if (plain.isNotEmpty() && plain != "null") return@quickest plain
            } catch (_: Exception) {
                // this one is busy or away: the next one answers
            } finally {
                c?.let { calls.remove(it); it.disconnect() }
            }
            null
        }
        hangUp()
        check()
        return said ?: throw Stopped(PilotRules.silent(refused))
    }

    /** Freefall-inspired floating confirmation pill. No answer in 30 seconds means cancel. */
    private fun yes(question: String): Boolean {
        show(question, listOf("Cancelar", "Ejecutar"))
        val ok = answers.poll(30, TimeUnit.SECONDS) == true
        check()
        return ok
    }

    // ------------------------------------------------- visual touch & guide overlay
    private fun ensureTouchOverlay(): TouchMarkView? {
        touchOverlay?.let { return it }
        val manager = getSystemService(WindowManager::class.java)
        return TouchMarkView(this).also { v ->
            val p = WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT,
            )
            try {
                manager.addView(v, p)
                touchOverlay = v
            } catch (_: Exception) {
                return null
            }
        }
    }

    private fun showTouch(x: Float, y: Float, x2: Float?, y2: Float?, long: Boolean) = main.post {
        ensureTouchOverlay()?.pulse(x, y, x2, y2, long)
    }

    /** Freefall Guide Mode: highlights target control with pulsing ring, arrow, and label without touching it. */
    private fun showGuide(box: PilotGeometry.Box, label: String) = main.post {
        if (box.isEmpty) return@post
        ensureTouchOverlay()?.guide(box, label)
    }

    private fun hideTouchOverlay() = main.post {
        touchOverlay?.let { try { getSystemService(WindowManager::class.java).removeView(it) } catch (_: Exception) {} }
        touchOverlay = null
    }

    private class TouchMarkView(ctx: android.content.Context) : View(ctx) {
        private var x1 = -1f
        private var y1 = -1f
        private var x2: Float? = null
        private var y2: Float? = null
        private var guideBox: PilotGeometry.Box? = null
        private var guideLabel: String = ""
        private var startedAt = 0L
        private var durationMs = 600L
        private val d = resources.displayMetrics.density
        private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 3.5f * d; color = Color.parseColor("#FF3A3A") }
        private val corePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL; color = Color.WHITE }
        private val trailPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 8f * d; strokeCap = Paint.Cap.ROUND; color = Color.parseColor("#FF3A3A") }
        private val guideStroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 3.5f * d; color = Color.parseColor("#3EE6FF") }
        private val guideFill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL; color = Color.parseColor("#2A3EE6FF") }
        private val pillBg = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL; color = Color.parseColor("#EE101820") }
        private val pillText = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; textSize = 13.5f * d; isFakeBoldText = true }

        fun pulse(ax: Float, ay: Float, bx: Float?, by: Float?, long: Boolean) {
            guideBox = null
            x1 = ax; y1 = ay; x2 = bx; y2 = by
            startedAt = SystemClock.uptimeMillis()
            durationMs = if (long) 850L else 580L
            invalidate()
        }

        fun guide(box: PilotGeometry.Box, label: String) {
            guideBox = box
            guideLabel = "AXIS · $label"
            x1 = box.centerX.toFloat()
            y1 = box.centerY.toFloat()
            x2 = null; y2 = null
            startedAt = SystemClock.uptimeMillis()
            durationMs = 9_500L
            invalidate()
        }

        override fun onDraw(canvas: Canvas) {
            if (startedAt == 0L) return
            val elapsed = SystemClock.uptimeMillis() - startedAt
            val p = (elapsed.toFloat() / durationMs).coerceIn(0f, 1f)
            if (p >= 1f) { startedAt = 0L; guideBox = null; return }

            val gb = guideBox
            if (gb != null) {
                val fade = if (p > 0.85f) ((1f - p) / 0.15f).coerceIn(0f, 1f) else 1f
                val pulse = (kotlin.math.sin(elapsed / 220.0) * 0.5 + 0.5).toFloat()
                val pad = (6f + 6f * pulse) * d
                guideFill.alpha = (46 * fade).toInt()
                guideStroke.alpha = (235 * fade).toInt()
                canvas.drawRoundRect(gb.left - pad, gb.top - pad, gb.right + pad, gb.bottom + pad, 16f * d, 16f * d, guideFill)
                canvas.drawRoundRect(gb.left - pad, gb.top - pad, gb.right + pad, gb.bottom + pad, 16f * d, 16f * d, guideStroke)
                // Pointer line & floating label pill above (or below if near top)
                val above = gb.top > 110f * d
                val pillY = if (above) gb.top - 42f * d else gb.bottom + 46f * d
                val tw = pillText.measureText(guideLabel)
                val pw = tw + 26f * d
                val cx = gb.centerX.toFloat().coerceIn(pw / 2f + 12f * d, width - pw / 2f - 12f * d)
                val ph = 32f * d
                pillBg.alpha = (235 * fade).toInt()
                pillText.alpha = (255 * fade).toInt()
                canvas.drawLine(cx, if (above) pillY + ph / 2f else pillY - ph / 2f, gb.centerX.toFloat(), if (above) gb.top - pad else gb.bottom + pad, guideStroke)
                canvas.drawRoundRect(cx - pw / 2f, pillY - ph / 2f, cx + pw / 2f, pillY + ph / 2f, 16f * d, 16f * d, pillBg)
                canvas.drawRoundRect(cx - pw / 2f, pillY - ph / 2f, cx + pw / 2f, pillY + ph / 2f, 16f * d, 16f * d, guideStroke)
                canvas.drawText(guideLabel, cx - tw / 2f, pillY + 5f * d, pillText)
                postInvalidateOnAnimation()
                return
            }

            val alpha = ((1f - p) * 230).toInt().coerceIn(0, 255)
            val bx = x2; val by = y2
            if (bx != null && by != null) {
                val headX = x1 + (bx - x1) * minOf(1f, p * 1.4f)
                val headY = y1 + (by - y1) * minOf(1f, p * 1.4f)
                trailPaint.alpha = (alpha * 0.65f).toInt()
                canvas.drawLine(x1, y1, headX, headY, trailPaint)
                corePaint.alpha = alpha
                ringPaint.alpha = alpha
                canvas.drawCircle(headX, headY, 10f * d, corePaint)
                canvas.drawCircle(headX, headY, 10f * d, ringPaint)
            } else {
                corePaint.alpha = alpha
                ringPaint.alpha = alpha
                canvas.drawCircle(x1, y1, (12f - 5f * p) * d, corePaint)
                canvas.drawCircle(x1, y1, (12f + 24f * p) * d, ringPaint)
            }
            postInvalidateOnAnimation()
        }
    }

    // -------------------------------------------------------------- the bar
    @SuppressLint("SetTextI18n")
    private fun show(text: String, buttons: List<String>?) = main.post {
        val d = resources.displayMetrics.density
        fun px(v: Int) = (v * d).toInt()
        val manager = getSystemService(WindowManager::class.java)
        val topInset = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            manager.currentWindowMetrics.windowInsets.getInsets(WindowInsets.Type.statusBars() or WindowInsets.Type.displayCutout()).top
        } else px(36)
        val box = bar ?: LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(px(16), px(8), px(8), px(8))
            background = GradientDrawable().apply { setColor(Color.parseColor("#F0170808")); cornerRadius = 24 * d; setStroke(px(1), Color.parseColor("#FF3A3A")) }
            filterTouchesWhenObscured = true
            val p = WindowManager.LayoutParams(resources.displayMetrics.widthPixels - px(24), WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, PixelFormat.TRANSLUCENT)
            p.gravity = Gravity.TOP
            p.y = maxOf(topInset + px(8), px(44))
            try { manager.addView(this, p) } catch (_: Exception) { return@post }
            bar = this
        }
        box.removeAllViews()
        box.addView(TextView(this).apply { this.text = "AXIS: $text"; setTextColor(Color.WHITE); textSize = 14f; maxLines = 4 }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        for (b in buttons ?: emptyList()) box.addView(Button(this).apply {
            this.text = b
            isAllCaps = false
            filterTouchesWhenObscured = true
            setOnClickListener {
                if (b == "STOP") halt("Pulsaste STOP; AXIS se detuvo.")
                else answers.offer(b == "Ejecutar" || b == "Yes")
            }
        })
    }

    private fun hide() {
        bar?.let { try { getSystemService(WindowManager::class.java).removeView(it) } catch (_: Exception) {} }
        bar = null
    }

    companion object {
        const val ROUNDS = 25
        private const val NO_APP = "no app called"
        private const val OPEN_ALREADY = ", which was already selected: if that is all the request asked for, say done"
        private val SETTINGS_ACTION = Regex("""^android\.settings\.[A-Z0-9_]+$""")
        @Volatile var on: PilotService? = null
    }
}

