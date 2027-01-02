'use strict';
/**
 * Web push notifications (VAPID, docs/PUSH_NOTIFICATIONS.md).
 *
 * - Subscriptions are per user + device, stored backend-only in
 *   `pushSubscriptions` (doc id = SHA-256 of the endpoint, so re-subscribing
 *   the same browser upserts instead of duplicating).
 * - Fail closed: with VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY unset, subscribe
 *   and test endpoints answer 503 PUSH_NOT_CONFIGURED and event pushes are
 *   skipped, nothing is ever reported as sent that wasn't. Keys come from
 *   env only; generate a pair with `node scripts/generate-vapid-keys.js`.
 * - Push is a best-effort mirror of the in-app notification created by
 *   services/notifications.js. A push failure NEVER fails or blocks the
 *   job/payment operation that triggered it.
 * - Dead subscriptions (push service answers 404/410) are deleted; other
 *   failures bump failureCount and are kept for the next event.
 *
 * Expo native push (mobile app) rides alongside web push:
 * - Tokens live backend-only in `expoPushTokens` (doc id = SHA-256 of the
 *   token, so re-registering the same device upserts). Own uid only.
 * - The Expo Push API needs no server key; if EXPO_ACCESS_TOKEN is set it
 *   is sent as a Bearer token (Expo "enhanced security") and never logged.
 *   Expo therefore works even when VAPID is unconfigured.
 * - Tickets reporting DeviceNotRegistered prune the token; other ticket
 *   errors bump failureCount. Sending never throws or blocks.
 */
const crypto = require('crypto');
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');

const now = () => fb.FieldValue.serverTimestamp();

// Events worth interrupting the user for. Everything else stays in-app
// (and WhatsApp where a template exists). chat_message is included: it is
// the highest-value "come back" signal and push is free, unlike WhatsApp.
const PUSH_EVENTS = new Set([
  'job_matched', 'job_assigned', 'job_accepted',
  'payment_held_client', 'payment_held_artisan',
  'artisan_en_route', 'artisan_arrived',
  'job_completed_awaiting_confirmation',
  'payout_released', 'refund_issued',
  'chat_message',
  'quote_invited', 'quote_received', 'quote_accepted',
  'dispute_opened', 'dispute_response', 'dispute_resolved',
  'support_reply', 'safety_alert', 'job_reminder',
  'verification_approved', 'verification_rejected',
  'guarantee_claim_update',
]);

const PUSH_TITLES = {
  job_matched: 'New job match',
  job_assigned: 'New job match',
  job_accepted: 'Job accepted',
  payment_held_client: 'Payment held safely',
  payment_held_artisan: 'Payment secured',
  artisan_en_route: 'Artisan on the way',
  artisan_arrived: 'Artisan has arrived',
  job_completed_awaiting_confirmation: 'Confirm job completion',
  payout_released: 'Payout released',
  refund_issued: 'Refund issued',
  chat_message: 'New message',
  quote_invited: 'Quote invitation',
  quote_received: 'New quote received',
  quote_accepted: 'Quote accepted',
  dispute_opened: 'Dispute opened',
  dispute_response: 'Dispute update',
  dispute_resolved: 'Dispute resolved',
  support_reply: 'Support replied',
  safety_alert: 'Safety alert',
  job_reminder: 'Job reminder',
  verification_approved: 'Verification approved',
  verification_rejected: 'Verification update',
  guarantee_claim_update: 'Guarantee claim update',
};

let senderOverride = null;
let expoSenderOverride = null;
let vapidAppliedFor = null;

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
// Expo accepts at most 100 messages per request.
const EXPO_BATCH_SIZE = 100;

function pushConfig() {
  return {
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
    privateKey: process.env.VAPID_PRIVATE_KEY || '',
    subject: process.env.VAPID_SUBJECT
      || (process.env.FRONTEND_URL || '').replace(/\/$/, '')
      || 'https://myartiva.app',
  };
}

function isConfigured() {
  const c = pushConfig();
  return Boolean(c.publicKey && c.privateKey);
}

function requireConfigured() {
  if (!isConfigured()) {
    throw new ApiError(
      503,
      'Push notifications are not configured on the server yet (VAPID keys unset).',
      'PUSH_NOT_CONFIGURED',
    );
  }
}

function subscriptionId(endpoint) {
  return crypto.createHash('sha256').update(String(endpoint)).digest('hex');
}

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

/** Validate a browser PushSubscription JSON; returns the cleaned shape. */
function validateSubscription(input) {
  const endpoint = input?.endpoint;
  const p256dh = input?.keys?.p256dh;
  const auth = input?.keys?.auth;
  let url = null;
  try { url = new URL(String(endpoint || '')); } catch { url = null; }
  const host = url?.hostname?.toLowerCase() || '';
  const allowedHost = host === 'fcm.googleapis.com'
    || host === 'updates.push.services.mozilla.com'
    || host === 'web.push.apple.com'
    || host.endsWith('.notify.windows.com');
  if (!url || url.protocol !== 'https:' || String(endpoint).length > 2048
    || !allowedHost || url.username || url.password
    || (url.port && url.port !== '443')) {
    throw new ApiError(400, 'A valid https push endpoint is required.', 'INVALID_PUSH_SUBSCRIPTION');
  }
  if (!BASE64URL.test(String(p256dh || '')) || String(p256dh).length < 80 || String(p256dh).length > 200
    || !BASE64URL.test(String(auth || '')) || String(auth).length < 16 || String(auth).length > 64) {
    throw new ApiError(400, 'Push subscription keys are missing or malformed.', 'INVALID_PUSH_SUBSCRIPTION');
  }
  return { endpoint: String(endpoint), keys: { p256dh: String(p256dh), auth: String(auth) } };
}

async function subscribe(uid, input, userAgent = '') {
  requireConfigured();
  const sub = validateSubscription(input);
  const id = subscriptionId(sub.endpoint);
  const ref = fb.db.collection('pushSubscriptions').doc(id);
  const existing = await ref.get();
  await ref.set({
    uid,
    endpoint: sub.endpoint,
    keys: sub.keys,
    userAgent: String(userAgent || '').slice(0, 200),
    failureCount: 0,
    ...(existing.exists && existing.data().uid === uid
      ? { createdAt: existing.data().createdAt || now() }
      : { createdAt: now() }),
    updatedAt: now(),
  }, { merge: true });
  return { subscribed: true, subscriptionId: id.slice(0, 12) };
}

/** Remove only the caller's own subscription for this endpoint. */
async function unsubscribe(uid, endpoint) {
  if (!endpoint) throw new ApiError(400, 'endpoint is required.', 'INVALID_PUSH_SUBSCRIPTION');
  const ref = fb.db.collection('pushSubscriptions').doc(subscriptionId(endpoint));
  const snap = await ref.get();
  if (!snap.exists || snap.data().uid !== uid) return { unsubscribed: false };
  await ref.delete();
  return { unsubscribed: true };
}

async function statusFor(uid) {
  const configured = isConfigured();
  let devices = 0;
  if (uid) {
    const snap = await fb.db.collection('pushSubscriptions').where('uid', '==', uid).get();
    devices = snap.size;
  }
  return {
    configured,
    // The public key is not a secret; the browser needs it to subscribe.
    publicKey: configured ? pushConfig().publicKey : null,
    devices,
  };
}

// ExponentPushToken[...] is what current Expo SDKs return;
// ExpoPushToken[...] is the older spelling. Both are accepted.
const EXPO_TOKEN = /^Expo(?:nent)?PushToken\[[A-Za-z0-9._-]+\]$/;
const EXPO_PLATFORMS = new Set(['ios', 'android', 'web']);

/** Validate an Expo push token registration; returns the cleaned shape. */
function validateExpoToken(input) {
  const token = typeof input?.token === 'string' ? input.token.trim() : '';
  if (!EXPO_TOKEN.test(token) || token.length > 512) {
    throw new ApiError(400, 'A valid Expo push token is required.', 'INVALID_EXPO_PUSH_TOKEN');
  }
  const platform = typeof input?.platform === 'string'
    ? input.platform.trim().toLowerCase() : '';
  return { token, platform: EXPO_PLATFORMS.has(platform) ? platform : 'unknown' };
}

function expoTokenId(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

async function registerExpoToken(uid, input) {
  const { token, platform } = validateExpoToken(input);
  const id = expoTokenId(token);
  const ref = fb.db.collection('expoPushTokens').doc(id);
  const existing = await ref.get();
  await ref.set({
    uid,
    token,
    platform,
    failureCount: 0,
    // Same device re-registering keeps its original createdAt; a device
    // that switched accounts is taken over by the new uid.
    ...(existing.exists && existing.data().uid === uid
      ? { createdAt: existing.data().createdAt || now() }
      : { createdAt: now() }),
    updatedAt: now(),
  }, { merge: true });
  return { registered: true, platform, tokenId: id.slice(0, 12) };
}

/** Remove only the caller's own Expo token. */
async function removeExpoToken(uid, token) {
  const { token: clean } = validateExpoToken({ token });
  const ref = fb.db.collection('expoPushTokens').doc(expoTokenId(clean));
  const snap = await ref.get();
  if (!snap.exists || snap.data().uid !== uid) return { removed: false };
  await ref.delete();
  return { removed: true };
}

async function expoStatusFor(uid) {
  let devices = 0;
  if (uid) {
    const snap = await fb.db.collection('expoPushTokens').where('uid', '==', uid).get();
    devices = snap.size;
  }
  // Expo Push API needs no server key, so this is always configured.
  return { configured: true, devices, registered: devices > 0 };
}

async function defaultExpoSender(messages) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'Accept-Encoding': 'gzip, deflate',
  };
  // Optional enhanced-security token; env only, never logged.
  if (process.env.EXPO_ACCESS_TOKEN) {
    headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
  }
  const res = await fetch(EXPO_PUSH_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify(messages),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = payload?.errors?.[0]?.message || `HTTP ${res.status}`;
    const err = new Error(`Expo push request failed: ${String(detail).slice(0, 200)}`);
    err.statusCode = res.status;
    throw err;
  }
  const tickets = payload?.data;
  return Array.isArray(tickets) ? tickets : (tickets ? [tickets] : []);
}

/**
 * Push one payload to every Expo device the user registered. Never throws.
 * Returns { status, sent, failed, removed } with the same status semantics
 * as sendPushToUser (minus skipped-unconfigured: Expo needs no server key).
 */
async function sendExpoToUser(uid, { title, body, url = '/', event = null, jobId = null } = {}) {
  try {
    if (!uid) return { status: 'failed', sent: 0, failed: 0, removed: 0 };
    const snap = await fb.db.collection('expoPushTokens').where('uid', '==', uid).get();
    if (snap.empty) return { status: 'no-subscriptions', sent: 0, failed: 0, removed: 0 };

    const send = expoSenderOverride || defaultExpoSender;
    let sent = 0; let failed = 0; let removed = 0;
    for (let i = 0; i < snap.docs.length; i += EXPO_BATCH_SIZE) {
      const chunk = snap.docs.slice(i, i + EXPO_BATCH_SIZE);
      const messages = chunk.map((doc) => ({
        to: doc.data().token,
        title: String(title || 'Artiva').slice(0, 120),
        body: String(body || '').slice(0, 240),
        data: {
          event,
          jobId,
          url: typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.includes('\\') ? url : '/',
        },
        channelId: 'default',
        priority: 'high',
        ttl: 60 * 60 * 24, // a day-old job alert is stale; drop after that
        sound: 'default',
      }));
      let tickets = null;
      try {
        tickets = await send(messages);
      } catch (err) {
        // Whole batch failed (network / Expo outage): keep every token.
        failed += chunk.length;
        Logger.warn(`Expo push to uid ${uid} failed: ${String(err.message).slice(0, 200)}`);
        for (const doc of chunk) {
          await doc.ref.update({
            failureCount: (Number(doc.data().failureCount) || 0) + 1,
            lastFailureAt: now(), updatedAt: now(),
          }).catch(() => {});
        }
        continue;
      }
      for (let j = 0; j < chunk.length; j++) {
        const doc = chunk[j];
        const ticket = Array.isArray(tickets) ? tickets[j] : null;
        if (ticket?.status === 'ok') {
          sent++;
          await doc.ref.update({ lastSuccessAt: now(), failureCount: 0, updatedAt: now() }).catch(() => {});
        } else if (ticket?.details?.error === 'DeviceNotRegistered') {
          // App uninstalled / token rotated: prune it.
          await doc.ref.delete().catch(() => {});
          removed++;
        } else {
          failed++;
          const reason = ticket?.details?.error || ticket?.message || 'no ticket';
          Logger.warn(`Expo push to uid ${uid} failed: ${String(reason).slice(0, 200)}`);
          await doc.ref.update({
            failureCount: (Number(doc.data().failureCount) || 0) + 1,
            lastFailureAt: now(), updatedAt: now(),
          }).catch(() => {});
        }
      }
    }
    const status = sent && !failed ? 'sent' : sent ? 'partial' : 'failed';
    return { status, sent, failed, removed };
  } catch (err) {
    Logger.warn(`Expo push for uid ${uid} failed: ${err.message}`);
    return { status: 'failed', sent: 0, failed: 0, removed: 0 };
  }
}

function defaultSender() {
  if (senderOverride) return senderOverride;
  // Lazy require so tests (and unconfigured deploys) never load web-push.
  const webpush = require('web-push');
  const c = pushConfig();
  const fingerprint = `${c.subject}|${c.publicKey}`;
  if (vapidAppliedFor !== fingerprint) {
    webpush.setVapidDetails(c.subject, c.publicKey, c.privateKey);
    vapidAppliedFor = fingerprint;
  }
  return (subscription, payload) => webpush.sendNotification(subscription, payload, {
    TTL: 60 * 60 * 24, // a day-old job alert is stale; drop after that
    urgency: 'high',
  });
}

/**
 * Push one payload to every device the user subscribed. Never throws.
 * Returns { status, sent, failed, removed } where status is
 * sent | partial | failed | no-subscriptions | skipped-unconfigured.
 */
async function sendPushToUser(uid, { title, body, url = '/', event = null, jobId = null } = {}) {
  try {
    if (!uid) return { status: 'failed', sent: 0, failed: 0, removed: 0 };
    if (!isConfigured() && !senderOverride) {
      return { status: 'skipped-unconfigured', sent: 0, failed: 0, removed: 0 };
    }
    const snap = await fb.db.collection('pushSubscriptions').where('uid', '==', uid).get();
    if (snap.empty) return { status: 'no-subscriptions', sent: 0, failed: 0, removed: 0 };

    const payload = JSON.stringify({
      title: String(title || 'Artiva').slice(0, 120),
      body: String(body || '').slice(0, 240),
      url: typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.includes('\\') ? url : '/',
      event, jobId,
      icon: '/icons/pwa/icon-192.png',
      badge: '/icons/pwa/icon-192.png',
    });
    const send = defaultSender();
    let sent = 0; let failed = 0; let removed = 0;
    for (const doc of snap.docs) {
      const data = doc.data();
      try {
        validateSubscription({ endpoint: data.endpoint, keys: data.keys });
        await send({ endpoint: data.endpoint, keys: data.keys }, payload);
        sent++;
        await doc.ref.update({ lastSuccessAt: now(), failureCount: 0, updatedAt: now() }).catch(() => {});
      } catch (err) {
        const statusCode = err?.statusCode || err?.status || null;
        if (statusCode === 404 || statusCode === 410) {
          // Browser unsubscribed / endpoint expired: prune it.
          await doc.ref.delete().catch(() => {});
          removed++;
        } else {
          failed++;
          Logger.warn(`Push to uid ${uid} failed (${statusCode || 'network'}): ${String(err.message).slice(0, 200)}`);
          await doc.ref.update({
            failureCount: (Number(data.failureCount) || 0) + 1,
            lastFailureAt: now(), updatedAt: now(),
          }).catch(() => {});
        }
      }
    }
    const status = sent && !failed ? 'sent' : sent ? 'partial' : 'failed';
    return { status, sent, failed, removed };
  } catch (err) {
    Logger.warn(`Push for uid ${uid} failed: ${err.message}`);
    return { status: 'failed', sent: 0, failed: 0, removed: 0 };
  }
}

/**
 * Mirror an in-app notification event to push. Called by
 * services/notifications.js after the in-app doc is created (dedupe there
 * means replays never double-push). Never throws.
 */
async function notifyPush({ uid, event, message, jobId = null }) {
  // User device-push preference: explicit opt-out stops web + native push.
  // In-app notifications are created before this mirror and stay untouched.
  try {
    const userSnap = await fb.db.collection('users').doc(uid).get();
    // Batch 9 category preferences: explicit false mutes that category's
    // push mirror only; in-app notifications always arrive.
    const category = event === 'chat_message' ? 'messages'
      : String(event).startsWith('quote_') ? 'quotes'
      : ['payment_held_client', 'payment_held_artisan', 'payout_released', 'refund_issued'].includes(event) ? 'payments'
      : event === 'support_reply' ? 'support' : 'job_updates';
    if (userSnap.exists && (userSnap.data().pushOptIn === false
      || userSnap.data().notificationCategories?.[category] === false)) {
      return {
        status: 'skipped-opted-out', sent: 0, failed: 0, removed: 0,
        web: { status: 'skipped-opted-out', sent: 0, failed: 0, removed: 0 },
        expo: { status: 'skipped-opted-out', sent: 0, failed: 0, removed: 0 },
      };
    }
  } catch { /* preference read failure never blocks a job alert */ }
  if (!PUSH_EVENTS.has(event)) {
    return {
      status: 'in-app-only', sent: 0, failed: 0, removed: 0,
      web: { status: 'in-app-only', sent: 0, failed: 0, removed: 0 },
      expo: { status: 'in-app-only', sent: 0, failed: 0, removed: 0 },
    };
  }
  const payload = {
    title: PUSH_TITLES[event] || 'Artiva update',
    body: message || '',
    url: '/',
    event,
    jobId,
  };
  // Web and native are independent mirrors; neither blocks the other and
  // neither ever throws.
  const [web, expo] = await Promise.all([
    sendPushToUser(uid, payload),
    sendExpoToUser(uid, payload),
  ]);
  const sent = web.sent + expo.sent;
  const failed = web.failed + expo.failed;
  const removed = web.removed + expo.removed;
  let status;
  if (sent) {
    status = failed ? 'partial' : 'sent';
  } else if (web.status === 'skipped-unconfigured' && expo.status === 'no-subscriptions') {
    // Preserve the old honest state: nothing could be sent anywhere.
    status = 'skipped-unconfigured';
  } else if (web.status === 'no-subscriptions' && expo.status === 'no-subscriptions') {
    status = 'no-subscriptions';
  } else {
    status = 'failed';
  }
  return { status, sent, failed, removed, web, expo };
}

module.exports = {
  PUSH_EVENTS,
  PUSH_TITLES,
  pushConfig,
  isConfigured,
  requireConfigured,
  validateSubscription,
  subscriptionId,
  subscribe,
  unsubscribe,
  statusFor,
  sendPushToUser,
  EXPO_PUSH_URL,
  validateExpoToken,
  expoTokenId,
  registerExpoToken,
  removeExpoToken,
  expoStatusFor,
  sendExpoToUser,
  notifyPush,
  _setSenderForTests(fn) { senderOverride = fn; },
  _setExpoSenderForTests(fn) { expoSenderOverride = fn; },
  _resetForTests() { senderOverride = null; expoSenderOverride = null; vapidAppliedFor = null; },
};
