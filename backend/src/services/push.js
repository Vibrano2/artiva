'use strict';
/**
 * Web push notifications (VAPID, docs/PUSH_NOTIFICATIONS.md).
 *
 * - Subscriptions are per user + device, stored backend-only in
 *   `pushSubscriptions` (doc id = SHA-256 of the endpoint, so re-subscribing
 *   the same browser upserts instead of duplicating).
 * - Fail closed: with VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY unset, subscribe
 *   and test endpoints answer 503 PUSH_NOT_CONFIGURED and event pushes are
 *   skipped — nothing is ever reported as sent that wasn't. Keys come from
 *   env only; generate a pair with `node scripts/generate-vapid-keys.js`.
 * - Push is a best-effort mirror of the in-app notification created by
 *   services/notifications.js. A push failure NEVER fails or blocks the
 *   job/payment operation that triggered it.
 * - Dead subscriptions (push service answers 404/410) are deleted; other
 *   failures bump failureCount and are kept for the next event.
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
let vapidAppliedFor = null;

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
  if (!url || url.protocol !== 'https:' || String(endpoint).length > 2048) {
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
      url: typeof url === 'string' && url.startsWith('/') ? url : '/',
      event, jobId,
      icon: '/icons/pwa/icon-192.png',
      badge: '/icons/pwa/icon-192.png',
    });
    const send = defaultSender();
    let sent = 0; let failed = 0; let removed = 0;
    for (const doc of snap.docs) {
      const data = doc.data();
      try {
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
  if (!PUSH_EVENTS.has(event)) return { status: 'in-app-only', sent: 0, failed: 0, removed: 0 };
  return sendPushToUser(uid, {
    title: PUSH_TITLES[event] || 'Artiva update',
    body: message || '',
    url: '/',
    event,
    jobId,
  });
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
  notifyPush,
  _setSenderForTests(fn) { senderOverride = fn; },
  _resetForTests() { senderOverride = null; vapidAppliedFor = null; },
};
