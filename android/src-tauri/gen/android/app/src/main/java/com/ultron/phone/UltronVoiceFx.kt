package com.ultron.phone

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

/**
 * Pure Kotlin port of OpenUltron's signature Ultron voice DSP (src/ultron/ultron_voice.py):
 * - 8.5 ms feedback comb filter (~118 Hz hollow metal-mask resonance)
 * - 21 ms delayed voice layer (layered "many voices" chorus)
 * - 2nd-order Butterworth 260 Hz low-pass bass boost (deep chest resonance)
 * - 46 Hz ring modulation (subtle digital metallic harmonic buzz)
 * - Peak normalization to 0.90
 *
 * Pure JVM math (zero Android framework dependencies) so JUnit verifies it on any machine.
 */
object UltronVoiceFx {

    data class PcmAudio(val sampleRate: Int, val samples: ShortArray)

    /**
     * Parses a standard 16-bit PCM RIFF/WAVE byte array (mono or multi-channel),
     * downmixes to mono float, applies the Ultron metallic DSP chain, and returns
     * ready-to-play 16-bit mono PCM + sample rate. Returns null if the WAV is malformed.
     */
    fun processWav(wav: ByteArray, amount: Float = 1.0f): PcmAudio? {
        if (wav.size < 44) return null
        if (wav[0].toInt().toChar() != 'R' || wav[1].toInt().toChar() != 'I' ||
            wav[2].toInt().toChar() != 'F' || wav[3].toInt().toChar() != 'F'
        ) return null
        if (wav[8].toInt().toChar() != 'W' || wav[9].toInt().toChar() != 'A' ||
            wav[10].toInt().toChar() != 'V' || wav[11].toInt().toChar() != 'E'
        ) return null

        var audioFormat = 1
        var channels = 1
        var sampleRate = 24_000
        var bitsPerSample = 16
        var dataOffset = -1
        var dataSize = 0

        var pos = 12
        while (pos + 8 <= wav.size) {
            val id = "${wav[pos].toInt().toChar()}${wav[pos + 1].toInt().toChar()}${wav[pos + 2].toInt().toChar()}${wav[pos + 3].toInt().toChar()}"
            val chunkSize = u32le(wav, pos + 4)
            val bodyStart = pos + 8
            if (chunkSize < 0 || bodyStart > wav.size) break
            when (id) {
                "fmt " -> if (bodyStart + 16 <= wav.size) {
                    audioFormat = u16le(wav, bodyStart)
                    channels = u16le(wav, bodyStart + 2).coerceAtLeast(1)
                    sampleRate = u32le(wav, bodyStart + 4).coerceIn(8_000, 96_000)
                    bitsPerSample = u16le(wav, bodyStart + 14)
                }
                "data" -> {
                    dataOffset = bodyStart
                    dataSize = minOf(chunkSize, wav.size - bodyStart)
                    break
                }
            }
            val padded = chunkSize + (chunkSize and 1)
            pos = bodyStart + padded
        }

        if (audioFormat != 1 || bitsPerSample != 16 || dataOffset < 0 || dataSize < 2) return null
        val frameBytes = channels * 2
        val frames = dataSize / frameBytes
        if (frames <= 0) return null

        val mono = FloatArray(frames)
        var off = dataOffset
        for (i in 0 until frames) {
            var acc = 0f
            for (ch in 0 until channels) {
                val lo = wav[off].toInt() and 0xFF
                val hi = wav[off + 1].toInt()
                val s = (hi shl 8) or lo
                acc += s / 32768f
                off += 2
            }
            mono[i] = acc / channels
        }

        val processed = applyFx(mono, sampleRate, amount)
        val out = ShortArray(processed.size) { idx ->
            (processed[idx].coerceIn(-1f, 1f) * 32767f).toInt().toShort()
        }
        return PcmAudio(sampleRate, out)
    }

    /**
     * Parses a standard 16-bit PCM RIFF/WAVE byte array and processes it with either:
     * - "ultron" / "ultron_heavy": signature metallic comb + chorus + sub-bass + ring mod
     * - "axis_studio": modern warm natural AI broadcast EQ + soft-knee loudness balance
     * - "clean": untouched normalized PCM
     */
    fun processWavWithMode(wav: ByteArray, mode: String, amount: Float = 1.0f): PcmAudio? {
        val parsed = parseWavMono(wav) ?: return null
        val processed = when (mode.lowercase()) {
            "axis_studio", "studio", "natural_ai" -> applyStudioWarmth(parsed.first, parsed.second)
            "clean", "raw" -> parsed.first
            else -> applyFx(parsed.first, parsed.second, amount)
        }
        val out = ShortArray(processed.size) { idx ->
            (processed[idx].coerceIn(-1f, 1f) * 32767f).toInt().toShort()
        }
        return PcmAudio(parsed.second, out)
    }

    /**
     * Subtle studio-grade vocal warmth and presence for modern natural AI voices:
     * gentle 190 Hz chest warmth + soft-knee dynamic saturation + balanced peak normalization,
     * with zero metallic buzz or robotic artifacts.
     */
    fun applyStudioWarmth(x: FloatArray, sampleRate: Int): FloatArray {
        val n = x.size
        if (n == 0) return x.copyOf()
        val sr = sampleRate.coerceAtLeast(8_000)

        // Gentle 1st-order low-shelf warmth around 190 Hz
        val fc = minOf(190.0, sr * 0.35)
        val alpha = (1.0 - kotlin.math.exp(-2.0 * PI * fc / sr)).toFloat()
        var lp = 0f
        val out = FloatArray(n)
        var peak = 0f
        for (i in 0 until n) {
            val xi = x[i]
            lp += alpha * (xi - lp)
            // +18% subtle chest warmth + soft tanh compression for crisp phone speaker clarity
            val warm = xi + 0.18f * lp
            val shaped = kotlin.math.tanh((warm * 1.15f).toDouble()).toFloat()
            out[i] = shaped
            val av = abs(shaped)
            if (av > peak) peak = av
        }
        val gain = if (peak > 1e-6f) 0.92f / peak else 1f
        for (i in 0 until n) out[i] *= gain
        return out
    }

    private fun parseWavMono(wav: ByteArray): Pair<FloatArray, Int>? {
        if (wav.size < 44) return null
        if (wav[0].toInt().toChar() != 'R' || wav[1].toInt().toChar() != 'I' ||
            wav[2].toInt().toChar() != 'F' || wav[3].toInt().toChar() != 'F'
        ) return null
        if (wav[8].toInt().toChar() != 'W' || wav[9].toInt().toChar() != 'A' ||
            wav[10].toInt().toChar() != 'V' || wav[11].toInt().toChar() != 'E'
        ) return null

        var audioFormat = 1
        var channels = 1
        var sampleRate = 24_000
        var bitsPerSample = 16
        var dataOffset = -1
        var dataSize = 0

        var pos = 12
        while (pos + 8 <= wav.size) {
            val id = "${wav[pos].toInt().toChar()}${wav[pos + 1].toInt().toChar()}${wav[pos + 2].toInt().toChar()}${wav[pos + 3].toInt().toChar()}"
            val chunkSize = u32le(wav, pos + 4)
            val bodyStart = pos + 8
            if (chunkSize < 0 || bodyStart > wav.size) break
            when (id) {
                "fmt " -> if (bodyStart + 16 <= wav.size) {
                    audioFormat = u16le(wav, bodyStart)
                    channels = u16le(wav, bodyStart + 2).coerceAtLeast(1)
                    sampleRate = u32le(wav, bodyStart + 4).coerceIn(8_000, 96_000)
                    bitsPerSample = u16le(wav, bodyStart + 14)
                }
                "data" -> {
                    dataOffset = bodyStart
                    dataSize = minOf(chunkSize, wav.size - bodyStart)
                    break
                }
            }
            val padded = chunkSize + (chunkSize and 1)
            pos = bodyStart + padded
        }

        if (audioFormat != 1 || bitsPerSample != 16 || dataOffset < 0 || dataSize < 2) return null
        val frameBytes = channels * 2
        val frames = dataSize / frameBytes
        if (frames <= 0) return null

        val mono = FloatArray(frames)
        var off = dataOffset
        for (i in 0 until frames) {
            var acc = 0f
            for (ch in 0 until channels) {
                val lo = wav[off].toInt() and 0xFF
                val hi = wav[off + 1].toInt()
                val s = (hi shl 8) or lo
                acc += s / 32768f
                off += 2
            }
            mono[i] = acc / channels
        }
        return mono to sampleRate
    }

    /** Exact Ultron metallic DSP formula from src/ultron/ultron_voice.py. */
    fun applyFx(x: FloatArray, sampleRate: Int, amount: Float = 1.0f): FloatArray {
        val n = x.size
        if (n == 0 || amount <= 0f) return x.copyOf()
        val k = amount.coerceIn(0f, 2.5f)
        val sr = sampleRate.coerceAtLeast(8_000)

        // 1. Feedback comb filter (~8.5 ms -> ~118 Hz hollow metal-mask ring): comb[i] = x[i] + 0.5 * comb[i - d]
        val combDelay = max(1, (sr * 0.0085).toInt())
        val comb = FloatArray(n)
        for (i in 0 until n) {
            comb[i] = if (i >= combDelay) x[i] + 0.5f * comb[i - combDelay] else x[i]
        }

        // 2. Layered secondary voice (+21 ms chorus doubling)
        val lateDelay = max(1, (sr * 0.021).toInt())

        // 3. 2nd-order Butterworth low-pass at 260 Hz (deep sub-bass body)
        val fc = minOf(260.0, sr * 0.42)
        val kTan = tan(PI * fc / sr)
        val k2 = kTan * kTan
        val norm = 1.0 / (1.0 + sqrt(2.0) * kTan + k2)
        val b0 = (k2 * norm).toFloat()
        val b1 = (2.0 * b0).toFloat()
        val b2 = b0
        val a1 = (2.0 * (k2 - 1.0) * norm).toFloat()
        val a2 = ((1.0 - sqrt(2.0) * kTan + k2) * norm).toFloat()

        val low = FloatArray(n)
        var x1 = 0f
        var x2 = 0f
        var y1 = 0f
        var y2 = 0f
        for (i in 0 until n) {
            val xi = x[i]
            val yi = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
            low[i] = yi
            x2 = x1; x1 = xi
            y2 = y1; y1 = yi
        }

        // 4. 46 Hz ring modulation + Ultron mix + peak normalization to 0.90
        val out = FloatArray(n)
        val omega = 2.0 * PI * 46.0 / sr
        var peak = 0f
        for (i in 0 until n) {
            val xi = x[i]
            val late = if (i >= lateDelay) x[i - lateDelay] else 0f
            val ring = (xi * sin(omega * i)).toFloat()
            val v = xi + k * (0.32f * comb[i] + 0.28f * late + 0.55f * low[i] + 0.12f * ring)
            out[i] = v
            val av = abs(v)
            if (av > peak) peak = av
        }
        val gain = if (peak > 1e-6f) 0.90f / peak else 1f
        for (i in 0 until n) out[i] *= gain
        return out
    }

    private fun u16le(b: ByteArray, o: Int): Int =
        (b[o].toInt() and 0xFF) or ((b[o + 1].toInt() and 0xFF) shl 8)

    private fun u32le(b: ByteArray, o: Int): Int =
        (b[o].toInt() and 0xFF) or
            ((b[o + 1].toInt() and 0xFF) shl 8) or
            ((b[o + 2].toInt() and 0xFF) shl 16) or
            ((b[o + 3].toInt() and 0xFF) shl 24)
}
