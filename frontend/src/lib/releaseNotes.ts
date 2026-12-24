/**
 * What changed in each version of the phone app, newest first. It ships inside the app, so
 * "What's new" works without internet. A test fails when the app's version has no notes here.
 */
export type Notes = { version: string; items: [title: string, text: string][] };

export const NOTES: Notes[] = [
  {
    version: '1.3.0',
    items: [
      ['Fixed microphone speech recognition on HyperOS 4.0', 'Explicit speech engine selection that never binds our own assistant stub, normalizes Spanish locales, captures partial speech, and automatically falls back to Android on-device offline recognition on network errors.'],
      ['Axis Pro and Pilot fully unlocked natively', 'Removed donation and supporter key popups. Axis Pilot now activates in one tap with full HyperOS 4.0 controls unified under Axis Pro.'],
      ['Modern AI Voice Library with native streaming flow', '8 curated voice profiles (Ultron Neural, Ultron Prime, Axis Neural, Nova Neural, Orion Pro, Aria Fluid, Sentinel Calm, and Ultra-Fast Native), device HD neural voice selector, studio warmth DSP, and optional 24 kHz OpenAI PCM streaming.'],
      ['Startup HyperOS 4.0 Approval Center', 'Guided first-run permission wizard covering microphone, camera, notifications, Restricted Settings, Accessibility Axis Pilot, AutoStart, Battery, System Settings, DND, Notifications Access, and Default Digital Assistant.'],
    ],
  },
  {
    version: '1.2.1',
    items: [
      ['Authentic Ultron metallic voice on Android', 'Ported OpenUltron’s deep metallic DSP engine (118 Hz comb mask resonance, 21 ms voice layering, 260 Hz sub-bass, and 46 Hz ring modulation) directly to Android offline, with Spanish male voice selection and a Test Ultron voice button in Settings.'],
      ['Accurate Android local model awareness', 'Fixed the standalone Android prompt so Ultron knows it runs natively on your phone with optional offline Gemma 4 E2B (Settings, AI and keys) rather than PC OmniRoute.'],
      ['Axis Utron branding', 'Refined the single-line HyperOS Agent header and Axis Utron app identity.'],
    ],
  },
  {
    version: '1.2.0',
    items: [
      ['Personal Android System Agent (HyperOS 4.0)', 'Live Poco F8 Pro / Xiaomi HyperOS 4.0 telemetry, direct brightness, DND, ringer, screenshot, lock, Control Center tile, and persistent background service.'],
      ['OpenPhoneUse engine upgrades', 'EdgeGuard gesture protection, window occlusion awareness, clickable parent escalation, Android 13+ cache clearing, tap-to-focus typing, long-click, pinch zoom, visual touch marks, and screen keep-awake during Pilot runs.'],
      ['Default Digital Assistant and Notifications', 'Selectable as your Android system assistant (power-button launch) plus privacy-masked notification reader and cleaner.'],
      ['Bilingual Spanish and English', 'Instant offline system commands, safety guards, and voice settings in Spanish and English.'],
    ],
  },
  {
    version: '1.0.6',
    items: [
      ['Updates from inside the app', 'Ultron tells you when a new version is out and installs it when you say so. Look yourself in Settings, About and help.'],
      ['New Settings', 'Every topic has its own page. Your AI keys are under AI and keys.'],
      ['The voice you choose', 'Male or female now also applies when Ultron speaks with your phone’s own voices.'],
      ['Your language', 'Ultron answers in the language you speak, English or Hindi.'],
      ['Your own look', 'The neural orb is the default. Choose another in Settings, Look and theme, or say “humanoid mode” and “orb mode”.'],
      ['A quicker Pilot', 'It opens the app you name at once and no longer waits for a busy AI at every step. It also swipes through video feeds and does every part of a longer request.'],
      ['Fixed', 'The humanoid no longer stays black on phones short of memory, and the chat never claims it took a picture or sent a message.'],
    ],
  },
  {
    version: '1.0.4',
    items: [
      ['Pilot works inside apps', 'It taps, scrolls and writes, and asks before it posts, sends, buys or deletes.'],
      ['Answers without your PC', 'Weather, news and web search.'],
      ['Memory', 'Say “Remember that I park on level 3”. Later ask “Where did I park?”'],
      ['Timers, alarms and reminders', 'They also work when your clock app only takes alarms.'],
    ],
  },
  {
    version: '1.0.3',
    items: [['Instant commands', 'Alarms, timers, music, volume, flashlight, calls and opening apps, without an AI key.']],
  },
  {
    version: '1.0.2',
    items: [
      ['Pilot', 'Tap the crosshair and say what to do. Ultron taps and types for you.'],
      ['Safer keys', 'Your AI keys are encrypted on the phone.'],
    ],
  },
  {
    version: '1.0.1',
    items: [['Ultron on your phone', 'Talk, type or show it something with the camera. On its own, or linked to your PC.']],
  },
];

const SEEN = 'ultron.notes.seen';

/** The notes to show once after an update. A first install has nothing to compare, so it gets none. */
export function unseenNotes(version: string): Notes | null {
  const mine = version.split('-')[0];
  if (!mine || localStorage.getItem(SEEN) === mine) return null;
  const usedBefore = localStorage.getItem(SEEN) || localStorage.getItem('ultron.setup') || localStorage.getItem('ultron.settings');
  const notes = NOTES.find((n) => n.version === mine);
  if (usedBefore && notes) return notes;
  notesSeen(mine);
  return null;
}
export const notesSeen = (version: string) => localStorage.setItem(SEEN, version.split('-')[0]);
