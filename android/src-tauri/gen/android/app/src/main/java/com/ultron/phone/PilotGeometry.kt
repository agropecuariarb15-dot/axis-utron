package com.ultron.phone

/**
 * Pure Kotlin geometry & intent safety helpers adapted from OpenPhoneUse (MIT, joungminsung/OpenPhoneUse):
 * - EdgeGuard: keeps injected swipes/pinches out of Android / HyperOS 4.0 system gesture strips
 *   (left/right back edge, bottom home pill, top status/Control Center strip).
 * - Occlusion: computes the uncovered clickable rectangle of an element partially hidden by a
 *   keyboard, dialog, or system bar drawn in a higher window layer.
 * - OpenUriPolicy: blocks self-targeting intent: URIs / content URIs and applies CLEAR_TASK to
 *   android.settings.* intents so Android opens the requested settings page instead of resuming an old one.
 */
object PilotGeometry {
    data class Box(val left: Int, val top: Int, val right: Int, val bottom: Int) {
        val width: Int get() = (right - left).coerceAtLeast(0)
        val height: Int get() = (bottom - top).coerceAtLeast(0)
        val isEmpty: Boolean get() = right <= left || bottom <= top
        val centerX: Int get() = (left + right) / 2
        val centerY: Int get() = (top + bottom) / 2
        fun intersects(o: Box): Boolean = left < o.right && right > o.left && top < o.bottom && bottom > o.top
        fun contains(o: Box): Boolean = left <= o.left && top <= o.top && right >= o.right && bottom >= o.bottom
        fun containsPoint(x: Int, y: Int): Boolean = x in left until right && y in top until bottom
        fun clippedTo(w: Int, h: Int): Box = Box(
            left.coerceIn(0, w),
            top.coerceIn(0, h),
            right.coerceIn(0, w),
            bottom.coerceIn(0, h),
        )
    }

    data class Stroke(val x1: Int, val y1: Int, val x2: Int, val y2: Int)

    /** Shifts a stroke's start point out of the system gesture strips while preserving travel delta. */
    fun keepOffEdges(s: Stroke, width: Int, height: Int, side: Int, top: Int, bottom: Int): Stroke {
        val x1 = s.x1.coerceIn(side, maxOf(side, width - 1 - side))
        val y1 = s.y1.coerceIn(top, maxOf(top, height - 1 - bottom))
        val dx = x1 - s.x1
        val dy = y1 - s.y1
        return Stroke(
            x1,
            y1,
            (s.x2 + dx).coerceIn(0, maxOf(0, width - 1)),
            (s.y2 + dy).coerceIn(0, maxOf(0, height - 1)),
        )
    }

    /** Two-finger pinch strokes around (x, y) kept safely inside the system gesture margins. */
    fun pinchStrokes(x: Int, y: Int, zoomIn: Boolean, width: Int, height: Int, side: Int, top: Int, bottom: Int): Pair<Stroke, Stroke> {
        val far = minOf((width * 0.30).toInt(), maxOf(0, (width - 1 - 2 * side) / 2))
        val near = minOf((width * 0.05).toInt(), far)
        val cx = x.coerceIn(side + far, maxOf(side + far, width - 1 - side - far))
        val cy = y.coerceIn(top, maxOf(top, height - 1 - bottom))
        val (from, to) = if (zoomIn) near to far else far to near
        return Stroke(cx - from, cy, cx - to, cy) to Stroke(cx + from, cy, cx + to, cy)
    }

    /** Part of [b] not occluded by higher windows in [above], or null if unusable/covered. */
    fun visiblePart(b: Box, above: List<Box>): Box? {
        var cur = b
        for (r in above) {
            if (!r.intersects(cur)) continue
            if (r.contains(cur)) return null
            cur = when {
                r.left <= cur.left && r.right >= cur.right -> when {
                    r.top <= cur.top -> Box(cur.left, r.bottom, cur.right, cur.bottom)
                    r.bottom >= cur.bottom -> Box(cur.left, cur.top, cur.right, r.top)
                    r.top - cur.top >= cur.bottom - r.bottom -> Box(cur.left, cur.top, cur.right, r.top)
                    else -> Box(cur.left, r.bottom, cur.right, cur.bottom)
                }
                r.top <= cur.top && r.bottom >= cur.bottom -> when {
                    r.left <= cur.left -> Box(r.right, cur.top, cur.right, cur.bottom)
                    r.right >= cur.right -> Box(cur.left, cur.top, r.left, cur.bottom)
                    r.left - cur.left >= cur.right - r.right -> Box(cur.left, cur.top, r.left, cur.bottom)
                    else -> Box(r.right, cur.top, cur.right, cur.bottom)
                }
                r.containsPoint(cur.centerX, cur.centerY) -> return null
                else -> cur
            }
            if (cur.isEmpty) return null
        }
        return cur
    }

    /** Null when [uri] is allowed, or a refusal reason if it targets our own app/files. */
    fun uriRefusal(uri: String, ownPackage: String): String? {
        val lower = uri.lowercase()
        val pkg = ownPackage.lowercase()
        if ("content://$pkg" in lower) return "this app's own files cannot be opened"
        if (!lower.startsWith("intent:")) return null
        val extras = lower.substringAfter("#intent;", "").split(';')
        for (part in extras) {
            val target = when {
                part.startsWith("component=") -> part.removePrefix("component=").substringBefore('/')
                part.startsWith("package=") -> part.removePrefix("package=")
                else -> continue
            }
            if (target == pkg) return "this app's own screens cannot be opened"
        }
        return null
    }

    const val FLAG_NEW_TASK = 0x10000000
    const val FLAG_CLEAR_TASK = 0x00008000

    /** Settings intents need CLEAR_TASK so Android navigates directly to the requested sub-page instead of resuming a stale one. */
    fun launchFlagsForAction(action: String?): Int =
        if (action?.startsWith("android.settings.") == true) FLAG_NEW_TASK or FLAG_CLEAR_TASK else FLAG_NEW_TASK
}
