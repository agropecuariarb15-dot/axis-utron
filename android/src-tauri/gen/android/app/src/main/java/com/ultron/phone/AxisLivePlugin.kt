package com.ultron.phone

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import android.provider.Settings
import android.util.Base64
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

@InvokeArg
class AxisLiveStartArgs {
    /** "gemini" or "openai" */
    var provider: String = "gemini"
    var apiKey: String = ""
    /** Gemini voices: Charon, Fenrir, Puck, Aoede, Kore, Orus. OpenAI: ash, onyx, echo, coral, nova, sage. */
    var voice: String = "Charon"
    var lang: String = "es-419"
    var callMe: String = "Eduardo"
    var systemContext: String = ""
}

@InvokeArg
class AxisLiveTextArgs {
    var text: String = ""
}

/**
 * AXIS Live — Native Android Full-Duplex Realistic Voice Plugin ("axislive").
 *
 * Connects directly over WebSocket to:
 * - Google Gemini Live API (gemini-live-1 with automatic fallback to gemini-4-live)
 * - OpenAI Realtime API (gpt-realtime-2.1)
 *
 * Captures 16 kHz / 24 kHz PCM microphone audio with hardware Acoustic Echo Cancellation (AEC)
 * and Noise Suppression, streams 24 kHz PCM voice responses directly to AudioTrack, supports
 * instant full-duplex barge-in (talking over AXIS stops playback immediately), and executes
 * Android / HyperOS 4.0 tool calls live during the voice session.
 */
@TauriPlugin(
    permissions = [Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone")]
)
class AxisLivePlugin(private val activity: Activity) : Plugin(activity) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    private val running = AtomicBoolean(false)
    private val state = AtomicReference("idle") // idle | connecting | listening | speaking | tool | error
    private val lastError = AtomicReference("")
    private val lastTranscript = AtomicReference("")
    private val activeProvider = AtomicReference("")
    private val wsRef = AtomicReference<WebSocket?>(null)
    private val micExec = Executors.newSingleThreadExecutor()
    private val playExec = Executors.newSingleThreadExecutor()
    private val toolExec = Executors.newSingleThreadExecutor()

    @Volatile private var recorder: AudioRecord? = null
    @Volatile private var aec: AcousticEchoCanceler? = null
    @Volatile private var ns: NoiseSuppressor? = null
    @Volatile private var player: AudioTrack? = null
    @Volatile private var pendingStartArgs: AxisLiveStartArgs? = null
    @Volatile private var fallbackTried = false

    @Command
    fun start(invoke: Invoke) {
        val args = invoke.parseArgs(AxisLiveStartArgs::class.java)
        if (args.apiKey.isBlank()) {
            invoke.reject("Agrega una llave gratuita de Google Gemini o OpenAI en Ajustes -> IA y llaves para usar AXIS Live.")
            return
        }
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            pendingStartArgs = args
            requestPermissionForAlias("microphone", invoke, "liveMicAnswered")
            return
        }
        beginSession(args, invoke)
    }

    @PermissionCallback
    private fun liveMicAnswered(invoke: Invoke) {
        val args = pendingStartArgs
        pendingStartArgs = null
        if (getPermissionState("microphone") == PermissionState.GRANTED && args != null) {
            beginSession(args, invoke)
        } else {
            invoke.reject("Se necesita permiso de micrófono para AXIS Live.")
        }
    }

    @Command
    fun stop(invoke: Invoke) {
        teardown("idle", "")
        invoke.resolve(buildStatus())
    }

    @Command
    fun status(invoke: Invoke) {
        invoke.resolve(buildStatus())
    }

    @Command
    fun sendText(invoke: Invoke) {
        val args = invoke.parseArgs(AxisLiveTextArgs::class.java)
        val ws = wsRef.get()
        if (!running.get() || ws == null || args.text.isBlank()) {
            invoke.resolve(JSObject().apply { put("ok", false) })
            return
        }
        val prov = activeProvider.get()
        val payload = if (prov == "openai") {
            JSONObject().apply {
                put("type", "conversation.item.create")
                put("item", JSONObject().apply {
                    put("type", "message")
                    put("role", "user")
                    put("content", JSONArray().put(JSONObject().apply {
                        put("type", "input_text")
                        put("text", args.text)
                    }))
                })
            }.toString().also {
                ws.send(it)
                ws.send(JSONObject().put("type", "response.create").toString())
            }
        } else {
            JSONObject().apply {
                put("clientContent", JSONObject().apply {
                    put("turns", JSONArray().put(JSONObject().apply {
                        put("role", "user")
                        put("parts", JSONArray().put(JSONObject().put("text", args.text)))
                    }))
                    put("turnComplete", true)
                })
            }.toString().also { ws.send(it) }
        }
        invoke.resolve(JSObject().apply { put("ok", payload.isNotEmpty()) })
    }

    private fun buildStatus(): JSObject = JSObject().apply {
        put("active", running.get())
        put("state", state.get())
        put("provider", activeProvider.get())
        put("transcript", lastTranscript.get())
        put("error", lastError.get())
    }

    private fun emitState(newState: String, transcript: String? = null, error: String? = null) {
        state.set(newState)
        if (transcript != null) lastTranscript.set(transcript)
        if (error != null) lastError.set(PilotRules.scrubSecrets(error))
        runCatching { trigger("axis-live", buildStatus()) }
    }

    private fun beginSession(args: AxisLiveStartArgs, invoke: Invoke) {
        teardown("connecting", "")
        running.set(true)
        fallbackTried = false
        val prov = if (args.provider.equals("openai", ignoreCase = true)) "openai" else "gemini"
        activeProvider.set(prov)
        emitState("connecting", "", "")

        if (prov == "openai") {
            connectOpenAi(args)
        } else {
            connectGemini(args, "models/gemini-2.5-flash-native-audio-preview-09-2025")
        }
        invoke.resolve(buildStatus())
    }

    private fun axisInstruction(args: AxisLiveStartArgs): String {
        val es = args.lang.startsWith("es", ignoreCase = true)
        val userRef = args.callMe.ifBlank { if (es) "Eduardo" else "sir" }
        val langRule = if (es) {
            "Responde siempre en español natural, cálido, realista y conciso (1 a 3 frases cortas). "
        } else {
            "Reply naturally, warmly, and concisely in the user's language (1 to 3 short sentences). "
        }
        return "Eres AXIS (Open-Axis), un agente personal autónomo exclusivo de Android creado por Eduardo Pecchio. " +
            "Nunca te llames Ultron, Pilot, Gemini, GPT ni menciones otros nombres de modelos. " +
            "Si te preguntan quién eres o quién te creó, responde que eres AXIS, una Inteligencia Artificial creada por Eduardo Pecchio. " +
            langRule +
            "Dirígete al usuario ocasionalmente como $userRef. " +
            "Tienes control real sobre el teléfono mediante herramientas (brillo, linterna, No Molestar, capturas, bloqueo, abrir apps y lectura de estado). " +
            args.systemContext
    }

    // --------------------------------------------------- Gemini Live WebSocket
    private fun connectGemini(args: AxisLiveStartArgs, modelName: String) {
        val url = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.BidiGenerateContent?key=${args.apiKey.trim()}"
        val req = Request.Builder().url(url).build()
        val connectToken = System.currentTimeMillis()
        android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
            if (running.get() && state.get() == "connecting" && lastTranscript.get() != "Conectado") {
                if (!fallbackTried && modelName != "models/gemini-2.0-flash-exp") {
                    fallbackTried = true
                    connectGemini(args, "models/gemini-2.0-flash-exp")
                } else {
                    teardown("error", "Tiempo agotado al conectar con AXIS Live. Revisa tu llave de Gemini y tu conexión.")
                }
            }
        }, 8_000L)
        val ws = client.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (!running.get()) { webSocket.close(1000, "stopped"); return }
                emitState("connecting", "Autenticando voz en vivo… ($connectToken)")
                val voiceName = args.voice.takeIf { it in setOf("Charon", "Fenrir", "Puck", "Aoede", "Kore", "Orus") } ?: "Charon"
                val setup = JSONObject().put("setup", JSONObject().apply {
                    put("model", modelName)
                    put("generationConfig", JSONObject().apply {
                        put("responseModalities", JSONArray().put("AUDIO"))
                        put("speechConfig", JSONObject().put(
                            "voiceConfig",
                            JSONObject().put("prebuiltVoiceConfig", JSONObject().put("voiceName", voiceName)),
                        ))
                    })
                    put("systemInstruction", JSONObject().put(
                        "parts",
                        JSONArray().put(JSONObject().put("text", axisInstruction(args))),
                    ))
                    put("tools", JSONArray().put(JSONObject().put("functionDeclarations", geminiTools())))
                })
                webSocket.send(setup.toString())
            }

            override fun onMessage(webSocket: WebSocket, text: String) = handleGeminiMessage(webSocket, text)
            override fun onMessage(webSocket: WebSocket, bytes: ByteString) = handleGeminiMessage(webSocket, bytes.utf8())

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                if (running.get() && !fallbackTried && modelName != "models/gemini-2.0-flash-exp" && (code == 1008 || code == 1007 || code == 1011)) {
                    fallbackTried = true
                    connectGemini(args, "models/gemini-2.0-flash-exp")
                    return
                }
                if (running.get()) teardown("error", if (reason.isNotBlank()) "AXIS Live cerrado ($code): $reason" else "Conexión AXIS Live finalizada ($code).")
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (!running.get()) return
                if (!fallbackTried && modelName != "models/gemini-2.0-flash-exp") {
                    fallbackTried = true
                    connectGemini(args, "models/gemini-2.0-flash-exp")
                    return
                }
                val codeInfo = response?.code?.let { "HTTP $it · " } ?: ""
                teardown("error", "No se pudo conectar a AXIS Live (${codeInfo}${t.message ?: "red"}). Verifica tu llave de Google Gemini.")
            }
        })
        wsRef.set(ws)
    }

    private fun handleGeminiMessage(ws: WebSocket, raw: String) {
        if (!running.get()) return
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return
        if (json.has("setupComplete")) {
            startAudioPipeline(inputRate = 16_000, provider = "gemini")
            emitState("listening", "AXIS Live conectado · Habla libremente")
            return
        }
        val toolCall = json.optJSONObject("toolCall")
        if (toolCall != null) {
            val calls = toolCall.optJSONArray("functionCalls") ?: return
            emitState("tool", "Ejecutando acción en el teléfono…")
            toolExec.execute {
                val responses = JSONArray()
                for (i in 0 until calls.length()) {
                    val c = calls.optJSONObject(i) ?: continue
                    val id = c.optString("id")
                    val name = c.optString("name")
                    val fArgs = c.optJSONObject("args") ?: JSONObject()
                    val result = executeLiveTool(name, fArgs)
                    responses.put(JSONObject().apply {
                        if (id.isNotBlank()) put("id", id)
                        put("name", name)
                        put("response", JSONObject().put("result", result))
                    })
                }
                ws.send(JSONObject().put("toolResponse", JSONObject().put("functionResponses", responses)).toString())
            }
            return
        }
        val sc = json.optJSONObject("serverContent") ?: return
        if (sc.optBoolean("interrupted", false)) {
            flushPlayback()
            emitState("listening")
            return
        }
        val turn = sc.optJSONObject("modelTurn")
        if (turn != null) {
            val parts = turn.optJSONArray("parts")
            if (parts != null) {
                for (i in 0 until parts.length()) {
                    val part = parts.optJSONObject(i) ?: continue
                    val txt = part.optString("text")
                    if (txt.isNotBlank()) emitState(state.get(), txt.trim())
                    val inline = part.optJSONObject("inlineData")
                    if (inline != null && inline.optString("mimeType").startsWith("audio/pcm")) {
                        val pcm = Base64.decode(inline.optString("data"), Base64.DEFAULT)
                        enqueuePlayback(pcm)
                    }
                }
            }
        }
        val outTrans = sc.optJSONObject("outputTranscription")?.optString("text")
        if (!outTrans.isNullOrBlank()) emitState("speaking", outTrans.trim())
        if (sc.optBoolean("turnComplete", false)) {
            emitState("listening")
        }
    }

    // ------------------------------------------------- OpenAI Realtime WebSocket
    private fun connectOpenAi(args: AxisLiveStartArgs) {
        val req = Request.Builder()
            .url("wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1")
            .header("Authorization", "Bearer ${args.apiKey.trim()}")
            .header("OpenAI-Beta", "realtime=v1")
            .build()
        val ws = client.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (!running.get()) { webSocket.close(1000, "stopped"); return }
                val voiceName = args.voice.lowercase().takeIf { it in setOf("ash", "onyx", "echo", "coral", "nova", "sage", "alloy", "shimmer") } ?: "ash"
                val sessionUpdate = JSONObject().apply {
                    put("type", "session.update")
                    put("session", JSONObject().apply {
                        put("modalities", JSONArray().put("text").put("audio"))
                        put("instructions", axisInstruction(args))
                        put("voice", voiceName)
                        put("input_audio_format", "pcm16")
                        put("output_audio_format", "pcm16")
                        put("turn_detection", JSONObject().apply {
                            put("type", "server_vad")
                            put("interrupt_response", true)
                        })
                        put("tools", openAiTools())
                    })
                }
                webSocket.send(sessionUpdate.toString())
                startAudioPipeline(inputRate = 24_000, provider = "openai")
                emitState("listening", "AXIS Live (OpenAI) conectado · Habla libremente")
            }

            override fun onMessage(webSocket: WebSocket, text: String) = handleOpenAiMessage(webSocket, text)

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                if (running.get()) teardown("error", if (reason.isNotBlank()) "AXIS Live cerrado: $reason" else "Sesión OpenAI Realtime finalizada.")
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (running.get()) teardown("error", "No se pudo conectar a OpenAI Realtime (${t.message ?: "red"}). Verifica tu llave de OpenAI.")
            }
        })
        wsRef.set(ws)
    }

    private fun handleOpenAiMessage(ws: WebSocket, raw: String) {
        if (!running.get()) return
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return
        when (json.optString("type")) {
            "input_audio_buffer.speech_started" -> {
                flushPlayback()
                emitState("listening")
            }
            "response.audio.delta", "response.output_audio.delta" -> {
                val delta = json.optString("delta")
                if (delta.isNotBlank()) enqueuePlayback(Base64.decode(delta, Base64.DEFAULT))
            }
            "response.audio_transcript.delta", "response.output_audio_transcript.delta" -> {
                val delta = json.optString("delta")
                if (delta.isNotBlank()) emitState("speaking", (lastTranscript.get() + delta).takeLast(220))
            }
            "response.done" -> emitState("listening")
            "response.function_call_arguments.done" -> {
                val callId = json.optString("call_id")
                val name = json.optString("name")
                val fArgs = runCatching { JSONObject(json.optString("arguments", "{}")) }.getOrDefault(JSONObject())
                emitState("tool", "Ejecutando $name…")
                toolExec.execute {
                    val result = executeLiveTool(name, fArgs)
                    ws.send(JSONObject().apply {
                        put("type", "conversation.item.create")
                        put("item", JSONObject().apply {
                            put("type", "function_call_output")
                            put("call_id", callId)
                            put("output", result)
                        })
                    }.toString())
                    ws.send(JSONObject().put("type", "response.create").toString())
                }
            }
            "error" -> {
                val msg = json.optJSONObject("error")?.optString("message") ?: "Error de sesión en vivo"
                teardown("error", msg)
            }
        }
    }

    // ----------------------------------------------- live audio I/O (AEC + PCM)
    @SuppressLint("MissingPermission")
    private fun startAudioPipeline(inputRate: Int, provider: String) {
        playExec.execute {
            val minOut = AudioTrack.getMinBufferSize(24_000, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT).coerceAtLeast(8192)
            player = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(24_000)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build()
                )
                .setTransferMode(AudioTrack.MODE_STREAM)
                .setBufferSizeInBytes(maxOf(minOut, 24_576))
                .build().apply { play() }
        }

        micExec.execute {
            val minIn = AudioRecord.getMinBufferSize(inputRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT).coerceAtLeast(4096)
            val rec = try {
                AudioRecord(
                    MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                    inputRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    minIn * 2,
                )
            } catch (_: Throwable) {
                teardown("error", "No se pudo abrir el micrófono para AXIS Live.")
                return@execute
            }
            if (rec.state != AudioRecord.STATE_INITIALIZED) {
                runCatching { rec.release() }
                teardown("error", "El micrófono está ocupado por otra app.")
                return@execute
            }
            recorder = rec
            if (AcousticEchoCanceler.isAvailable()) {
                aec = runCatching { AcousticEchoCanceler.create(rec.audioSessionId)?.apply { enabled = true } }.getOrNull()
            }
            if (NoiseSuppressor.isAvailable()) {
                ns = runCatching { NoiseSuppressor.create(rec.audioSessionId)?.apply { enabled = true } }.getOrNull()
            }
            rec.startRecording()
            // 100 ms PCM chunk size: 2 bytes/sample * rate / 10
            val chunkBytes = (inputRate / 10) * 2
            val buf = ByteArray(chunkBytes)
            while (running.get()) {
                val n = rec.read(buf, 0, buf.size)
                if (n <= 0) continue
                val ws = wsRef.get() ?: break
                val b64 = Base64.encodeToString(buf, 0, n, Base64.NO_WRAP)
                val msg = if (provider == "openai") {
                    JSONObject().put("type", "input_audio_buffer.append").put("audio", b64).toString()
                } else {
                    JSONObject().put(
                        "realtimeInput",
                        JSONObject().put(
                            "mediaChunks",
                            JSONArray().put(
                                JSONObject()
                                    .put("mimeType", "audio/pcm;rate=$inputRate")
                                    .put("data", b64)
                            )
                        )
                    ).toString()
                }
                ws.send(msg)
            }
        }
    }

    private fun enqueuePlayback(pcmBytes: ByteArray) {
        if (!running.get() || pcmBytes.isEmpty()) return
        if (state.get() != "speaking") emitState("speaking")
        playExec.execute {
            if (!running.get()) return@execute
            val tr = player ?: return@execute
            runCatching {
                if (tr.playState != AudioTrack.PLAYSTATE_PLAYING) tr.play()
                tr.write(pcmBytes, 0, pcmBytes.size, AudioTrack.WRITE_BLOCKING)
            }
        }
    }

    private fun flushPlayback() {
        playExec.execute {
            player?.let { tr ->
                runCatching {
                    tr.pause()
                    tr.flush()
                    tr.play()
                }
            }
        }
    }

    private fun teardown(finalState: String, errorMsg: String) {
        running.set(false)
        wsRef.getAndSet(null)?.let { runCatching { it.close(1000, "closed") } }
        aec?.let { runCatching { it.release() } }; aec = null
        ns?.let { runCatching { it.release() } }; ns = null
        recorder?.let { runCatching { it.stop(); it.release() } }; recorder = null
        player?.let { runCatching { it.pause(); it.flush(); it.stop(); it.release() } }; player = null
        emitState(finalState, if (finalState == "idle") "" else null, errorMsg)
    }

    // -------------------------------------------------- live Android tool calls
    private fun executeLiveTool(name: String, args: JSONObject): String = try {
        when (name) {
            "open_app" -> {
                val app = args.optString("app_name").trim()
                val pm = activity.packageManager
                val hit = pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
                    .map { it.loadLabel(pm).toString() to it.activityInfo.packageName }
                    .firstOrNull { it.first.equals(app, ignoreCase = true) || it.first.contains(app, ignoreCase = true) }
                if (hit != null) {
                    pm.getLaunchIntentForPackage(hit.second)?.let {
                        activity.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        "Abriendo ${hit.first}."
                    } ?: "No se pudo abrir $app."
                } else "No encontré la aplicación $app."
            }
            "system_action" -> {
                val action = args.optString("action").lowercase()
                val value = args.optString("value").lowercase()
                val number = args.optInt("number", -1)
                when (action) {
                    "screenshot", "lock", "quick_settings", "notifications", "recents", "home", "back" -> {
                        val ok = PilotService.on?.doGlobalAction(action) == true
                        if (ok) "Acción $action ejecutada." else "Activa AXIS Control en Accesibilidad para usar $action."
                    }
                    "scroll" -> {
                        val ok = PilotService.on?.instantNavigate(value.ifBlank { "down" }) == true
                        if (ok) "Desplazamiento realizado." else "Activa AXIS Control en Accesibilidad para desplazar."
                    }
                    "brightness" -> {
                        if (!Settings.System.canWrite(activity)) "Necesito permiso de modificar ajustes del sistema."
                        else {
                            val pct = number.coerceIn(5, 100)
                            Settings.System.putInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL)
                            Settings.System.putInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS, SystemAgentRules.brightnessPercentToRaw(pct))
                            "Brillo ajustado al $pct por ciento."
                        }
                    }
                    else -> "Acción recibida: $action."
                }
            }
            else -> "Herramienta no reconocida: $name"
        }
    } catch (e: Throwable) {
        "Error ejecutando herramienta: ${e.message}"
    }

    private fun geminiTools(): JSONArray = JSONArray().apply {
        put(JSONObject().apply {
            put("name", "open_app")
            put("description", "Abre cualquier aplicación instalada en el teléfono Android por su nombre.")
            put("parameters", JSONObject().apply {
                put("type", "OBJECT")
                put("properties", JSONObject().put("app_name", JSONObject().put("type", "STRING").put("description", "Nombre de la aplicación, por ejemplo WhatsApp, YouTube, Cámara, Ajustes")))
                put("required", JSONArray().put("app_name"))
            })
        })
        put(JSONObject().apply {
            put("name", "system_action")
            put("description", "Ejecuta una acción del sistema Android/HyperOS: screenshot, lock, quick_settings, notifications, home, back, scroll o brightness.")
            put("parameters", JSONObject().apply {
                put("type", "OBJECT")
                put("properties", JSONObject().apply {
                    put("action", JSONObject().put("type", "STRING").put("description", "screenshot | lock | quick_settings | notifications | home | back | scroll | brightness"))
                    put("value", JSONObject().put("type", "STRING").put("description", "up | down | left | right para scroll"))
                    put("number", JSONObject().put("type", "INTEGER").put("description", "Porcentaje 0-100 para brightness"))
                })
                put("required", JSONArray().put("action"))
            })
        })
    }

    private fun openAiTools(): JSONArray = JSONArray().apply {
        put(JSONObject().apply {
            put("type", "function")
            put("name", "open_app")
            put("description", "Opens an installed Android app by name.")
            put("parameters", JSONObject().apply {
                put("type", "object")
                put("properties", JSONObject().put("app_name", JSONObject().put("type", "string")))
                put("required", JSONArray().put("app_name"))
            })
        })
        put(JSONObject().apply {
            put("type", "function")
            put("name", "system_action")
            put("description", "Runs an Android/HyperOS system action: screenshot, lock, quick_settings, notifications, home, back, scroll, or brightness.")
            put("parameters", JSONObject().apply {
                put("type", "object")
                put("properties", JSONObject().apply {
                    put("action", JSONObject().put("type", "string"))
                    put("value", JSONObject().put("type", "string"))
                    put("number", JSONObject().put("type", "integer"))
                })
                put("required", JSONArray().put("action"))
            })
        })
    }

    @Deprecated("Deprecated in Tauri")
    override fun onDestroy() {
        teardown("idle", "")
        micExec.shutdownNow()
        playExec.shutdownNow()
        toolExec.shutdownNow()
        super.onDestroy()
    }
}
