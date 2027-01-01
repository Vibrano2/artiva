import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { api } from './api';
import { badgeCount } from './native';
import { t } from './i18n';

// Lazy + guarded: expo-notifications pulls Firebase Messaging native code,
// which has no google-services config in this build yet. Loading it at
// module scope put that native init on the cold-start path; load on first
// use and never let it take the app down.
let _notifications:any=null; let _handlerSet=false;
export function notificationsModule():any{
  if(_notifications) return _notifications;
  try { _notifications=require('expo-notifications'); } catch { return null; }
  if(!_handlerSet){ _handlerSet=true;
    try { _notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true,
      }) as any,
    }); } catch { /* in-app notifications still work */ }
  }
  return _notifications;
}
const Notifications:any=new Proxy({},{get:(_t,prop)=>notificationsModule()?.[prop]});

export type PushResult = { ok: boolean; message: string };
export type PushState = {
  permission: 'granted' | 'denied' | 'undetermined' | 'unknown';
  /** Devices registered on the signed-in account (backend count), null if unknown. */
  devices: number | null;
  /** True when this device's token is stored locally (registered from here). */
  thisDevice: boolean;
  /** True when the build carries an EAS projectId (needed for a push token). */
  projectConfigured: boolean;
};

const TOKEN_KEY = 'artiva.expoPushToken';

function projectId(): string | undefined {
  return (Constants.expoConfig as any)?.extra?.eas?.projectId
    || (Constants as any).easConfig?.projectId || undefined;
}

async function ensureChannel() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Artiva updates',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
    });
  }
}

async function fetchExpoToken(): Promise<string> {
  const pid = projectId();
  const res = await Notifications.getExpoPushTokenAsync(pid ? { projectId: pid } : undefined);
  return res.data;
}

const SETUP_NEEDED =
  'Notifications are allowed, but this build has no push project/FCM config yet, so native delivery cannot register. In-app notifications below work now.';

/**
 * Register this device for native push: permission -> Expo push token ->
 * backend (own uid from auth token). Honest states: no EAS projectId /
 * FCM config means the token request fails and we say so; in-app
 * notifications keep working regardless. The token is kept in SecureStore
 * so sign-out / "turn off" can DELETE exactly this device.
 */
export async function registerForPush(): Promise<PushResult> {
  // Token registration only when the build carries an EAS projectId.
  // Without it (and the FCM config behind it) a token request cannot
  // succeed, so say so honestly instead of prompting then failing.
  if (!projectId()) return { ok: false, message: t(SETUP_NEEDED) };
  try {
    await ensureChannel();
    const perm = await Notifications.requestPermissionsAsync();
    if (perm.status !== 'granted') {
      return { ok: false, message: t('Notification permission not granted on this device. You can allow it in your phone settings.') };
    }
    let token: string;
    try {
      token = await fetchExpoToken();
    } catch {
      return { ok: false, message: t(SETUP_NEEDED) };
    }
    await api('/api/notifications/push/expo-token', {
      method: 'POST', body: { token, platform: Platform.OS },
    });
    await SecureStore.setItemAsync(TOKEN_KEY, token).catch(() => {});
    let devices: number | null = null;
    try {
      const st = await api('/api/notifications/push/expo-status');
      devices = typeof st?.data?.devices === 'number' ? st.data.devices : null;
    } catch { /* registration already succeeded; count is cosmetic */ }
    return {
      ok: true,
      message: devices
        ? `Device registered for push (${devices} device${devices === 1 ? '' : 's'} on your account). Job, payment and message alerts will arrive here.`
        : t('Device registered for push. Job, payment and message alerts will arrive here.'),
    };
  } catch (e: any) {
    return { ok: false, message: e?.message || t('Could not register this device for push.') };
  }
}

/**
 * Silent re-registration after sign-in: only when permission was already
 * granted (never prompts unprompted). Keeps the backend token fresh and
 * re-points this device at the newly signed-in account. Failures are
 * swallowed: the Notifications screen surfaces the honest state.
 */
export async function registerForPushIfPermitted(): Promise<void> {
  if (!projectId()) return;
  try {
    const perm = await Notifications.getPermissionsAsync();
    if (perm.status !== 'granted') return;
    await ensureChannel();
    const token = await fetchExpoToken();
    await api('/api/notifications/push/expo-token', {
      method: 'POST', body: { token, platform: Platform.OS },
    });
    await SecureStore.setItemAsync(TOKEN_KEY, token).catch(() => {});
  } catch { /* no project/FCM config or offline: in-app notifications still work */ }
}

/**
 * Unregister this device. Must run while still signed in (the DELETE is
 * authenticated and own-token only), i.e. before signOut. Best-effort:
 * never blocks sign-out.
 */
export async function unregisterForPush(): Promise<PushResult> {
  try {
    let token = await SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
    if (!token) {
      try { token = await fetchExpoToken(); } catch { token = null; }
    }
    if (!token) return { ok: true, message: t('This device was not registered for push.') };
    const d = await api('/api/notifications/push/expo-token', {
      method: 'DELETE', body: { token },
    });
    await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
    return {
      ok: true,
      message: d?.data?.removed
        ? t('Push turned off on this device. In-app notifications still work.')
        : t('This device was not registered on your account.'),
    };
  } catch (e: any) {
    return { ok: false, message: e?.message || t('Could not turn off push on this device.') };
  }
}

/** Current honest push state for the Notifications screen. */
export async function getPushState(): Promise<PushState> {
  let permission: PushState['permission'] = 'unknown';
  try {
    const perm = await Notifications.getPermissionsAsync();
    permission = perm.status === 'granted' ? 'granted'
      : perm.status === 'denied' ? 'denied' : 'undetermined';
  } catch { /* keep unknown */ }
  let devices: number | null = null;
  try {
    const st = await api('/api/notifications/push/expo-status');
    devices = typeof st?.data?.devices === 'number' ? st.data.devices : null;
  } catch { /* signed out or backend unreachable */ }
  const stored = await SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
  return { permission, devices, thisDevice: !!stored, projectConfigured: !!projectId() };
}

export async function sendTestPush(): Promise<PushResult> {
  try {
    const d = await api('/api/notifications/push/expo-test', { method: 'POST', body: {} });
    const r = d?.data || {};
    if (r.status === 'no-subscriptions') {
      return { ok: false, message: t('No registered device yet. Tap Enable device notifications first.') };
    }
    if (!r.sent) {
      return { ok: false, message: t('The test push could not be delivered. Check this device is registered, then try again.') };
    }
    return { ok: true, message: `Test notification sent to ${r.sent} registered device${r.sent === 1 ? '' : 's'}.` };
  } catch (e: any) {
    return { ok: false, message: e?.message || t('Test push failed.') };
  }
}

/** Sync the OS app-icon badge with the real unread count. Best-effort. */
export async function syncBadge(unread: number): Promise<void> {
  try { await Notifications.setBadgeCountAsync(badgeCount(unread)); } catch { /* unsupported */ }
}
