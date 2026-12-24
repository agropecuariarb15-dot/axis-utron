package com.ultron.phone

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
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
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.zxing.BinaryBitmap
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import java.io.File
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

@InvokeArg
class ListenArgs {
    var lang: String = "en-US"
}

@InvokeArg
class SpeakArgs {
    var text: String = ""
    var lang: String = "en-US"
    var male: Boolean = true
    var rate: Float = 1f
    /** 0 = clean Android voice, 1.0 = signature deep metallic Ultron DSP, 1.6 = heavy Ultron metallic mask. */
    var ultronFx: Float = 1f
}

@InvokeArg
class QrArgs {
    var gray: String = "" // base64, one brightness byte per pixel
    var width: Int = 0
}

/**
 * The phone's own ears and voice for Axis Utron (Android's WebView has no Web Speech API).
 * - listen: one sentence via SpeechRecognizer.
 * - speak: Android TextToSpeech with native Ultron metallic DSP (UltronVoiceFx: 118 Hz comb
 *   filter + 21 ms layered chorus + 260 Hz sub-bass + 46 Hz ring modulation), or clean voice
 *   when ultronFx == 0.
 * - stop: cuts off both SpeechRecognizer, TTS synthesis, and active AudioTrack playback at once.
 * - qr: decodes a QR code from a camera frame.
 */
@TauriPlugin(
    permissions = [Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone")]
)
class VoicePlugin(private val activity: Activity) : Plugin(activity) {
    private var recognizer: SpeechRecognizer? = null
    private var pending: Invoke? = null
    private var disconnects = 0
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
        else invoke.reject("Microphone permission denied")
    }

    private fun startListening(invoke: Invoke) {
        val args = invoke.parseArgs(ListenArgs::class.java)
        activity.runOnUiThread {
            if (!SpeechRecognizer.isRecognitionAvailable(activity)) {
                invoke.reject("This phone has no speech recognizer")
                return@runOnUiThread
            }
            if (pending != null) {
                recognizer?.cancel()
                answer(pending, "")
            }
            pending = invoke
            begin(invoke, args.lang)
        }
    }

    private fun answer(invoke: Invoke?, text: String) {
        if (invoke == null || pending !== invoke) return
        pending = null
        disconnects = 0
        val out = JSObject()
        out.put("text", text)
        invoke.resolve(out)
    }

    private fun fail(invoke: Invoke, error: Int) {
        if (pending !== invoke) return
        pending = null
        invoke.reject(if (error == SpeechRecognizer.ERROR_SERVER_DISCONNECTED) "Your phone's speech service isn't answering. Tap the core to try again." else "Speech recognizer error $error")
    }

    private fun begin(invoke: Invoke, lang: String) {
        if (pending !== invoke) return
        val r = recognizer ?: SpeechRecognizer.createSpeechRecognizer(activity).also { recognizer = it }
        r.setRecognitionListener(object : RecognitionListener {
            override fun onResults(results: Bundle) {
                answer(invoke, results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: "")
            }
            override fun onError(error: Int) {
                if (pending !== invoke || recognizer !== r) return
                when (error) {
                    SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT,
                    SpeechRecognizer.ERROR_CLIENT, SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> answer(invoke, "")
                    SpeechRecognizer.ERROR_SERVER_DISCONNECTED -> {
                        recognizer?.destroy()
                        recognizer = null
                        if (++disconnects <= 3) {
                            Handler(Looper.getMainLooper()).postDelayed({ begin(invoke, lang) }, 1_000L * disconnects)
                        } else {
                            disconnects = 0
                            fail(invoke, error)
                        }
                    }
                    else -> fail(invoke, error)
                }
            }
            override fun onReadyForSpeech(params: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onPartialResults(partialResults: Bundle?) {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        r.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
            putStringArrayListExtra(
                "android.speech.extra.BIASING_STRINGS",
                arrayListOf("Ultron", "Axis Utron", "orb mode", "humanoid mode", "Pilot", "modo orbe", "modo humanoide", "modo piloto", "HyperOS"),
            )
        })
    }

    /** Picks the best voice for the locale and sex, applying deeper Ultron pitch when metallic FX is active. */
    private fun choose(t: TextToSpeech, want: Locale, male: Boolean, ultronDeep: Boolean) {
        val locale = if (t.setLanguage(want) >= TextToSpeech.LANG_AVAILABLE) {
            want
        } else if (want.language.equals("es", ignoreCase = true)) {
            val esFallback = Locale("es", "US")
            if (t.setLanguage(esFallback) >= TextToSpeech.LANG_AVAILABLE) esFallback else Locale.US.also { t.language = it }
        } else {
            Locale.US.also { t.language = it }
        }
        val wantMale = if (ultronDeep) true else male
        val key = "$locale $wantMale"
        val voice = chosen[key] ?: find(t, locale, wantMale)?.also { if (!it.isNetworkConnectionRequired) chosen[key] = it }
        using = voice?.takeIf { t.setVoice(it) == TextToSpeech.SUCCESS }
        val sex = if (using != null) wantMale else runCatching { t.voice?.name }.getOrNull()?.let { VoiceRules.isMale(it) }
        val pitch = if (ultronDeep) {
            if (sex == true) 0.78f else 0.64f
        } else {
            if (sex == male) 1f else if (male) 0.75f else 1.2f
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
            choose(t, Locale.forLanguageTag(args.lang), args.male, ultronDeep = ultronDeepFallback)
            val rate = if (ultronDeepFallback) (args.rate * 0.94f).coerceIn(0.55f, 1.8f) else args.rate.coerceIn(0.5f, 2f)
            t.setSpeechRate(rate)
            sentences[id] = args to using
            if (t.speak(args.text, TextToSpeech.QUEUE_ADD, null, id) != TextToSpeech.SUCCESS) failed(id)
        }
    }

    /**
     * Synthesizes the sentence via Android TTS into a temporary WAV, applies the authentic
     * Ultron metallic DSP (UltronVoiceFx), and plays via AudioTrack. Falls back cleanly to
     * deep-pitched direct TTS if synthesis fails on a device-specific TTS engine.
     */
    private fun sayUltron(id: String, args: SpeakArgs, gen: Long) {
        val t = tts ?: return finish(id)
        val wavFile = File(activity.cacheDir, "ultron_tts_$id.wav")
        try {
            if (playGen.get() != gen) return finish(id)
            val latch = CountDownLatch(1)
            val okFlag = booleanArrayOf(false)
            synthLatches[id] = latch to okFlag

            val started = synchronized(speaking) {
                choose(t, Locale.forLanguageTag(args.lang), male = true, ultronDeep = true)
                t.setSpeechRate((args.rate * 0.94f).coerceIn(0.55f, 1.8f))
                t.synthesizeToFile(args.text, Bundle(), wavFile, id) == TextToSpeech.SUCCESS
            }
            if (!started) {
                synthLatches.remove(id)
                sayClean(id, args, ultronDeepFallback = true)
                return
            }

            val completed = latch.await(15, TimeUnit.SECONDS) && okFlag[0]
            synthLatches.remove(id)
            if (playGen.get() != gen) return finish(id)

            if (!completed || !wavFile.exists() || wavFile.length() < 44L) {
                sayClean(id, args, ultronDeepFallback = true)
                return
            }

            val processed = UltronVoiceFx.processWav(wavFile.readBytes(), args.ultronFx)
            if (processed == null || processed.samples.isEmpty()) {
                sayClean(id, args, ultronDeepFallback = true)
                return
            }

            playPcm(processed, gen)
            finish(id)
        } catch (_: Throwable) {
            if (playGen.get() == gen) sayClean(id, args, ultronDeepFallback = true) else finish(id)
        } finally {
            runCatching { wavFile.delete() }
        }
    }

    private fun playPcm(audio: UltronVoiceFx.PcmAudio, gen: Long) {
        if (playGen.get() != gen) return
        val minBuf = AudioTrack.getMinBufferSize(
            audio.sampleRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
        ).coerceAtLeast(4096)
        val totalBytes = audio.samples.size * 2
        val bufBytes = maxOf(minBuf, minOf(totalBytes, 32_768))

        val track = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(audio.sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setTransferMode(AudioTrack.MODE_STREAM)
            .setBufferSizeInBytes(bufBytes)
            .build()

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
                // Brief tail drain so the last syllable isn't clipped before releasing AudioTrack.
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
        if (t == null || !ttsReady) {
            invoke.reject("Text-to-speech is not ready")
            return
        }
        val id = UUID.randomUUID().toString()
        speaking[id] = invoke
        if (args.ultronFx > 0.05f) {
            val gen = playGen.get()
            audioExec.execute { sayUltron(id, args, gen) }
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
            recognizer?.cancel()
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
        recognizer?.destroy()
        tts?.shutdown()
        super.onDestroy()
    }
}
