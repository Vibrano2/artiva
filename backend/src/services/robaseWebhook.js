'use strict';
/**
 * Robase webhook handler (docs/OTP_SMS.md, https://robase.dev/agents.md §8).
 *
 * Delivery-status events for OTP/SMS plus credit-balance alerts. Rules:
 * - Verify hex HMAC-SHA256 of the RAW body with ROBASE_WEBHOOK_SECRET
 *   against X-Robase-Signature, constant-time. No secret -> 503,
 *   bad signature -> 401, never process unverified events.
 * - No event id exists: dedupe on event + data.id (credit events have
 *   no data.id, so event + workspace_id + timestamp). A replayed
 *   delivery is acked 200 and processed zero extra times.
 * - Store hashes only: data.id and phone number are sha256-hashed
 *   (otpIdHash matches phoneOtps.otpIdHash, so OTP events link back to
 *   the send record), phone last-4 for support. No code exists in the
 *   payload and none is stored.
 * - OTP events update deliveryStatus on the matching phoneOtps doc;
 *   they never delete it or mark a phone verified: sign-in still
 *   requires the user to enter the code through verify-otp.
 * - Credit events are audit-logged so low/exhausted balance is visible
 *   server-side; no balance is mutated here.
 */
const crypto = require('crypto');
const fb = require('../config/firebase');
const { auditAdmin } = require('./adminAudit');
const { Logger } = require('../utils/logger');

const KNOWN_EVENTS = new Set([
  'otp.sent', 'otp.delivered', 'otp.verified', 'otp.expired', 'otp.failed',
  'sms.sent', 'sms.delivered', 'sms.failed', 'sms.blocked',
  'sms.batch.completed', 'sms.batch.held',
  'credit_balance.low', 'credit_balance.exhausted', 'credit_balance.topped_up',
]);

let nowMs = () => Date.now();

function webhookSecret() {
  return String(process.env.ROBASE_WEBHOOK_SECRET || '').trim();
}

function isConfigured() {
  return webhookSecret().length > 0;
}

/** Constant-time hex HMAC-SHA256 check over the raw body bytes. */
function verifySignature(rawBody, signatureHeader) {
  const secret = webhookSecret();
  if (!secret || !signatureHeader || !rawBody || rawBody.length === 0) return false;
  const expected = Buffer.from(
    crypto.createHmac('sha256', secret).update(rawBody).digest('hex'),
  );
  const provided = Buffer.from(String(signatureHeader).trim().toLowerCase());
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
}

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

/** Dedupe identity: event + data.id, credit events fall back to workspace+timestamp. */
function dedupeKeyOf(payload) {
  const data = payload?.data || {};
  const identity = data.id || `${data.workspace_id || 'unknown'}:${payload?.timestamp || ''}`;
  return sha256(`robase:${payload?.event}:${identity}`);
}

/**
 * Process one verified payload. Resolves {duplicate, event, linked}.
 * Throws on storage failure so the route answers 5xx and Robase
 * retries (up to 3 attempts); the claim is rolled back first so the
 * retry reprocesses instead of being deduped away.
 */
async function handleEvent(payload) {
  const event = String(payload?.event || '');
  const data = (payload && typeof payload.data === 'object' && payload.data) || {};
  const now = nowMs();
  const dedupeKey = dedupeKeyOf(payload);
  const eventRef = fb.db.collection('robaseWebhookEvents').doc(dedupeKey);

  const phone = typeof data.phone_number === 'string' ? data.phone_number : null;
  const record = {
    provider: 'robase',
    event,
    known: KNOWN_EVENTS.has(event),
    dataIdHash: data.id ? sha256(data.id) : null,
    workspaceIdHash: data.workspace_id ? sha256(data.workspace_id) : null,
    phoneHash: phone ? sha256(phone) : null,
    phoneLast4: phone ? phone.replace(/\D/g, '').slice(-4) : null,
    countryCode: typeof data.country_code === 'string' ? data.country_code : null,
    status: typeof data.status === 'string' ? data.status : null,
    creditCost: Number.isFinite(data.credit_cost) ? data.credit_cost : null,
    eventTimestamp: typeof payload?.timestamp === 'string' ? payload.timestamp : null,
    receivedAt: now,
    processedAt: null,
  };

  // Claim transactionally: first delivery wins, replays are duplicates.
  const claimed = await fb.db.runTransaction(async (tx) => {
    const snap = await tx.get(eventRef);
    if (snap.exists) return false;
    tx.set(eventRef, record);
    return true;
  });
  if (!claimed) return { duplicate: true, event, linked: false };

  try {
    let linked = false;
    if (event.startsWith('otp.') && record.dataIdHash) {
      const snap = await fb.db.collection('phoneOtps')
        .where('otpIdHash', '==', record.dataIdHash).limit(1).get();
      if (!snap.empty) {
        await snap.docs[0].ref.update({
          deliveryStatus: record.status || event.slice('otp.'.length),
          lastWebhookEvent: event,
          deliveryUpdatedAt: now,
        });
        linked = true;
      }
    }
    if (event.startsWith('credit_balance.')) {
      Logger.warn(`Robase ${event} (workspace hash ${record.workspaceIdHash?.slice(0, 8) || 'unknown'})`);
    } else {
      Logger.info(`Robase webhook ${event} ...${record.phoneLast4 || '----'} linked=${linked}`);
    }
    await eventRef.update({ processedAt: nowMs(), linked });
    await auditAdmin(null, 'robase.webhook', {
      event,
      dataIdHash: record.dataIdHash,
      phoneLast4: record.phoneLast4,
      status: record.status,
      linked,
    });
    return { duplicate: false, event, linked };
  } catch (err) {
    // Roll the claim back so Robase's retry can reprocess.
    await eventRef.delete().catch(() => {});
    throw err;
  }
}

module.exports = {
  KNOWN_EVENTS,
  isConfigured,
  verifySignature,
  dedupeKeyOf,
  handleEvent,
  _setDepsForTests({ now } = {}) { if (now) nowMs = now; },
  _resetForTests() { nowMs = () => Date.now(); },
};
