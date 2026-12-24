package com.ultron.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class VoiceRulesTest {
    private fun v(name: String, lang: String, country: String, network: Boolean = false) = VoiceInfo(name, lang, country, 400, network)
    private val phone = listOf(
        v("en-in-x-ena-local", "eng", "IND"), v("en-in-x-ene-network", "eng", "IND", true), v("en-in-x-end-local", "eng", "IND"),
        v("en-gb-x-gbb-local", "eng", "GBR"), v("en-US-language", "eng", "USA"), v("hi-in-x-hia-local", "hin", "IND"), v("hi-in-x-hid-local", "hin", "IND"),
    )

    @Test fun picksTheSexYouChose() {
        assertEquals("en-in-x-end-local", VoiceRules.pick(phone, "eng", "IND", true)?.name)
        assertEquals("en-in-x-ena-local", VoiceRules.pick(phone, "eng", "IND", false)?.name)
        assertEquals("hi-in-x-hid-local", VoiceRules.pick(phone, "hin", "IND", true)?.name)
    }

    @Test fun anotherCountryBeforeTheWrongSex() =
        assertEquals("en-gb-x-gbb-local", VoiceRules.pick(phone.filter { "en-in" !in it.name }, "eng", "IND", true)?.name)

    @Test fun onlineUntilTheOfflineOneIsDownloaded() {
        val fresh = listOf(v("en-in-x-end-local", "eng", "IND").copy(installed = false), v("en-in-x-end-network", "eng", "IND", true).copy(installed = false))
        assertEquals("en-in-x-end-network", VoiceRules.pick(fresh, "eng", "IND", true)?.name)
        assertNull(VoiceRules.pick(fresh.take(1), "eng", "IND", true))
    }

    @Test fun neverAnotherLanguage() = assertNull(VoiceRules.pick(phone, "por", "BRA", true))

    @Test fun namesOfOtherMakers() {
        assertEquals(true, VoiceRules.isMale("en-IN-SMTm00"))
        assertEquals(false, VoiceRules.isMale("en-IN-SMTf00"))
        assertEquals(false, VoiceRules.isMale("English Female 1"))
        assertNull(VoiceRules.isMale("en-US-language"))
    }

    @Test fun picksSpanishMaleVoiceForUltron() {
        val es = listOf(v("es-us-x-esa-local", "spa", "USA"), v("es-us-x-esd-local", "spa", "USA"), v("es-es-x-eef-local", "spa", "ESP"))
        assertEquals("es-us-x-esd-local", VoiceRules.pick(es, "spa", "USA", true)?.name)
        assertEquals("es-es-x-eef-local", VoiceRules.pick(es, "spa", "ESP", true)?.name)
        assertEquals("es-us-x-esa-local", VoiceRules.pick(es, "spa", "USA", false)?.name)
    }

    @Test fun recognizerChainExcludesOwnStubAndIncludesOnDeviceFallback() {
        val services = listOf(
            "com.ultron.phone" to "com.ultron.phone.UltronStubRecognitionService",
            "com.google.android.googlequicksearchbox" to "com.google.android.voicesearch.serviceapi.GoogleRecognitionService",
            "com.google.android.tts" to "com.google.android.apps.speech.tts.googletts.service.GoogleTTSRecognitionService",
        )
        val chain = VoiceRules.buildEngineChain(services, "com.ultron.phone", onDeviceAvailable = true)
        assertEquals(
            SpeechEngineChoice.Service("com.google.android.tts", "com.google.android.apps.speech.tts.googletts.service.GoogleTTSRecognitionService", false),
            chain[0],
        )
        assertEquals(SpeechEngineChoice.OnDevice, chain[1])
        assertEquals(
            SpeechEngineChoice.Service("com.google.android.googlequicksearchbox", "com.google.android.voicesearch.serviceapi.GoogleRecognitionService", false),
            chain[2],
        )
        assertEquals(
            SpeechEngineChoice.Service("com.google.android.tts", "com.google.android.apps.speech.tts.googletts.service.GoogleTTSRecognitionService", true),
            chain[3],
        )
        assertEquals(true, chain.none { it is SpeechEngineChoice.Service && it.packageName == "com.ultron.phone" })
    }

    @Test fun normalizesHyperOsSpanishLocaleAndNetworkFallback() {
        assertEquals("es-US", VoiceRules.normalizeSpeechLocale("es-419"))
        assertEquals("es-ES", VoiceRules.normalizeSpeechLocale("es-ES"))
        assertEquals(true, VoiceRules.shouldFallbackOnError(2)) // ERROR_NETWORK
        assertEquals(true, VoiceRules.shouldFallbackOnError(11)) // ERROR_SERVER_DISCONNECTED
        assertEquals(false, VoiceRules.shouldFallbackOnError(7)) // ERROR_NO_MATCH
        assertEquals(true, VoiceRules.friendlyErrorMessage(2, "es-419").contains("Google"))
    }
}

