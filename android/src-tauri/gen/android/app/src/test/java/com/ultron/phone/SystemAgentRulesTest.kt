package com.ultron.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SystemAgentRulesTest {

    @Test
    fun detectsPocoF8ProHyperOs4() {
        val p = SystemAgentRules.detectHyperOs(
            manufacturer = "Xiaomi",
            brand = "POCO",
            model = "25122PC09G",
            marketName = "POCO F8 Pro",
            miOsVersionName = "OS4.0",
            miOsIncremental = "OS4.0.3.0.WNKMIXM",
            miuiVersionName = "V816",
            androidRelease = "17",
            sdkInt = 37,
        )
        assertTrue(p.isXiaomiFamily)
        assertTrue(p.isPoco)
        assertEquals("POCO F8 Pro", p.displayModel)
        assertEquals(4, p.hyperOsMajor)
        assertTrue(p.osLabel.contains("HyperOS 4.0"))
        assertTrue(p.osLabel.contains("Android 17"))
    }

    @Test
    fun fallsBackGracefullyOnGenericAndroid() {
        val p = SystemAgentRules.detectHyperOs(
            manufacturer = "Google",
            brand = "google",
            model = "Pixel 10",
            marketName = "",
            miOsVersionName = "",
            miOsIncremental = "",
            miuiVersionName = "",
            androidRelease = "16",
            sdkInt = 36,
        )
        assertFalse(p.isXiaomiFamily)
        assertFalse(p.isPoco)
        assertEquals(0, p.hyperOsMajor)
        assertEquals("Android 16 (API 36)", p.osLabel)
    }

    @Test
    fun convertsBrightnessAndTimeout() {
        assertEquals(1, SystemAgentRules.brightnessPercentToRaw(0))
        assertEquals(128, SystemAgentRules.brightnessPercentToRaw(50))
        assertEquals(255, SystemAgentRules.brightnessPercentToRaw(100))
        assertEquals(255, SystemAgentRules.brightnessPercentToRaw(200))
        assertEquals(0, SystemAgentRules.brightnessRawToPercent(0))
        assertEquals(50, SystemAgentRules.brightnessRawToPercent(128))
        assertEquals(100, SystemAgentRules.brightnessRawToPercent(255))

        assertEquals(15_000, SystemAgentRules.clampTimeoutMs(5))
        assertEquals(60_000, SystemAgentRules.clampTimeoutMs(60))
        assertEquals(1_800_000, SystemAgentRules.clampTimeoutMs(9999))
    }

    @Test
    fun computesReadinessScore() {
        val none = SystemAgentRules.ReadinessInput(false, false, false, false, false, false)
        assertEquals(0, SystemAgentRules.readinessScore(none))

        val full = SystemAgentRules.ReadinessInput(true, true, true, true, true, true)
        assertEquals(100, SystemAgentRules.readinessScore(full))

        val partial = SystemAgentRules.ReadinessInput(
            pilotEnabled = true,
            ignoringBatteryOpt = true,
            canWriteSettings = false,
            dndAccess = false,
            notificationsGranted = true,
            foregroundRunning = false,
        )
        assertEquals(65, SystemAgentRules.readinessScore(partial))
    }

    @Test
    fun formatsBilingualSpokenSummary() {
        val es = SystemAgentRules.spokenSummary(
            lang = "es-419",
            model = "POCO F8 Pro",
            batteryPct = 82,
            charging = true,
            tempC = 33.4,
            ramAvailGb = 7.2,
            ramTotalGb = 12.0,
            storageFreeGb = 180.5,
            storageTotalGb = 512.0,
            refreshHz = 120,
            networkType = "Wi-Fi",
            pilotReady = true,
        )
        assertTrue(es.contains("POCO F8 Pro"))
        assertTrue(es.contains("82 por ciento"))
        assertTrue(es.contains("120 hercios"))
        assertTrue(es.contains("Piloto activo"))

        val en = SystemAgentRules.spokenSummary(
            lang = "en-US",
            model = "POCO F8 Pro",
            batteryPct = 50,
            charging = false,
            tempC = 31.0,
            ramAvailGb = 6.0,
            ramTotalGb = 12.0,
            storageFreeGb = 100.0,
            storageTotalGb = 256.0,
            refreshHz = 120,
            networkType = "Cellular",
            pilotReady = false,
        )
        assertTrue(en.contains("50 percent"))
        assertTrue(en.contains("Pilot is off"))
    }
}
