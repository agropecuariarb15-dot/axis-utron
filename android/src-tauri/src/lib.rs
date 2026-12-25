//! Open Ultron for Android. The HUD (frontend/) does the work; this shell adds
//! the phone's own speech recognizer and voice (VoicePlugin.kt), since Android's
//! WebView has no Web Speech API.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::Runtime;

fn voice<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultronvoice")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "VoicePlugin")?;
            Ok(())
        })
        .build()
}

/// The phone's own brain: Gemma on the phone, and AI services a web page can't call.
fn brain<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultronbrain")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "BrainPlugin")?;
            Ok(())
        })
        .build()
}

/// Pilot: does things in other apps for you, once Android's Accessibility switch is on.
fn pilot<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultronpilot")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "PilotPlugin")?;
            Ok(())
        })
        .build()
}

/// Instant commands that need no AI: open an app, alarms, timers, music, volume, flashlight.
fn command<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultroncommand")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "CommandPlugin")?;
            Ok(())
        })
        .build()
}

/// Ultron's own updates: download a new version from this project's releases, open Android's installer.
fn update<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultronupdate")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "UpdatePlugin")?;
            Ok(())
        })
        .build()
}

/// Personal Android System Agent & Xiaomi HyperOS 4.0 controller (telemetry, controls, deep links, app manager, Axis Doctor).
fn system_agent<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ultronsystem")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "SystemAgentPlugin")?;
            Ok(())
        })
        .build()
}

/// AXIS Live: native full-duplex realistic voice WebSocket (Gemini Live & OpenAI Realtime) with live Android tool calling.
fn axis_live<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("axislive")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "AxisLivePlugin")?;
            Ok(())
        })
        .build()
}

/// AXIS Memory: 3-tier persistent memory (SQLite FTS4 + MEMORY.md + episodic .md histories) and Google Drive / local backup.
fn axis_memory<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("axismemory")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "AxisMemoryPlugin")?;
            Ok(())
        })
        .build()
}

/// AXIS Tools: unified autonomous agent tools (scheduled tasks, safe workspace & SKILL.md, web search/scrape, device actions + HITL security gate).
fn axis_tools<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("axistools")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.ultron.phone", "AxisToolsPlugin")?;
            Ok(())
        })
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(voice())
        .plugin(brain())
        .plugin(pilot())
        .plugin(command())
        .plugin(update())
        .plugin(system_agent())
        .plugin(axis_live())
        .plugin(axis_memory())
        .plugin(axis_tools())
        .run(tauri::generate_context!())
        .expect("error while running AXIS");
}

