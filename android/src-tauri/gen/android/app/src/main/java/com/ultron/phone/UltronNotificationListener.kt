package com.ultron.phone

import android.app.Notification
import android.content.Context
import android.content.pm.PackageManager
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationManagerCompat
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Optional Android Notification Listener (user-granted in Settings -> Notification Access)
 * adapted from OpenPhoneUse (MIT). Stores a compact, privacy-filtered recent notification feed
 * in memory (masking OTPs, verification codes, and card numbers; skipping ongoing/secret alerts)
 * so Ultron can read, summarize, or dismiss notifications on demand.
 */
class UltronNotificationListener : NotificationListenerService() {

    data class Item(
        val key: String,
        val packageName: String,
        val appName: String,
        val title: String,
        val text: String,
        val postedAt: Long,
    )

    private val labels = ConcurrentHashMap<String, String>()

    override fun onListenerConnected() {
        instance = this
        refreshActive()
    }

    override fun onListenerDisconnected() {
        if (instance === this) instance = null
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val item = sbn?.let(::toItem) ?: return
        recent.removeAll { it.key == item.key }
        recent.add(0, item)
        while (recent.size > MAX_ITEMS) recent.removeAt(recent.size - 1)
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        val k = sbn?.key ?: return
        recent.removeAll { it.key == k }
    }

    fun refreshActive() {
        val active = runCatching { activeNotifications?.mapNotNull(::toItem).orEmpty() }.getOrDefault(emptyList())
        recent.clear()
        recent.addAll(active.sortedByDescending { it.postedAt }.take(MAX_ITEMS))
    }

    private fun toItem(sbn: StatusBarNotification): Item? {
        val n = sbn.notification ?: return null
        if (sbn.packageName == packageName) return null
        if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return null
        if (sbn.isOngoing || n.flags and Notification.FLAG_FOREGROUND_SERVICE != 0) return null
        if (n.visibility == Notification.VISIBILITY_SECRET) return null
        val extras = n.extras ?: return null
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val body = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))
            ?.toString()?.trim().orEmpty()
        if (title.isEmpty() && body.isEmpty()) return null
        // Mask OTPs, verification codes, and card numbers before storing or exposing to the AI.
        val combined = "$title\n$body"
        val maskedTitle = if (OTP_CONTEXT.containsMatchIn(combined)) PilotRules.redact(title).replace(SHORT_CODE, "[hidden]") else PilotRules.redact(title)
        val maskedBody = if (OTP_CONTEXT.containsMatchIn(combined)) PilotRules.redact(body).replace(SHORT_CODE, "[hidden]") else PilotRules.redact(body)
        return Item(
            key = sbn.key,
            packageName = sbn.packageName,
            appName = appLabel(sbn.packageName),
            title = maskedTitle.take(120),
            text = maskedBody.take(260),
            postedAt = sbn.postTime,
        )
    }

    private fun appLabel(pkg: String): String = labels.getOrPut(pkg) {
        try {
            packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
        } catch (_: PackageManager.NameNotFoundException) {
            pkg
        }
    }

    companion object {
        private const val MAX_ITEMS = 40
        private val OTP_CONTEXT = Regex("""\b(otp|code|pin|passcode|verification|c[oó]digo|verificaci[oó]n|clave)\b""", RegexOption.IGNORE_CASE)
        private val SHORT_CODE = Regex("""\b\d{4,8}\b""")

        @Volatile var instance: UltronNotificationListener? = null
        private val recent = CopyOnWriteArrayList<Item>()

        fun isEnabled(context: Context): Boolean =
            NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

        fun snapshot(limit: Int = 15): List<Item> {
            instance?.refreshActive()
            return recent.take(limit)
        }

        fun dismiss(key: String): Boolean {
            val l = instance ?: return false
            return runCatching {
                l.cancelNotification(key)
                recent.removeAll { it.key == key }
                true
            }.getOrDefault(false)
        }

        fun dismissAll(): Int {
            val l = instance ?: return 0
            val keys = recent.map { it.key }
            if (keys.isEmpty()) return 0
            return runCatching {
                l.cancelNotifications(keys.toTypedArray())
                recent.clear()
                keys.size
            }.getOrDefault(0)
        }
    }
}
