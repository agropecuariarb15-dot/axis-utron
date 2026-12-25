/**
 * Bridge to the native Android SystemAgentPlugin ("ultronsystem") tailored for
 * Xiaomi HyperOS 4.0 on Poco F8 Pro (with graceful fallback on any Android phone).
 */
import { invoke } from '@tauri-apps/api/core';

export type SystemTelemetry = {
  device: {
    manufacturer: string;
    brand: string;
    model: string;
    displayModel: string;
    device: string;
    androidVersion: string;
    sdkInt: number;
    securityPatch: string;
    isXiaomi: boolean;
    isPoco: boolean;
    osLabel: string;
    hyperOsMajor: number;
    hyperOsIncremental: string;
    abi: string;
  };
  battery: {
    level: number;
    charging: boolean;
    chargeSource: string;
    tempC: number;
    voltageMv: number;
    health: string;
    currentMa: number;
  };
  memory: {
    totalMb: number;
    availMb: number;
    totalGb: number;
    availGb: number;
    usedPct: number;
    lowMemory: boolean;
  };
  storage: {
    totalGb: number;
    freeGb: number;
    usedPct: number;
  };
  display: {
    widthPx: number;
    heightPx: number;
    refreshRateHz: number;
    brightnessPct: number;
    autoBrightness: boolean;
    screenTimeoutSec: number;
  };
  network: {
    connected: boolean;
    type: string;
    wifiEnabled: boolean;
    bluetoothEnabled: boolean;
    airplaneMode: boolean;
  };
  audio: {
    mediaPct: number;
    ringPct: number;
    alarmPct: number;
    notifPct: number;
    ringerMode: 'normal' | 'vibrate' | 'silent';
    dndActive: boolean;
  };
  agent: {
    pilotEnabled: boolean;
    foregroundRunning: boolean;
    ignoringBatteryOpt: boolean;
    canWriteSettings: boolean;
    dndAccess: boolean;
    canDrawOverlays: boolean;
    notificationAccess?: boolean;
    notificationsGranted: boolean;
    micGranted?: boolean;
    cameraGranted?: boolean;
    isDefaultAssistant?: boolean;
    torchOn: boolean;
    readinessScore: number;
  };
};

export type CorePermissionResult = {
  micGranted: boolean;
  cameraGranted: boolean;
  notificationsGranted: boolean;
  allGranted: boolean;
};

export type InstalledApp = {
  name: string;
  packageName: string;
  system: boolean;
};

export type NotificationItem = {
  key: string;
  packageName: string;
  appName: string;
  title: string;
  text: string;
  postedAt: number;
};

export type HyperOsTarget =
  | 'autostart'
  | 'battery_saver'
  | 'hyperos_battery'
  | 'hyperos_permissions'
  | 'notification_access'
  | 'app_info'
  | 'accessibility'
  | 'write_settings'
  | 'dnd_access'
  | 'overlay'
  | 'default_assistant'
  | 'developer'
  | 'wifi_panel'
  | 'internet_panel'
  | 'volume_panel'
  | 'nfc_panel'
  | 'security'
  | 'cleaner'
  | 'game_turbo';

export type SystemControlResult = { ok: boolean; said: string; data?: string };

export const getTelemetry = (): Promise<SystemTelemetry | null> =>
  invoke<SystemTelemetry>('plugin:ultronsystem|telemetry').catch(() => null);

export type AxisDoctorCheck = {
  id: string;
  name: string;
  ok: boolean;
  detail: string;
  fixTarget: string;
};

export type AxisDoctorReport = {
  passed: number;
  total: number;
  device: string;
  os: string;
  checks: AxisDoctorCheck[];
};

export const runAxisDoctor = (): Promise<AxisDoctorReport | null> =>
  invoke<AxisDoctorReport>('plugin:ultronsystem|doctor').catch(() => null);

export const requestCorePermissions = (): Promise<CorePermissionResult | null> =>
  invoke<CorePermissionResult>('plugin:ultronsystem|requestCorePermissions').catch(() => null);

export const systemControl = (
  action: string,
  opts: { value?: string; number?: number; lang?: string } = {},
): Promise<SystemControlResult | null> =>
  invoke<SystemControlResult>('plugin:ultronsystem|control', {
    action,
    value: opts.value ?? '',
    number: opts.number ?? -1,
    lang: opts.lang ?? 'es',
  }).catch(() => null);

export const openHyperOsSetting = (
  target: HyperOsTarget,
  packageName = '',
): Promise<{ ok: boolean; said: string } | null> =>
  invoke<{ ok: boolean; said: string }>('plugin:ultronsystem|openHyperOsSetting', {
    target,
    packageName,
  }).catch(() => null);

export const startAgentService = (): Promise<{ running: boolean; said: string } | null> =>
  invoke<{ running: boolean; said: string }>('plugin:ultronsystem|startAgentService').catch(() => null);

export const stopAgentService = (): Promise<{ running: boolean; said: string } | null> =>
  invoke<{ running: boolean; said: string }>('plugin:ultronsystem|stopAgentService').catch(() => null);

export const listApps = (query = '', includeSystem = false): Promise<InstalledApp[]> =>
  invoke<{ apps?: InstalledApp[] }>('plugin:ultronsystem|listApps', { query, includeSystem })
    .then((r) => r?.apps ?? [])
    .catch(() => []);

export const launchApp = (opts: { packageName?: string; name?: string }): Promise<{ ok: boolean; said: string } | null> =>
  invoke<{ ok: boolean; said: string }>('plugin:ultronsystem|launchApp', {
    packageName: opts.packageName ?? '',
    name: opts.name ?? '',
  }).catch(() => null);

export const listNotifications = (limit = 15): Promise<{ enabled: boolean; items: NotificationItem[] }> =>
  invoke<{ enabled?: boolean; items?: NotificationItem[] }>('plugin:ultronsystem|listNotifications', { limit })
    .then((r) => ({ enabled: !!r?.enabled, items: r?.items ?? [] }))
    .catch(() => ({ enabled: false, items: [] }));

export const dismissNotification = (key = 'all'): Promise<{ ok: boolean; said: string } | null> =>
  invoke<{ ok: boolean; said: string }>('plugin:ultronsystem|dismissNotification', { key }).catch(() => null);

/** Compact live device telemetry summary injected into AXIS Android brain. */
export function systemContextNote(t: SystemTelemetry | null): string {
  if (!t) return '';
  return (
    ` Live Android system context: device ${t.device.displayModel} running ${t.device.osLabel}; ` +
    `battery ${t.battery.level}% (${t.battery.charging ? `charging via ${t.battery.chargeSource}` : 'battery'}, ${t.battery.tempC.toFixed(1)}C); ` +
    `RAM ${t.memory.availGb}/${t.memory.totalGb} GB free; storage ${t.storage.freeGb}/${t.storage.totalGb} GB free; ` +
    `display ${t.display.refreshRateHz}Hz, brightness ${t.display.brightnessPct}%; network ${t.network.type}; ` +
    `ringer ${t.audio.ringerMode}${t.audio.dndActive ? ' (DND on)' : ''}; ` +
    `AXIS Control Accessibility ${t.agent.pilotEnabled ? 'ready' : 'off'}, readiness ${t.agent.readinessScore}%.`
  );
}

