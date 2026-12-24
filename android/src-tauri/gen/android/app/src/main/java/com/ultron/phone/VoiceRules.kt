package com.ultron.phone

/** One voice of the phone's text-to-speech, without Android types, so a plain test can check the choice. */
data class VoiceInfo(val name: String, val lang: String, val country: String, val quality: Int, val network: Boolean, val installed: Boolean = true)

/** Ordered speech recognition engines to try (never binding our own UltronStubRecognitionService). */
sealed interface SpeechEngineChoice {
    data class Service(val packageName: String, val className: String, val preferOffline: Boolean = false) : SpeechEngineChoice
    data object OnDevice : SpeechEngineChoice
    data object Default : SpeechEngineChoice
}

/** Which voice speaks and which recognizer listens. Pure JVM rules so unit tests verify every device edge case. */
object VoiceRules {
    // Google's voices are named like "en-in-x-end-local" or "es-us-x-esd-local"; the three letters are the speaker.
    private val MALE = setOf("end", "ene", "gbb", "gbd", "rjs", "iol", "iom", "tpd", "hid", "hie", "ptd", "eef", "eed", "esd", "esf", "esc", "sfb", "esu")
    private val FEMALE = setOf("ena", "enc", "gba", "gbc", "gbg", "fis", "sfg", "iob", "iog", "tpc", "tpf", "hia", "hic", "cfn", "afs", "pte", "eea", "eec", "eee", "esa", "esb", "esg", "sfa")

    /** Google's speech services first, matching OpenPhoneUse's proven HyperOS/Android order. */
    val PREFERRED_RECOGNIZERS = listOf(
        "com.google.android.tts",
        "com.google.android.googlequicksearchbox",
        "com.google.android.as",
    )

    /** true = male, false = female, null = the name doesn't say. */
    fun isMale(name: String): Boolean? {
        val n = name.lowercase()
        val who = Regex("-x-([a-z]{3})").find(n)?.groupValues?.get(1)
        return when {
            who in MALE -> true
            who in FEMALE -> false
            Regex("female|smtf\\d").containsMatchIn(n) -> false // Samsung: en-IN-SMTf00, en-IN-SMTm00
            Regex("male|smtm\\d").containsMatchIn(n) -> true
            else -> null
        }
    }

    /**
     * The best voice of that language and sex: the same country first, then offline, then quality.
     * An offline voice still to be downloaded stays silent; its online twin speaks meanwhile.
     */
    fun pick(voices: List<VoiceInfo>, lang: String, country: String, male: Boolean): VoiceInfo? =
        voices.filter { it.lang == lang && isMale(it.name) == male && (it.installed || it.network) }
            .sortedBy { it.name }
            .maxWithOrNull(compareBy({ it.country == country }, { !it.network }, { it.quality }))

    /**
     * Builds an ordered fallback chain of speech recognizers that NEVER picks [ownPackage]
     * (because UltronStubRecognitionService is only an assistant declaration stub — if Axis Utron
     * is set as default assistant, Android's default recognizer points back to our stub!).
     *
     * Order:
     * 1. Preferred third-party services (Google Speech Services / Google App)
     * 2. Android 12+ On-Device recognizer (100% offline rescue when ERROR_NETWORK=2 happens!)
     * 3. Any other third-party RecognitionService on the phone
     * 4. Preferred service with EXTRA_PREFER_OFFLINE=true
     */
    fun buildEngineChain(
        services: List<Pair<String, String>>,
        ownPackage: String,
        onDeviceAvailable: Boolean,
    ): List<SpeechEngineChoice> {
        val others = services.filter { it.first != ownPackage && it.first.isNotBlank() && it.second.isNotBlank() }
        val ordered = mutableListOf<Pair<String, String>>()
        for (pkg in PREFERRED_RECOGNIZERS) {
            others.filter { it.first == pkg }.forEach { if (it !in ordered) ordered.add(it) }
        }
        others.forEach { if (it !in ordered) ordered.add(it) }

        val chain = mutableListOf<SpeechEngineChoice>()
        ordered.firstOrNull()?.let { chain.add(SpeechEngineChoice.Service(it.first, it.second, preferOffline = false)) }
        if (onDeviceAvailable) chain.add(SpeechEngineChoice.OnDevice)
        ordered.drop(1).forEach { chain.add(SpeechEngineChoice.Service(it.first, it.second, preferOffline = false)) }
        ordered.firstOrNull()?.let { chain.add(SpeechEngineChoice.Service(it.first, it.second, preferOffline = true)) }
        if (chain.isEmpty()) chain.add(SpeechEngineChoice.Default)
        return chain
    }

    /**
     * Normalizes BCP-47 tags that some Android/HyperOS SpeechRecognizer services reject with
     * ERROR_NETWORK (2) or ERROR_LANGUAGE_NOT_SUPPORTED (12).
     * Specifically, "es-419" is mapped to "es-US" for speech recognition while keeping Spanish.
     */
    fun normalizeSpeechLocale(lang: String): String = when (lang.trim().lowercase()) {
        "", "es", "es-419" -> "es-US"
        "es-es" -> "es-ES"
        "es-mx" -> "es-MX"
        else -> lang.trim()
    }

    /** True when a recognizer error should automatically fall over to the next engine in the chain. */
    fun shouldFallbackOnError(errorCode: Int): Boolean = errorCode in setOf(
        1, // ERROR_NETWORK_TIMEOUT
        2, // ERROR_NETWORK
        4, // ERROR_SERVER
        5, // ERROR_CLIENT
        11, // ERROR_SERVER_DISCONNECTED
        12, // ERROR_LANGUAGE_NOT_SUPPORTED
        13, // ERROR_LANGUAGE_UNAVAILABLE
    )

    /** Human-readable bilingual error message (no cryptic raw codes). */
    fun friendlyErrorMessage(errorCode: Int, lang: String): String {
        val es = lang.startsWith("es", ignoreCase = true)
        return when (errorCode) {
            1, 2, 4, 11 -> if (es) {
                "Sin conexión al servicio de voz de Google. Verifica tu red o activa el reconocimiento sin conexión en Ajustes de Google."
            } else {
                "Voice recognition service couldn't connect. Check your internet or enable offline speech in Google settings."
            }
            3 -> if (es) {
                "No se pudo abrir el micrófono. Verifica que otra app no lo esté usando."
            } else {
                "Couldn't access the microphone. Check if another app is using it."
            }
            9 -> if (es) {
                "Permite el permiso de micrófono para hablar con Axis."
            } else {
                "Allow microphone permission to talk to Axis."
            }
            12, 13 -> if (es) {
                "Este idioma de voz no está descargado en el teléfono."
            } else {
                "This speech recognition language isn't installed on this phone."
            }
            else -> if (es) {
                "El servicio de voz no respondió (código $errorCode). Toca el núcleo para reintentar."
            } else {
                "Speech service didn't respond (code $errorCode). Tap the core to try again."
            }
        }
    }
}

