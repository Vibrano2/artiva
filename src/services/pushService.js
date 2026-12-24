import { apiClient, fetchWithAuth } from './apiConfig';

/**
 * Web push opt-in (docs/PUSH_NOTIFICATIONS.md).
 * The browser subscription is created with the server's VAPID public key
 * (fetched from /api/notifications/push/status — never hardcoded, so a key
 * rotation only needs the server env changed) and stored server-side
 * against the signed-in user. Honest states throughout: unsupported
 * browser, permission denied, and server-unconfigured are distinct.
 */

export function pushSupported() {
  return typeof window !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window;
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
}

async function currentSubscription() {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

export const PushService = {
  /** { supported, permission, configured, devices, subscribedHere } */
  async getPushState() {
    const res = await apiClient.get('/api/notifications/push/status');
    const server = res.data || {};
    const local = pushSupported() ? await currentSubscription().catch(() => null) : null;
    return {
      supported: pushSupported(),
      permission: pushSupported() ? Notification.permission : 'unsupported',
      configured: server.configured === true,
      publicKey: server.publicKey || null,
      devices: server.devices || 0,
      subscribedHere: Boolean(local),
    };
  },

  async enablePush() {
    if (!pushSupported()) {
      throw new Error('Push notifications are not supported in this browser. On iPhone, add Artiva to your Home Screen first.');
    }
    const res = await apiClient.get('/api/notifications/push/status');
    const { configured, publicKey } = res.data || {};
    if (!configured || !publicKey) {
      throw new Error('Push notifications are not switched on yet. In-app and WhatsApp alerts still work.');
    }
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      throw new Error('Notification permission was not granted. You can allow it in your browser site settings.');
    }
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }
    await apiClient.post('/api/notifications/push/subscribe', {
      subscription: subscription.toJSON(),
    });
    return this.getPushState();
  },

  async disablePush() {
    const subscription = await currentSubscription().catch(() => null);
    if (subscription) {
      // Server first (so a failed request doesn't strand a live endpoint),
      // then the browser subscription itself.
      await fetchWithAuth('/api/notifications/push/subscribe', {
        method: 'DELETE',
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      });
      await subscription.unsubscribe().catch(() => {});
    }
    return this.getPushState();
  },

  async sendTestPush() {
    const res = await apiClient.post('/api/notifications/push/test', {});
    return res.data;
  },
};
