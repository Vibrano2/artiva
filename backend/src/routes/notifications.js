const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const NotificationService = require('../services/notifications');
const PushService = require('../services/push');
const Consent = require('../services/consent');
const Batch9 = require('../services/batch9');
const { unsubscribeLimiter, pushLimiter } = require('../middleware/security');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');

/** Own alert preferences: WhatsApp (artisan) + device push (auth; uid from token). */
router.get('/preferences', requireAuth, asyncHandler(async (req, res) => {
  const prefs = await NotificationService.getPreferences(req.user.uid);
  const fb = require('../config/firebase');
  const snap = await fb.db.collection('users').doc(req.user.uid).get();
  return res.json({ success: true, data: { ...prefs, categories: Batch9.categoryPrefs(snap.exists ? snap.data() : {}) } });
}));

/* Batch 9: own notification list/detail/mark-read + category prefs. */
router.get('/inbox', requireAuth, asyncHandler(async (req, res) => {
  const data = await Batch9.listNotifications(req.user.uid, { limit: req.query.limit });
  return res.json({ success: true, count: data.notifications.length, data });
}));
router.get('/inbox/:id', requireAuth, asyncHandler(async (req, res) => {
  return res.json({ success: true, data: { notification: await Batch9.getNotification(req.user.uid, req.params.id) } });
}));
router.post('/inbox/:id/read', requireAuth, asyncHandler(async (req, res) => {
  return res.json({ success: true, data: { notification: await Batch9.markNotificationRead(req.user.uid, req.params.id) } });
}));
router.patch('/preferences/categories', requireAuth, asyncHandler(async (req, res) => {
  return res.json({ success: true, data: await Batch9.setCategoryPreferences(req.user.uid, req.body || {}) });
}));

router.patch('/preferences', requireAuth, asyncHandler(async (req, res) => {
  const { whatsappOptIn, pushOptIn } = req.body || {};
  if (typeof whatsappOptIn !== 'boolean' && typeof pushOptIn !== 'boolean') {
    throw new ApiError(400, 'whatsappOptIn or pushOptIn must be a boolean');
  }
  const prefs = await NotificationService.setPreferences(req.user.uid, whatsappOptIn, pushOptIn);
  return res.json({ success: true, data: prefs });
}));

/**
 * Web push (docs/PUSH_NOTIFICATIONS.md). Status carries the VAPID public
 * key (not a secret) + the caller's subscribed-device count. Subscribe /
 * unsubscribe only ever touch the caller's own uid (from the token).
 * Unconfigured VAPID = status configured:false and 503 on subscribe/test.
 */
router.get('/push/status', requireAuth, asyncHandler(async (req, res) => {
  return res.json({ success: true, data: await PushService.statusFor(req.user.uid) });
}));

router.post('/push/subscribe', requireAuth, pushLimiter, asyncHandler(async (req, res) => {
  const result = await PushService.subscribe(
    req.user.uid, req.body?.subscription || req.body, req.headers['user-agent'],
  );
  return res.json({ success: true, data: result });
}));

router.delete('/push/subscribe', requireAuth, pushLimiter, asyncHandler(async (req, res) => {
  const result = await PushService.unsubscribe(req.user.uid, req.body?.endpoint);
  return res.json({ success: true, data: result });
}));

/** Test push to the caller's own devices only (owner verification aid). */
router.post('/push/test', requireAuth, pushLimiter, asyncHandler(async (req, res) => {
  PushService.requireConfigured();
  const result = await PushService.sendPushToUser(req.user.uid, {
    title: 'Artiva test notification',
    body: 'Push notifications are working on this device.',
    url: '/', event: 'push_test',
  });
  return res.json({ success: true, data: result });
}));

/**
 * Expo native push (mobile app, docs/PUSH_NOTIFICATIONS.md). The Expo Push
 * API needs no server key, so registration/status/test work even when
 * VAPID web push is unconfigured. Tokens are only ever touched for the
 * caller's own uid (from the token).
 */
router.get('/push/expo-status', requireAuth, asyncHandler(async (req, res) => {
  return res.json({ success: true, data: await PushService.expoStatusFor(req.user.uid) });
}));

router.post('/push/expo-token', requireAuth, pushLimiter, asyncHandler(async (req, res) => {
  const result = await PushService.registerExpoToken(req.user.uid, req.body || {});
  return res.json({ success: true, data: result });
}));

router.delete('/push/expo-token', requireAuth, pushLimiter, asyncHandler(async (req, res) => {
  const result = await PushService.removeExpoToken(req.user.uid, req.body?.token);
  return res.json({ success: true, data: result });
}));

/** Test Expo push to the caller's own registered devices only. */
router.post('/push/expo-test', requireAuth, pushLimiter, asyncHandler(async (req, res) => {
  const result = await PushService.sendExpoToUser(req.user.uid, {
    title: 'Artiva test notification',
    body: 'Push notifications are working on this device.',
    url: '/', event: 'push_test',
  });
  return res.json({ success: true, data: result });
}));

/**
 * Marketing consent (items 21-23): explicit opt-in per channel
 * (email/whatsapp/sms), default off, own record only (uid from token).
 * This never affects transactional job/payment/support messages.
 */
router.get('/consent', requireAuth, asyncHandler(async (req, res) => {
  const consent = await Consent.getMarketingConsent(req.user.uid);
  return res.json({ success: true, data: consent });
}));

router.patch('/consent', requireAuth, asyncHandler(async (req, res) => {
  const consent = await Consent.setMarketingConsent(req.user.uid, req.body || {}, {
    source: 'app',
    email: req.user.email || null,
    phone: req.user.phone_number || null,
  });
  return res.json({ success: true, data: consent });
}));

/**
 * Public unsubscribe for marketing email links: signed token only
 * (channel + address hash, no raw PII). Invalid token = 400, and with no
 * UNSUBSCRIBE_SECRET/FILE_LINK_SECRET configured no token can verify
 * (fail closed). Rate-limited per IP.
 */
router.post('/unsubscribe', unsubscribeLimiter, asyncHandler(async (req, res) => {
  const result = await Consent.applyUnsubscribeToken(req.body?.token || req.query?.token);
  return res.json({
    success: true,
    message: `You have been unsubscribed from marketing ${result.channel} messages. Transactional messages about your own jobs are unaffected.`,
    data: result,
  });
}));

/**
 * Meta WhatsApp webhook.
 * GET: subscription verification handshake (WHATSAPP_VERIFY_TOKEN).
 * POST: delivery status callbacks + inbound STOP/START. When
 * WHATSAPP_APP_SECRET is set, an invalid x-hub-signature-256 fails closed.
 */
router.get('/whatsapp/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expected = NotificationService.whatsappConfig().verifyToken;
  if (mode === 'subscribe' && expected && token === expected) {
    return res.status(200).send(String(challenge || ''));
  }
  return res.status(403).json({ success: false, error: 'Verification failed' });
});

router.post('/whatsapp/webhook', asyncHandler(async (req, res) => {
  const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
  if (!NotificationService.verifyMetaSignature(rawBody, req.headers['x-hub-signature-256'])) {
    Logger.warn('Invalid WhatsApp webhook signature rejected');
    require('../services/securityDetection').captureWebhookSignatureFailure(req, 'meta_whatsapp');
    return res.status(401).json({ success: false, error: 'Invalid signature' });
  }
  // Ack fast; processing errors are logged, never surfaced to Meta as retries
  // that would re-deliver STOP/START (handling is idempotent anyway).
  try {
    const result = await NotificationService.handleWebhookPayload(req.body);
    return res.status(200).json({ received: true, ...result });
  } catch (err) {
    Logger.error(`WhatsApp webhook processing failed: ${err.message}`);
    return res.status(200).json({ received: true, processed: false });
  }
}));

module.exports = router;
