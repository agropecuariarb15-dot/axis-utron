package com.ultron.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PilotGeometryTest {

    @Test
    fun keepsSwipesOutOfHyperOsGestureStrips() {
        val raw = PilotGeometry.Stroke(x1 = 10, y1 = 1200, x2 = 800, y2 = 1200)
        val guarded = PilotGeometry.keepOffEdges(raw, width = 1220, height = 2712, side = 120, top = 140, bottom = 160)
        assertEquals(120, guarded.x1)
        assertEquals(1200, guarded.y1)
        assertEquals(910, guarded.x2) // travel delta preserved
        assertEquals(1200, guarded.y2)

        val bottomSwipe = PilotGeometry.Stroke(x1 = 600, y1 = 2680, x2 = 600, y2 = 1800)
        val guardedBottom = PilotGeometry.keepOffEdges(bottomSwipe, width = 1220, height = 2712, side = 120, top = 140, bottom = 160)
        assertEquals(2551, guardedBottom.y1)
        assertTrue(guardedBottom.y2 < guardedBottom.y1)
    }

    @Test
    fun computesUncoveredVisiblePartUnderKeyboardOrDialog() {
        val button = PilotGeometry.Box(100, 1400, 900, 1800)
        val keyboard = PilotGeometry.Box(0, 1600, 1220, 2712)
        val visible = PilotGeometry.visiblePart(button, listOf(keyboard))
        assertNotNull(visible)
        assertEquals(PilotGeometry.Box(100, 1400, 900, 1600), visible)

        val fullCover = PilotGeometry.Box(0, 1300, 1220, 2000)
        assertNull(PilotGeometry.visiblePart(button, listOf(fullCover)))
    }

    @Test
    fun enforcesOpenUriPolicyAndSettingsClearTask() {
        assertNotNull(PilotGeometry.uriRefusal("content://com.ultron.phone.fileprovider/a.apk", "com.ultron.phone"))
        assertNotNull(PilotGeometry.uriRefusal("intent:#Intent;package=com.ultron.phone;end", "com.ultron.phone"))
        assertNull(PilotGeometry.uriRefusal("android.settings.WIFI_SETTINGS", "com.ultron.phone"))
        assertNull(PilotGeometry.uriRefusal("https://example.com", "com.ultron.phone"))

        assertEquals(
            PilotGeometry.FLAG_NEW_TASK or PilotGeometry.FLAG_CLEAR_TASK,
            PilotGeometry.launchFlagsForAction("android.settings.WIFI_SETTINGS"),
        )
        assertEquals(
            PilotGeometry.FLAG_NEW_TASK,
            PilotGeometry.launchFlagsForAction("android.intent.action.VIEW"),
        )
    }

    @Test
    fun parsesNewPilotActions() {
        assertEquals(PilotRules.Step("long_click", null, "Message"), PilotRules.parse("long_click \"Message\""))
        assertEquals(PilotRules.Step("pinch", null, "out"), PilotRules.parse("pinch out"))
        assertEquals(PilotRules.Step("pinch", null, "in"), PilotRules.parse("pinch in"))
        assertEquals(
            PilotRules.Step("open_uri", null, "android.settings.DISPLAY_SETTINGS"),
            PilotRules.parse("open_uri \"android.settings.DISPLAY_SETTINGS\""),
        )
        assertEquals(PilotRules.Step("swipe", null, "left"), PilotRules.parse("swipe left"))
        assertEquals(PilotRules.Step("press", null, "quick_settings"), PilotRules.parse("press quick_settings"))
    }
}
