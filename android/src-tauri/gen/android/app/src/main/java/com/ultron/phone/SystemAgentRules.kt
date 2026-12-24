package com.ultron.phone

import kotlin.math.roundToInt

/**
 * Pure Kotlin rules and formatters for the Ultron Personal Android System Agent,
 * tuned for Xiaomi HyperOS 4.0 / Poco F8 Pro and compatible with all Android 7+ devices.
 * No Android framework imports so JUnit verifies everything directly on the JVM.
 */
object SystemAgentRules {

    data class HyperOsProfile(
        val isXiaomiFamily: Boolean,
        val isPoco: Boolean,
        val displayModel: String,
        val osLabel: String,
        val hyperOsMajor: Int,
        val hyperOsIncremental: String,
    )

    data class ReadinessInput(
        val pilotEnabled: Boolean,
        val ignoringBatteryOpt: Boolean,
        val canWriteSettings: Boolean,
        val dndAccess: Boolean,
        val notificationsGranted: Boolean,
        val foregroundRunning: Boolean,
    )

    /** Resolves manufacturer, model, market name and HyperOS/MIUI props into a clean profile. */
    fun detectHyperOs(
        manufacturer: String,
        brand: String,
        model: String,
        marketName: String,
        miOsVersionName: String,
        miOsIncremental: String,
        miuiVersionName: String,
        androidRelease: String,
        sdkInt: Int,
    ): HyperOsProfile {
        val mfr = manufacturer.trim()
        val brd = brand.trim()
        val combined = "$mfr $brd $model $marketName".lowercase()
        val isPoco = "poco" in combined
        val isXiaomi = isPoco || "xiaomi" in combined || "redmi" in combined ||
            miOsVersionName.isNotBlank() || miuiVersionName.isNotBlank()

        val displayModel = marketName.trim().ifEmpty {
            if (model.startsWith(brd, ignoreCase = true)) model.trim() else "$brd $model".trim()
        }

        val majorMatch = Regex("""(?:OS|HyperOS\s*)(\d+)""", RegexOption.IGNORE_CASE)
            .find(miOsIncremental.ifBlank { miOsVersionName })
        val major = majorMatch?.groupValues?.get(1)?.toIntOrNull()
            ?: Regex("""\d+""").find(miOsVersionName)?.value?.toIntOrNull()
            ?: 0

        val osLabel = when {
            miOsVersionName.isNotBlank() -> {
                val clean = miOsVersionName.trim().removePrefix("OS").trim()
                val base = if (clean.startsWith("HyperOS", ignoreCase = true)) clean else "Xiaomi HyperOS $clean"
                "$base (Android $androidRelease · API $sdkInt)"
            }
            miOsIncremental.startsWith("OS", ignoreCase = true) -> {
                val ver = Regex("""OS(\d+\.\d+)""", RegexOption.IGNORE_CASE).find(miOsIncremental)?.groupValues?.get(1) ?: ""
                "Xiaomi HyperOS $ver (Android $androidRelease · API $sdkInt)".replace("  ", " ")
            }
            miuiVersionName.isNotBlank() -> "MIUI $miuiVersionName (Android $androidRelease · API $sdkInt)"
            else -> "Android $androidRelease (API $sdkInt)"
        }

        return HyperOsProfile(
            isXiaomiFamily = isXiaomi,
            isPoco = isPoco,
            displayModel = displayModel,
            osLabel = osLabel,
            hyperOsMajor = major,
            hyperOsIncremental = miOsIncremental.trim(),
        )
    }

    /** Converts 0..100 percent brightness to Android Settings.System 0..255 range. */
    fun brightnessPercentToRaw(percent: Int): Int {
        val clamped = percent.coerceIn(0, 100)
        return ((clamped / 100.0) * 255.0).roundToInt().coerceIn(1, 255)
    }

    /** Converts Android 0..255 brightness value to 0..100 percent. */
    fun brightnessRawToPercent(raw: Int): Int =
        ((raw.coerceIn(0, 255) / 255.0) * 100.0).roundToInt().coerceIn(0, 100)

    /** Clamps screen timeout between 15 seconds and 30 minutes (in ms). */
    fun clampTimeoutMs(seconds: Int): Int = seconds.coerceIn(15, 1800) * 1000

    /** Computes agent readiness score (0..100) weighted toward critical HyperOS agent permissions. */
    fun readinessScore(r: ReadinessInput): Int {
        var score = 0
        if (r.pilotEnabled) score += 30
        if (r.ignoringBatteryOpt) score += 25
        if (r.canWriteSettings) score += 15
        if (r.dndAccess) score += 10
        if (r.notificationsGranted) score += 10
        if (r.foregroundRunning) score += 10
        return score.coerceIn(0, 100)
    }

    /** Formats a concise spoken diagnostic summary in Spanish or English. */
    fun spokenSummary(
        lang: String,
        model: String,
        batteryPct: Int,
        charging: Boolean,
        tempC: Double,
        ramAvailGb: Double,
        ramTotalGb: Double,
        storageFreeGb: Double,
        storageTotalGb: Double,
        refreshHz: Int,
        networkType: String,
        pilotReady: Boolean,
    ): String {
        val spanish = lang.startsWith("es", ignoreCase = true)
        val tempStr = "%.1f".format(java.util.Locale.US, tempC)
        val ramAvail = "%.1f".format(java.util.Locale.US, ramAvailGb)
        val ramTotal = "%.0f".format(java.util.Locale.US, ramTotalGb)
        val storFree = "%.1f".format(java.util.Locale.US, storageFreeGb)
        val storTotal = "%.0f".format(java.util.Locale.US, storageTotalGb)

        return if (spanish) {
            val chg = if (charging) "cargando" else "en batería"
            val pilot = if (pilotReady) "Piloto activo" else "Piloto desactivado"
            "$model operativo. Batería al $batteryPct por ciento, $chg, $tempStr grados. " +
                "Memoria disponible: $ramAvail de $ramTotal gigas. Almacenamiento libre: $storFree de $storTotal gigas. " +
                "Pantalla a $refreshHz hercios, red $networkType, $pilot."
        } else {
            val chg = if (charging) "charging" else "on battery"
            val pilot = if (pilotReady) "Pilot is active" else "Pilot is off"
            "$model is ready. Battery at $batteryPct percent, $chg, $tempStr degrees Celsius. " +
                "Available memory is $ramAvail of $ramTotal gigabytes, with $storFree of $storTotal gigabytes of storage free. " +
                "Display at $refreshHz hertz, network $networkType, and $pilot."
        }
    }

    /** Recognized HyperOS / Android system shortcut keys. */
    val HYPEROS_TARGETS = setOf(
        "autostart",
        "battery_saver",
        "hyperos_battery",
        "hyperos_permissions",
        "app_info",
        "accessibility",
        "write_settings",
        "dnd_access",
        "overlay",
        "default_assistant",
        "developer",
        "wifi_panel",
        "internet_panel",
        "volume_panel",
        "nfc_panel",
        "security",
        "cleaner",
        "game_turbo",
    )

    val GLOBAL_ACTIONS = setOf(
        "back",
        "home",
        "recents",
        "notifications",
        "quick_settings",
        "lock",
        "screenshot",
        "power_dialog",
    )
}
