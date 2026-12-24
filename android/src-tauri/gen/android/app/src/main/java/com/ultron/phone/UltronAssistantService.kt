package com.ultron.phone

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionService

/**
 * Registers Ultron as a selectable Default Digital Assistant on Android 11–17 / Xiaomi HyperOS 4.0
 * (Settings -> Default apps -> Digital assistant app), allowing power-button long-press or corner-swipe
 * invocation directly on Poco F8 Pro. Pattern adapted from OpenPhoneUse (MIT).
 */
class UltronVoiceInteractionService : VoiceInteractionService()

class UltronVoiceSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession = UltronVoiceSession(this)
}

class UltronVoiceSession(context: Context) : VoiceInteractionSession(context) {
    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args, showFlags)
        // Bring Ultron's main HUD immediately to the foreground and close the empty session window.
        val launch = Intent(context, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
            putExtra("ultron_assist_trigger", true)
        }
        runCatching { context.startActivity(launch) }
        finish()
    }
}

/** Minimal RecognitionService required by Android's VoiceInteractionService contract. */
class UltronStubRecognitionService : RecognitionService() {
    override fun onStartListening(recognizerIntent: Intent?, listener: Callback?) {
        listener?.error(android.speech.SpeechRecognizer.ERROR_CLIENT)
    }

    override fun onCancel(listener: Callback?) {}
    override fun onStopListening(listener: Callback?) {}
}
