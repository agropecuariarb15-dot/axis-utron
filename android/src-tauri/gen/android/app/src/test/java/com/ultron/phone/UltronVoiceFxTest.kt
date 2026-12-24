package com.ultron.phone

import java.io.ByteArrayOutputStream
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UltronVoiceFxTest {

    @Test
    fun appliesMetallicFxAndNormalizesPeak() {
        val sr = 24_000
        val tone = FloatArray(sr) { i -> (sin(2.0 * PI * 220.0 * i / sr) * 0.5).toFloat() }
        val fx = UltronVoiceFx.applyFx(tone, sr, 1.0f)
        assertEquals(tone.size, fx.size)
        val peak = fx.maxOf { abs(it) }
        assertTrue("peak=$peak", peak in 0.88f..0.91f)
        // Must differ significantly from the dry input tone
        var diff = 0f
        for (i in tone.indices) diff += abs(fx[i] - tone[i])
        assertTrue("diff=$diff", diff > 500f)

        // Zero amount leaves signal untouched
        val dry = UltronVoiceFx.applyFx(tone, sr, 0f)
        assertEquals(tone[100], dry[100], 1e-6f)
    }

    @Test
    fun parsesAndProcessesPcmWav() {
        val sr = 16_000
        val samples = ShortArray(sr / 4) { i -> (sin(2.0 * PI * 180.0 * i / sr) * 14_000).toInt().toShort() }
        val wav = buildWav(sr, samples)
        val result = UltronVoiceFx.processWav(wav, 1.0f)
        assertNotNull(result)
        assertEquals(sr, result!!.sampleRate)
        assertEquals(samples.size, result.samples.size)
        val maxAbs = result.samples.maxOf { abs(it.toInt()) }
        assertTrue("maxAbs=$maxAbs", maxAbs in 27_000..30_500)
        assertNull(UltronVoiceFx.processWav(byteArrayOf(1, 2, 3), 1.0f))

        val studio = UltronVoiceFx.processWavWithMode(wav, "axis_studio")
        assertNotNull(studio)
        assertEquals(sr, studio!!.sampleRate)
        val studioPeak = studio.samples.maxOf { abs(it.toInt()) }
        assertTrue("studioPeak=$studioPeak", studioPeak in 28_000..31_500)
    }

    private fun buildWav(sampleRate: Int, pcm: ShortArray): ByteArray {
        val dataSize = pcm.size * 2
        val out = ByteArrayOutputStream()
        fun str(s: String) = s.forEach { out.write(it.code) }
        fun u32(v: Int) { out.write(v and 0xFF); out.write((v ushr 8) and 0xFF); out.write((v ushr 16) and 0xFF); out.write((v ushr 24) and 0xFF) }
        fun u16(v: Int) { out.write(v and 0xFF); out.write((v ushr 8) and 0xFF) }
        str("RIFF"); u32(36 + dataSize); str("WAVE")
        str("fmt "); u32(16); u16(1); u16(1); u32(sampleRate); u32(sampleRate * 2); u16(2); u16(16)
        str("data"); u32(dataSize)
        for (s in pcm) u16(s.toInt())
        return out.toByteArray()
    }
}
