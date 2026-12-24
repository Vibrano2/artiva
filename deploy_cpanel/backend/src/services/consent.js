'use strict';
/**
 * Marketing consent + suppression (launch checklist items 21-23).
 *
 * Transactional vs marketing split:
 * - Transactional messages (job/payment/support updates about the user's
 *   own activity) are NOT marketing. WhatsApp transactional alerts keep
 *   their existing opt-in model (services/notifications.js, STOP/START).
 *   Nothing in this module blocks them.
 * - Marketing messages (promos, re-engagement, newsletters) require
 *   explicit opt-in per channel (email / whatsapp / sms), default OFF,
 *   and must honour the suppression list. There is currently NO marketing
 *   sender and NO email sender in the backend; this module is the record
 *   any future sender MUST check via canSendMarketing() before sending,
 *   and every marketing email must carry an unsubscribe link built with
 *   makeUnsubscribeToken().
 *
 * Suppression addresses are stored only as SHA-256 hashes of the
 * normalized address, so the list itself is not a PII leak.
 */
const crypto = require('crypto');
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');

const CHANNELS = ['email', 'whatsapp', 'sms'];
const now = () => fb.FieldValue.serverTimestamp();

function normalizeAddress(channel, address) {
  const raw = String(address || '').trim().toLowerCase();
  if (channel === 'email') return raw;
  // Phone channels: digits only, Nigerian local 0xxxxxxxxxx -> 234xxxxxxxxxx.
  let digits = raw.replace(/\D/g, '');
  if (/^0\d{10}$/.test(digits)) digits = `234${digits.slice(1)}`;
  return digits;
}

function addressHash(channel, address) {
  return crypto.createHash('sha256')
    .update(`${channel}:${normalizeAddress(channel, address)}`).digest('hex');
}

function assertChannel(channel) {
  if (!CHANNELS.includes(channel)) {
    throw new ApiError(400, `channel must be one of: ${CHANNELS.join(', ')}`, 'INVALID_CHANNEL');
  }
}

/** Current marketing consent for a user; every channel defaults to false. */
async function getMarketingConsent(uid) {
  const snap = await fb.db.collection('users').doc(uid).get();
  const stored = (snap.exists && snap.data().marketingConsent) || {};
  return {
    email: stored.email === true,
    whatsapp: stored.whatsapp === true,
    sms: stored.sms === true,
    updated_at: stored.updatedAt || null,
    source: stored.source || null,
  };
}

/**
 * Record a consent change: updates users.marketingConsent and appends an
 * immutable consentRecords entry (who/what/when/source) for audit.
 * Granting consent also lifts a suppression for that user's address on
 * that channel (a fresh explicit opt-in supersedes an old unsubscribe);
 * revoking adds one when the address is known.
 */
async function setMarketingConsent(uid, changes, { source = 'app', email = null, phone = null } = {}) {
  const updates = {};
  for (const channel of CHANNELS) {
    if (typeof changes?.[channel] === 'boolean') updates[channel] = changes[channel];
  }
  if (!Object.keys(updates).length) {
    throw new ApiError(400, 'Send at least one of email/whatsapp/sms as a boolean.', 'INVALID_CONSENT');
  }
  const current = await getMarketingConsent(uid);
  const next = { ...current, ...updates };
  await fb.db.collection('users').doc(uid).set({
    marketingConsent: {
      email: next.email, whatsapp: next.whatsapp, sms: next.sms,
      source: String(source).slice(0, 50), updatedAt: now(),
    },
    updatedAt: now(),
  }, { merge: true });
  await fb.db.collection('consentRecords').add({
    uid, changes: updates, source: String(source).slice(0, 50), createdAt: now(),
  });
  for (const [channel, granted] of Object.entries(updates)) {
    const address = channel === 'email' ? email : phone;
    if (!address) continue;
    if (granted) await liftSuppression(channel, address);
    else await suppress(channel, address, { source: `consent_revoked:${source}` });
  }
  return getMarketingConsent(uid);
}

async function suppress(channel, address, { source = 'unsubscribe' } = {}) {
  assertChannel(channel);
  const normalized = normalizeAddress(channel, address);
  if (!normalized) throw new ApiError(400, 'address is required', 'INVALID_ADDRESS');
  const hash = addressHash(channel, address);
  await fb.db.collection('marketingSuppressions').doc(`${channel}_${hash}`).set({
    channel, addressHash: hash, source: String(source).slice(0, 50),
    createdAt: now(), updatedAt: now(),
  }, { merge: true });
  return { channel, suppressed: true };
}

async function liftSuppression(channel, address) {
  assertChannel(channel);
  const hash = addressHash(channel, address);
  await fb.db.collection('marketingSuppressions').doc(`${channel}_${hash}`).delete()
    .catch(() => {});
  return { channel, suppressed: false };
}

async function isSuppressed(channel, address) {
  assertChannel(channel);
  if (!normalizeAddress(channel, address)) return true; // no address = cannot send
  const hash = addressHash(channel, address);
  const snap = await fb.db.collection('marketingSuppressions').doc(`${channel}_${hash}`).get();
  return snap.exists;
}

/**
 * The gate every future marketing sender must call. Marketing may be sent
 * only when the user explicitly opted in on that channel AND the address
 * is not suppressed. Transactional sends must NOT use this gate.
 */
async function canSendMarketing(uid, channel, address) {
  assertChannel(channel);
  const consent = await getMarketingConsent(uid);
  if (!consent[channel]) return { allowed: false, reason: 'no_marketing_consent' };
  if (await isSuppressed(channel, address)) return { allowed: false, reason: 'suppressed' };
  return { allowed: true, reason: null };
}

/* ---------------- Unsubscribe tokens (for marketing email) ---------------- */

function unsubscribeSecret() {
  return process.env.UNSUBSCRIBE_SECRET || process.env.FILE_LINK_SECRET || '';
}

/**
 * Signed, non-expiring unsubscribe token carrying only channel + address
 * hash (no raw PII in the link). Returns null when no secret is
 * configured — a marketing sender must refuse to send without one.
 */
function makeUnsubscribeToken(channel, address) {
  assertChannel(channel);
  const secret = unsubscribeSecret();
  if (!secret) return null;
  const payload = Buffer.from(JSON.stringify({
    c: channel, h: addressHash(channel, address),
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyUnsubscribeToken(token) {
  const secret = unsubscribeSecret();
  if (!secret || typeof token !== 'string') return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig); const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!CHANNELS.includes(data.c) || !/^[a-f0-9]{64}$/.test(data.h || '')) return null;
    return { channel: data.c, addressHash: data.h };
  } catch { return null; }
}

/** Apply an unsubscribe token: suppress by hash + record consent revocation if uid known. */
async function applyUnsubscribeToken(token) {
  const verified = verifyUnsubscribeToken(token);
  if (!verified) throw new ApiError(400, 'Invalid unsubscribe link.', 'INVALID_UNSUBSCRIBE_TOKEN');
  await fb.db.collection('marketingSuppressions')
    .doc(`${verified.channel}_${verified.addressHash}`).set({
      channel: verified.channel, addressHash: verified.addressHash,
      source: 'unsubscribe_link', createdAt: now(), updatedAt: now(),
    }, { merge: true });
  await fb.db.collection('consentRecords').add({
    uid: null, channel: verified.channel, changes: { [verified.channel]: false },
    source: 'unsubscribe_link', createdAt: now(),
  });
  return { channel: verified.channel, unsubscribed: true };
}

module.exports = {
  CHANNELS, normalizeAddress, addressHash,
  getMarketingConsent, setMarketingConsent,
  suppress, liftSuppression, isSuppressed, canSendMarketing,
  makeUnsubscribeToken, verifyUnsubscribeToken, applyUnsubscribeToken,
};
