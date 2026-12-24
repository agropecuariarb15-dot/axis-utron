package com.ultron.phone

import android.Manifest
import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognitionService
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.util.Base64
import android.webkit.WebView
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
import com.google.zxing.BinaryBitmap
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

@InvokeArg
class ListenArgs {
    var lang: String = "es-419"
}

@InvokeArg
class SpeakArgs {
    var text: String = ""
    var lang: String = "es-419"
    var male: Boolean = true
    var rate: Float = 1f
    /** 0 = clean/natural, 1.0 = signature deep metallic Ultron DSP, 1.6 = heavy Ultron metallic mask. */
    var ultronFx: Float = 1f
    /** "ultron" | "axis_studio" | "clean" */
    var dspMode: String = "ultron"
    /** Explicit installed Android/Google neural voice name, or "" for auto-best. */
    var voiceName: String = ""
    /** Explicit pitch override (0 = auto by profile). */
    var pitch: Float = 0f
    /** Optional OpenAI API key for direct 24kHz PCM neural AI TTS streaming (with automatic native fallback). */
    var openAiKey: String = ""
    /** Optional OpenAI neural voice ID: onyx, ash, echo, nova, coral, sage, alloy, shimmer. */
    var openAiVoice: String = ""
}

@InvokeArg
class QrArgs {
    var gray: String = "" // base64, one brightness byte per pixel
    var width: Int = 0
}

/**
 * Axis Utron's native ears and modern AI voice engine on Android/HyperOS 4.0:
 * - listen: OpenPhoneUse-grade explicit SpeechRecognizer engine chain that NEVER binds our own
 *   UltronStubRecognitionService, normalizes HyperOS locales, captures live partial results, and
 *   automatically falls back to Android 12+ On-Device offline speech recognition on ERROR_NETWORK (2).
 * - speak: Modern AI Voice Library with native sentence-level streaming flow:
 *   1) Optional direct OpenAI 24kHz PCM neural streaming (with optional Ultron metallic DSP)
 *   2) Installed Android/Google HD Neural voices + Ultron metallic DSP (UltronVoiceFx) or
 *      Axis Studio Warmth DSP (modern natural AI vocal polish) or ultra-low-latency direct TTS.
 * - listVoices: enumerates high-quality installed Android/Google neural voices for the voice library.
 * - stop: halts SpeechRecognizer, TTS synthesis, and AudioTrack playback instantly.
 * - qr: decodes a QR code from a camera frame.
 */
@TauriPlugin(
    permissions = [Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone")]
)
class VoicePlugin(private val activity: Activity) : Plugin(activity) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private var recognizer: SpeechRecognizer? = null
    private var activeEngine: SpeechEngineChoice? = null
    private var pending: Invoke? = null
    private var lastPartial: String = ""
    private var engineChain: List<SpeechEngineChoice> = emptyList()
    private var engineIndex = 0

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private val chosen = ConcurrentHashMap<String, Voice>()
    private val broken = ConcurrentHashMap.newKeySet<String>()
    private val sentences = ConcurrentHashMap<String, Pair<SpeakArgs, Voice?>>()
    private val synthLatches = ConcurrentHashMap<String, Pair<CountDownLatch, BooleanArray>>()
    @Volatile private var using: Voice? = null
    @Volatile private var onlineAgain = 0L
    private val speaking = ConcurrentHashMap<String, Invoke>()
    private val audioExec = Executors.newSingleThreadExecutor()
    private val playGen = AtomicLong(0L)
    @Volatile private var activeTrack: AudioTrack? = null

    override fun load(webView: WebView) {
        tts = TextToSpeech(activity) { status ->
            ttsReady = status == TextToSpeech.SUCCESS
            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(id: String) {}
                override fun onDone(id: String) {
                    val latch = synthLatches.remove(id)
                    if (latch != null) {
                        latch.second[0] = true
                        latch.first.countDown()
                    } else {
                        finish(id)
                    }
                }
                @Deprecated("Deprecated in Java")
                override fun onError(id: String) {
                    val latch = synthLatches.remove(id)
                    if (latch != null) {
                        latch.second[0] = false
                        latch.first.countDown()
                    } else {
                        failed(id)
                    }
                }
                override fun onStop(id: String, interrupted: Boolean) {
                    val latch = synthLatches.remove(id)
                    if (latch != null) {
                        latch.second[0] = false
                        latch.first.countDown()
                    } else {
                        finish(id)
                    }
                }
            })
        }
    }

    // ------------------------------------------------------------- microphone
    @Command
    fun listen(invoke: Invoke) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", invoke, "micAnswered")
            return
        }
        startListening(invoke)
    }

    @PermissionCallback
    private fun micAnswered(invoke: Invoke) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) startListening(invoke)
        else invoke.reject("Permite el acceso al micrófono para hablar con Axis.")
    }

    private fun detectEngineChain(): List<SpeechEngineChoice> {
        val services = runCatching {
            activity.packageManager.queryIntentServices(Intent(RecognitionService.SERVICE_INTERFACE), 0)
                .mapNotNull { it.serviceInfo?.let { s -> s.packageName to s.name } }
        }.getOrDefault(emptyList())
        val onDevice = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            runCatching { SpeechRecognizer.isOnDeviceRecognitionAvailable(activity) }.getOrDefault(false)
        return VoiceRules.buildEngineChain(services, activity.packageName, onDevice)
    }

    private fun releaseRecognizer() {
        recognizer?.let { r ->
            runCatching { r.cancel() }
            runCatching { r.destroy() }
        }
        recognizer = null
        activeEngine = null
    }

    private fun createRecognizer(choice: SpeechEngineChoice): SpeechRecognizer? {
        if (recognizer != null && activeEngine == choice) return recognizer
        releaseRecognizer()
        val created = try {
            when (choice) {
                is SpeechEngineChoice.Service -> SpeechRecognizer.createSpeechRecognizer(
                    activity,
                    ComponentName(choice.packageName, choice.className),
                )
                SpeechEngineChoice.OnDevice -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    SpeechRecognizer.createOnDeviceSpeechRecognizer(activity)
                } else null
                SpeechEngineChoice.Default -> if (SpeechRecognizer.isRecognitionAvailable(activity)) {
                    SpeechRecognizer.createSpeechRecognizer(activity)
                } else null
            }
        } catch (_: Throwable) {
            null
        }
        recognizer = created
        activeEngine = if (created != null) choice else null
        return created
    }

    private fun startListening(invoke: Invoke) {
        val args = invoke.parseArgs(ListenArgs::class.java)
        activity.runOnUiThread {
            if (pending != null) {
                runCatching { recognizer?.cancel() }
                answer(pending, "")
            }
            pending = invoke
            lastPartial = ""
            engineChain = detectEngineChain()
            engineIndex = 0
            begin(invoke, args.lang)
        }
    }

    private fun answer(invoke: Invoke?, text: String) {
        if (invoke == null || pending !== invoke) return
        pending = null
        lastPartial = ""
        val out = JSObject()
        out.put("text", text.trim())
        invoke.resolve(out)
    }

    private fun fail(invoke: Invoke, error: Int, lang: String) {
        if (pending !== invoke) return
        pending = null
        lastPartial = ""
        invoke.reject(VoiceRules.friendlyErrorMessage(error, lang))
    }

    private fun begin(invoke: Invoke, rawLang: String) {
        if (pending !== invoke) return
        val choice = engineChain.getOrNull(engineIndex)
        if (choice == null) {
            fail(invoke, SpeechRecognizer.ERROR_NETWORK, rawLang)
            return
        }
        val r = createRecognizer(choice)
        if (r == null) {
            engineIndex++
            if (engineIndex < engineChain.size) {
                begin(invoke, rawLang)
            } else {
                fail(invoke, SpeechRecognizer.ERROR_CLIENT, rawLang)
            }
            return
        }

        val speechLang = VoiceRules.normalizeSpeechLocale(rawLang)
        r.setRecognitionListener(object : RecognitionListener {
            override fun onResults(results: Bundle) {
                val text = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    ?.firstOrNull { it.isNotBlank() }
                    ?: lastPartial
                answer(invoke, text)
            }

            override fun onPartialResults(partialResults: Bundle?) {
                val part = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    ?.firstOrNull { it.isNotBlank() }
                if (!part.isNullOrBlank()) lastPartial = part.trim()
            }

            override fun onError(error: Int) {
                if (pending !== invoke || recognizer !== r) return
                // If the recognizer already captured clear partial words before a network/timeout blip, deliver them!
                if (lastPartial.isNotBlank()) {
                    answer(invoke, lastPartial)
                    return
                }
                when {
                    error == SpeechRecognizer.ERROR_NO_MATCH ||
                        error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ||
                        error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> answer(invoke, "")

                    VoiceRules.shouldFallbackOnError(error) && engineIndex + 1 < engineChain.size -> {
                        releaseRecognizer()
                        engineIndex++
                        mainHandler.postDelayed({ begin(invoke, rawLang) }, 220L)
                    }

                    else -> {
                        if (error == SpeechRecognizer.ERROR_SERVER_DISCONNECTED || error == SpeechRecognizer.ERROR_NETWORK) {
                            releaseRecognizer()
                        }
                        fail(invoke, error, rawLang)
                    }
                }
            }

            override fun onReadyForSpeech(params: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })

        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, speechLang)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, speechLang)
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, activity.packageName)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
            if (choice is SpeechEngineChoice.Service && choice.preferOffline) {
                putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            }
        }
        try {
            r.startListening(intent)
        } catch (_: Throwable) {
            releaseRecognizer()
            engineIndex++
            if (engineIndex < engineChain.size) {
                mainHandler.postDelayed({ begin(invoke, rawLang) }, 200L)
            } else {
                fail(invoke, SpeechRecognizer.ERROR_CLIENT, rawLang)
            }
        }
    }

    // --------------------------------------------------- modern voice library
    @Command
    fun listVoices(invoke: Invoke) {
        val t = tts
        val arr = JSArray()
        if (t != null && ttsReady) {
            val all = runCatching { t.voices.orEmpty().filterNotNull() }.getOrDefault(emptyList())
                .filter { v ->
                    val lang = v.locale?.language?.lowercase().orEmpty()
                    val installed = TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in v.features.orEmpty()
                    lang in setOf("es", "en", "pt", "hi") && (installed || v.isNetworkConnectionRequired)
                }
                .sortedWith(
                    compareByDescending<Voice> { it.quality }
                        .thenBy { it.isNetworkConnectionRequired }
                        .thenBy { it.locale.toLanguageTag() }
                        .thenBy { it.name }
                )
                .take(40)

            for (v in all) {
                val gender = when (VoiceRules.isMale(v.name)) {
                    true -> "male"
                    false -> "female"
                    null -> "neutral"
                }
                val code = Regex("-x-([a-z]{3})").find(v.name.lowercase())?.groupValues?.get(1)?.uppercase()
                val tag = v.locale.toLanguageTag()
                val qualityLbl = when {
                    v.quality >= Voice.QUALITY_VERY_HIGH -> "HD+"
                    v.quality >= Voice.QUALITY_HIGH -> "HD"
                    else -> "Std"
                }
                val pretty = buildString {
                    append(v.locale.getDisplayLanguage(Locale.forLanguageTag("es")).replaceFirstChar { it.uppercase() })
                    if (v.locale.country.isNotBlank()) append(" (${v.locale.country})")
                    if (code != null) append(" · $code")
                    append(" · $qualityLbl")
                    if (v.isNetworkConnectionRequired) append(" · Cloud")
                }
                arr.put(JSObject().apply {
                    put("name", v.name)
                    put("locale", tag)
                    put("label", pretty)
                    put("gender", gender)
                    put("quality", v.quality)
                    put("network", v.isNetworkConnectionRequired)
                })
            }
        }
        invoke.resolve(JSObject().apply {
            put("ready", ttsReady)
            put("voices", arr)
        })
    }

    /** Picks explicit neural voice or best locale+sex voice, with profile-tuned pitch. */
    private fun choose(t: TextToSpeech, args: SpeakArgs, ultronDeep: Boolean) {
        val want = Locale.forLanguageTag(args.lang)
        val explicit = args.voiceName.trim()
        if (explicit.isNotEmpty()) {
            val match = runCatching { t.voices.orEmpty().filterNotNull().firstOrNull { it.name == explicit } }.getOrNull()
            if (match != null && t.setVoice(match) == TextToSpeech.SUCCESS) {
                using = match
                val sex = VoiceRules.isMale(match.name)
                val pitch = when {
                    args.pitch > 0.2f -> args.pitch.coerceIn(0.55f, 1.45f)
                    ultronDeep -> if (sex == true) 0.78f else 0.66f
                    else -> 1.0f
                }
                t.setPitch(pitch)
                return
            }
        }

        val locale = if (t.setLanguage(want) >= TextToSpeech.LANG_AVAILABLE) {
            want
        } else if (want.language.equals("es", ignoreCase = true)) {
            val esFallback = Locale("es", "US")
            if (t.setLanguage(esFallback) >= TextToSpeech.LANG_AVAILABLE) esFallback else Locale.US.also { t.language = it }
        } else {
            Locale.US.also { t.language = it }
        }
        val wantMale = if (ultronDeep) true else args.male
        val key = "$locale $wantMale"
        val voice = chosen[key] ?: find(t, locale, wantMale)?.also { if (!it.isNetworkConnectionRequired) chosen[key] = it }
        using = voice?.takeIf { t.setVoice(it) == TextToSpeech.SUCCESS }
        val sex = if (using != null) wantMale else runCatching { t.voice?.name }.getOrNull()?.let { VoiceRules.isMale(it) }
        val pitch = when {
            args.pitch > 0.2f -> args.pitch.coerceIn(0.55f, 1.45f)
            ultronDeep -> if (sex == true) 0.78f else 0.64f
            else -> if (sex == args.male) 1f else if (args.male) 0.78f else 1.16f
        }
        t.setPitch(pitch)
    }

    private fun find(t: TextToSpeech, locale: Locale, male: Boolean): Voice? {
        val all = runCatching { t.voices.orEmpty().filterNotNull() }.getOrDefault(emptyList())
            .filter { it.name !in broken && (!it.isNetworkConnectionRequired || System.currentTimeMillis() > onlineAgain) }
        val best = VoiceRules.pick(all.map {
            VoiceInfo(it.name, iso(it.locale), land(it.locale), it.quality, it.isNetworkConnectionRequired,
                TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features.orEmpty())
        }, iso(locale), land(locale), male)
        return all.firstOrNull { it.name == best?.name }
    }

    private fun sayClean(id: String, args: SpeakArgs, ultronDeepFallback: Boolean = false) {
        val t = tts ?: return finish(id)
        synchronized(speaking) {
            choose(t, args, ultronDeep = ultronDeepFallback)
            val rate = if (ultronDeepFallback) (args.rate * 0.94f).coerceIn(0.55f, 1.8f) else args.rate.coerceIn(0.5f, 2f)
            t.setSpeechRate(rate)
            sentences[id] = args to using
            if (t.speak(args.text, TextToSpeech.QUEUE_ADD, null, id) != TextToSpeech.SUCCESS) failed(id)
        }
    }

    /**
     * Synthesizes via native Android/Google Neural TTS into WAV, applies either:
     * - Ultron metallic DSP ("ultron"), or
     * - Axis Studio Warmth ("axis_studio") for modern natural AI vocal quality,
     * then streams to AudioTrack. Falls back transparently to direct TTS if needed.
     */
    private fun sayProcessed(id: String, args: SpeakArgs, gen: Long, mode: String) {
        val t = tts ?: return finish(id)
        val wavFile = File(activity.cacheDir, "axis_tts_$id.wav")
        val ultronDeep = mode == "ultron"
        try {
            if (playGen.get() != gen) return finish(id)
            val latch = CountDownLatch(1)
            val okFlag = booleanArrayOf(false)
            synthLatches[id] = latch to okFlag

            val started = synchronized(speaking) {
                choose(t, args, ultronDeep = ultronDeep)
                val rate = if (ultronDeep) (args.rate * 0.94f).coerceIn(0.55f, 1.8f) else args.rate.coerceIn(0.6f, 1.9f)
                t.setSpeechRate(rate)
                t.synthesizeToFile(args.text, Bundle(), wavFile, id) == TextToSpeech.SUCCESS
            }
            if (!started) {
                synthLatches.remove(id)
                sayClean(id, args, ultronDeepFallback = ultronDeep)
                return
            }

            val completed = latch.await(15, TimeUnit.SECONDS) && okFlag[0]
            synthLatches.remove(id)
            if (playGen.get() != gen) return finish(id)

            if (!completed || !wavFile.exists() || wavFile.length() < 44L) {
                sayClean(id, args, ultronDeepFallback = ultronDeep)
                return
            }

            val processed = UltronVoiceFx.processWavWithMode(wavFile.readBytes(), mode, args.ultronFx)
            if (processed == null || processed.samples.isEmpty()) {
                sayClean(id, args, ultronDeepFallback = ultronDeep)
                return
            }

            playPcm(processed, gen)
            finish(id)
        } catch (_: Throwable) {
            if (playGen.get() == gen) sayClean(id, args, ultronDeepFallback = ultronDeep) else finish(id)
        } finally {
            runCatching { wavFile.delete() }
        }
    }

    /**
     * Native AI streaming voice via OpenAI Neural TTS (24kHz 16-bit PCM).
     * When ultronFx > 0.05 in ultron mode, passes the neural studio PCM through UltronVoiceFx;
     * otherwise streams live PCM directly into AudioTrack as bytes arrive!
     * Returns true if played successfully, false to trigger seamless offline Android Neural fallback.
     */
    private fun tryOpenAiNeural(args: SpeakArgs, gen: Long): Boolean {
        val key = args.openAiKey.trim()
        val voice = args.openAiVoice.trim().lowercase()
        if (key.isEmpty() || voice.isEmpty()) return false
        var conn: HttpURLConnection? = null
        return try {
            if (playGen.get() != gen) return true
            conn = (URL("https://api.openai.com/v1/audio/speech").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 5000
                readTimeout = 15000
                doOutput = true
                setRequestProperty("Authorization", "Bearer $key")
                setRequestProperty("Content-Type", "application/json")
            }
            val payload = JSONObject().apply {
                put("model", "gpt-4o-mini-tts")
                put("voice", voice)
                put("input", args.text.take(1200))
                put("response_format", "pcm")
                put("speed", args.rate.coerceIn(0.6f, 1.8f).toDouble())
            }
            conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            if (conn.responseCode !in 200..299) return false

            val applyUltron = args.dspMode.equals("ultron", ignoreCase = true) && args.ultronFx > 0.05f
            if (applyUltron) {
                val raw = conn.inputStream.use { inp ->
                    val baos = ByteArrayOutputStream()
                    val buf = ByteArray(8192)
                    while (playGen.get() == gen) {
                        val n = inp.read(buf)
                        if (n <= 0) break
                        baos.write(buf, 0, n)
                    }
                    baos.toByteArray()
                }
                if (playGen.get() != gen) return true
                val frames = raw.size / 2
                if (frames <= 0) return false
                val floats = FloatArray(frames) { i ->
                    val lo = raw[i * 2].toInt() and 0xFF
                    val hi = raw[i * 2 + 1].toInt()
                    ((hi shl 8) or lo) / 32768f
                }
                val fx = UltronVoiceFx.applyFx(floats, 24_000, args.ultronFx)
                val pcm = ShortArray(fx.size) { i -> (fx[i].coerceIn(-1f, 1f) * 32767f).toInt().toShort() }
                playPcm(UltronVoiceFx.PcmAudio(24_000, pcm), gen)
                true
            } else {
                // Direct low-latency 24kHz mono PCM streaming right into AudioTrack!
                val sampleRate = 24_000
                val minBuf = AudioTrack.getMinBufferSize(
                    sampleRate,
                    AudioFormat.CHANNEL_OUT_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                ).coerceAtLeast(4096)
                val track = buildAudioTrack(sampleRate, maxOf(minBuf, 16_384))
                activeTrack = track
                try {
                    track.play()
                    val buf = ByteArray(4096)
                    var wroteAny = false
                    conn.inputStream.use { inp ->
                        while (playGen.get() == gen) {
                            val n = inp.read(buf)
                            if (n <= 0) break
                            val even = n and 1.inv()
                            if (even > 0) {
                                track.write(buf, 0, even, AudioTrack.WRITE_BLOCKING)
                                wroteAny = true
                            }
                        }
                    }
                    if (wroteAny && playGen.get() == gen) Thread.sleep(160L)
                    wroteAny
                } finally {
                    if (activeTrack === track) activeTrack = null
                    runCatching { track.stop() }
                    runCatching { track.release() }
                }
            }
        } catch (_: Throwable) {
            false
        } finally {
            runCatching { conn?.disconnect() }
        }
    }

    private fun buildAudioTrack(sampleRate: Int, bufBytes: Int): AudioTrack =
        AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setTransferMode(AudioTrack.MODE_STREAM)
            .setBufferSizeInBytes(bufBytes)
            .build()

    private fun playPcm(audio: UltronVoiceFx.PcmAudio, gen: Long) {
        if (playGen.get() != gen) return
        val minBuf = AudioTrack.getMinBufferSize(
            audio.sampleRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
        ).coerceAtLeast(4096)
        val totalBytes = audio.samples.size * 2
        val bufBytes = maxOf(minBuf, minOf(totalBytes, 32_768))
        val track = buildAudioTrack(audio.sampleRate, bufBytes)

        activeTrack = track
        try {
            track.play()
            var offset = 0
            val chunk = 2048
            while (offset < audio.samples.size && playGen.get() == gen) {
                val count = minOf(chunk, audio.samples.size - offset)
                val written = track.write(audio.samples, offset, count, AudioTrack.WRITE_BLOCKING)
                if (written <= 0) break
                offset += written
            }
            if (playGen.get() == gen) {
                val drainMs = ((bufBytes.toDouble() / (audio.sampleRate * 2.0)) * 1000.0).toLong().coerceIn(40L, 280L)
                Thread.sleep(drainMs)
            }
        } catch (_: Throwable) {
            // interrupted by stop()
        } finally {
            if (activeTrack === track) activeTrack = null
            runCatching { track.stop() }
            runCatching { track.release() }
        }
    }

    private fun failed(id: String) {
        val (args, voice) = sentences.remove(id) ?: return finish(id)
        if (voice == null || !speaking.containsKey(id)) return finish(id)
        if (voice.isNetworkConnectionRequired) onlineAgain = System.currentTimeMillis() + 60_000
        else {
            broken.add(voice.name)
            chosen.values.removeAll { it.name == voice.name }
        }
        sayClean(id, args)
    }

    private fun finish(id: String) {
        sentences.remove(id)
        speaking.remove(id)?.resolve()
    }

    private fun iso(l: Locale) = runCatching { l.isO3Language }.getOrDefault(l.language)
    private fun land(l: Locale) = runCatching { l.isO3Country }.getOrDefault(l.country)

    @Command
    fun speak(invoke: Invoke) {
        val args = invoke.parseArgs(SpeakArgs::class.java)
        val t = tts
        val hasOpenAi = args.openAiKey.isNotBlank() && args.openAiVoice.isNotBlank()
        if (!hasOpenAi && (t == null || !ttsReady)) {
            invoke.reject("Text-to-speech is not ready")
            return
        }
        val id = UUID.randomUUID().toString()
        speaking[id] = invoke
        val mode = when {
            args.dspMode.equals("axis_studio", ignoreCase = true) -> "axis_studio"
            args.dspMode.equals("clean", ignoreCase = true) || args.ultronFx <= 0.05f -> "clean"
            else -> "ultron"
        }
        val gen = playGen.get()
        if (hasOpenAi || mode == "ultron" || mode == "axis_studio") {
            audioExec.execute {
                if (hasOpenAi && tryOpenAiNeural(args, gen)) {
                    finish(id)
                } else if (t != null && ttsReady) {
                    if (mode == "clean") sayClean(id, args)
                    else sayProcessed(id, args, gen, mode)
                } else {
                    finish(id)
                }
            }
        } else {
            sayClean(id, args)
        }
    }

    @Command
    fun stop(invoke: Invoke) {
        playGen.incrementAndGet()
        activeTrack?.let { tr ->
            runCatching { tr.pause(); tr.flush(); tr.stop() }
        }
        synthLatches.values.forEach { (latch, flag) ->
            flag[0] = false
            latch.countDown()
        }
        synthLatches.clear()
        activity.runOnUiThread {
            runCatching { recognizer?.cancel() }
            answer(pending, "")
        }
        tts?.stop()
        speaking.values.forEach { it.resolve() }
        speaking.clear()
        invoke.resolve()
    }

    @Command
    fun qr(invoke: Invoke) {
        val args = invoke.parseArgs(QrArgs::class.java)
        val gray = Base64.decode(args.gray, Base64.DEFAULT)
        val w = args.width
        if (w <= 0 || gray.size < w || gray.size > 4_000_000) return invoke.reject("Bad picture")
        val h = gray.size / w
        val out = JSObject()
        val picture = PlanarYUVLuminanceSource(gray, w, h, 0, 0, w, h, false)
        out.put("text", try {
            QRCodeReader().decode(BinaryBitmap(HybridBinarizer(picture))).text
        } catch (_: ReaderException) {
            ""
        })
        invoke.resolve(out)
    }

    @Deprecated("Deprecated in Tauri")
    override fun onDestroy() {
        playGen.incrementAndGet()
        activeTrack?.let { runCatching { it.stop(); it.release() } }
        audioExec.shutdownNow()
        releaseRecognizer()
        tts?.shutdown()
        super.onDestroy()
    }
}
