'use strict';
/**
 * Phone-OTP sign-in via Robase (docs/OTP_SMS.md).
 *
 * Robase generates, texts and verifies the code (services/robase.js);
 * Artiva never makes or stores a code. Once Robase verifies, routes/
 * auth.js mints a Firebase custom token for the phone's account (or
 * links the phone to a signed-in account). Manual pilot artisan
 * onboarding is unchanged and never depends on this flow.
 *
 * Storage (backend-only; Firestore rules deny client access):
 * - phoneOtps/{sha256(phone) hex}
 *   {phoneHash, purpose, otpIdEnc, otpIdHash, expiresAt, attempts,
 *    lastSentAt, sendWindowStart, sendCount, createdAt}, times epoch ms.
 *   The full phone number is never stored. The Robase otp_id is stored
 *   AES-256-GCM encrypted under a key derived from the pepper, bound
 *   to the phone hash + purpose as additional authenticated data, so a
 *   leaked doc alone cannot be used to verify codes. otpIdHash lets
 *   completion writes confirm they still target the same OTP.
 *
 * Pepper: OTP_PEPPER env, falling back to FILE_LINK_SECRET. No per-boot
 * random fallback: without a pepper, status reports disabled and
 * send/verify answer 503 OTP_NOT_CONFIGURED. Rotating the pepper
 * strands in-flight codes (they expire in 10 minutes anyway).
 *
 * Limits (Artiva-side, on top of Robase's own): 6-digit code, 10-minute
 * expiry, max 5 verify attempts, 60s resend cooldown, max 5 sends per
 * phone per rolling hour, one active OTP per phone (a resend replaces
 * the stored otp_id, so the old code can no longer verify through
 * Artiva). Send slots and verify attempts are claimed transactionally
 * before calling Robase, so concurrent requests cannot double-send or
 * parallel-guess.
 */
const crypto = require('crypto');
const fb = require('../config/firebase');
const Robase = require('./robase');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');

const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60 * 1000;
const SEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = 5;
const PURPOSE = 'phone_auth';

// Injectable clock / Robase calls for tests (mocked, never live).
let nowMs = () => Date.now();
let sendOtpImpl = (args) => Robase.sendOtp(args);
let verifyOtpImpl = (args) => Robase.verifyOtp(args);

/**
 * Normalize a Nigerian number to E.164 (+234XXXXXXXXXX) or null.
 * Mirrors src/utils/authUtils.js formatNigerianPhoneNumber (accepts
 * +234 / 234 / 0-prefixed / bare 10-digit; local part must match
 * [789][01] + 8 digits) and backend notifications normalizePhoneNG.
 */
function normalizePhoneNG(raw) {
  if (raw === null || raw === undefined) return null;
  let cleaned = String(raw).trim().replace(/[^\d+]/g, '');
  if (cleaned.startsWith('+234')) cleaned = cleaned.slice(4);
  else if (cleaned.startsWith('234')) cleaned = cleaned.slice(3);
  if (cleaned.startsWith('0')) cleaned = cleaned.slice(1);
  if (!/^[789][01]\d{8}$/.test(cleaned)) return null;
  return `+234${cleaned}`;
}

function pepper() {
  return process.env.OTP_PEPPER || process.env.FILE_LINK_SECRET || null;
}

/** Phone sign-in is live only with a Robase key AND a pepper. */
function isEnabled() {
  return Robase.isConfigured() && Boolean(pepper());
}

const phoneHashOf = (phone) => crypto.createHash('sha256').update(phone).digest('hex');
const otpIdHashOf = (otpId) => crypto.createHash('sha256').update(String(otpId)).digest('hex');
const last4 = (phone) => phone.slice(-4);

function encryptionKey() {
  return crypto.createHash('sha256').update(`artiva-robase-otp:${pepper()}`).digest();
}

function encryptOtpId(phone, otpId) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(`${phoneHashOf(phone)}:${PURPOSE}`));
  const ciphertext = Buffer.concat([cipher.update(String(otpId), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
}

function decryptOtpId(phone, encoded) {
  const raw = Buffer.from(String(encoded || ''), 'base64');
  if (raw.length < 29) return null;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), raw.subarray(0, 12));
    decipher.setAAD(Buffer.from(`${phoneHashOf(phone)}:${PURPOSE}`));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return null; // pepper rotated or doc tampered: code is unusable
  }
}

function requireConfigured() {
  if (!Robase.isConfigured()) {
    throw new ApiError(503, 'SMS sign-in is not available right now.', 'SMS_NOT_CONFIGURED');
  }
  if (!pepper()) {
    throw new ApiError(503, 'SMS sign-in is not available right now.', 'OTP_NOT_CONFIGURED');
  }
}

const otpRef = (phone) => fb.db.collection('phoneOtps').doc(phoneHashOf(phone));

/**
 * Claim a send slot and ask Robase to text a fresh code for `phoneRaw`.
 * Throws 400 INVALID_PHONE, 429 OTP_COOLDOWN / OTP_RATE_LIMITED,
 * 503 SMS_NOT_CONFIGURED / OTP_NOT_CONFIGURED, 502 SMS_SEND_FAILED.
 * Resolves {phone}; the caller answers enumeration-safe copy and must
 * not reveal whether the number has an account.
 */
async function requestOtp(phoneRaw) {
  const phone = normalizePhoneNG(phoneRaw);
  if (!phone) {
    throw new ApiError(400, 'Please enter a valid Nigerian mobile phone number (e.g. 0803 123 4567).', 'INVALID_PHONE');
  }
  requireConfigured();

  const now = nowMs();
  const ref = otpRef(phone);

  // Claim the send slot transactionally (cooldown + hourly cap + single
  // active OTP) BEFORE calling Robase, so concurrent requests cannot
  // both send. The idempotency key is deterministic per claimed slot.
  const slot = await fb.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists ? snap.data() : null;
    if (existing?.lastSentAt && now - existing.lastSentAt < RESEND_COOLDOWN_MS) {
      throw new ApiError(429, 'Please wait a minute before requesting another code.', 'OTP_COOLDOWN');
    }
    const inWindow = existing?.sendWindowStart && now - existing.sendWindowStart < SEND_WINDOW_MS;
    const sendWindowStart = inWindow ? existing.sendWindowStart : now;
    const sendCount = (inWindow ? (existing.sendCount || 0) : 0) + 1;
    if (sendCount > MAX_SENDS_PER_WINDOW) {
      throw new ApiError(429, 'Too many codes requested for this number. Please try again later.', 'OTP_RATE_LIMITED');
    }
    const claimed = {
      phoneHash: phoneHashOf(phone),
      purpose: PURPOSE,
      otpIdEnc: null,
      otpIdHash: null,
      expiresAt: 0,
      attempts: 0,
      lastSentAt: now,
      sendWindowStart,
      sendCount,
      createdAt: existing?.createdAt || now,
    };
    tx.set(ref, claimed);
    return claimed;
  });

  const idempotencyKey = `artiva-otp-${slot.phoneHash}-${slot.sendWindowStart}-${slot.sendCount}`;
  let sent;
  try {
    sent = await sendOtpImpl({ phone, idempotencyKey });
  } catch (err) {
    // Nothing verifiable was stored; lastSentAt/sendCount stay claimed
    // so a failing provider cannot be hammered past cooldown/cap.
    throw err;
  }

  // Attach the otp_id only if this slot is still the active one (a
  // newer claim would have a different sendCount/lastSentAt).
  await fb.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const doc = snap.data();
    if (doc.sendCount !== slot.sendCount || doc.lastSentAt !== slot.lastSentAt) return;
    tx.update(ref, {
      otpIdEnc: encryptOtpId(phone, sent.otpId),
      otpIdHash: otpIdHashOf(sent.otpId),
      expiresAt: sent.expiresAtMs || now + CODE_TTL_MS,
    });
  });
  Logger.info(`Phone OTP requested via Robase for ...${last4(phone)}`);
  return { phone };
}

/**
 * Verify `codeRaw` for `phoneRaw` with Robase. Resolves {phone} on
 * success (doc deleted). Throws 400 OTP_INVALID, 410 OTP_EXPIRED,
 * 429 OTP_TOO_MANY_ATTEMPTS, 502 OTP_VERIFY_FAILED, 503 when
 * unconfigured. Failures are generic: missing doc, wrong code and
 * malformed input are indistinguishable to the caller.
 */
async function verifyOtp(phoneRaw, codeRaw) {
  const phone = normalizePhoneNG(phoneRaw);
  const code = String(codeRaw ?? '').trim();
  requireConfigured();
  if (!phone || !/^\d{6}$/.test(code)) {
    throw new ApiError(400, 'That code is not valid. Please check it and try again.', 'OTP_INVALID');
  }

  const now = nowMs();
  const ref = otpRef(phone);
  // Claim one attempt transactionally before calling Robase, so
  // parallel guesses each burn an attempt. Outcome, not throw, so the
  // claim commits either way.
  const claim = await fb.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { outcome: 'invalid' };
    const doc = snap.data();
    if (!doc.otpIdEnc || !doc.expiresAt || now > doc.expiresAt || doc.purpose !== PURPOSE) {
      tx.delete(ref);
      return { outcome: 'expired' };
    }
    if ((doc.attempts || 0) >= MAX_ATTEMPTS) {
      tx.delete(ref);
      return { outcome: 'locked' };
    }
    const otpId = decryptOtpId(phone, doc.otpIdEnc);
    if (!otpId || otpIdHashOf(otpId) !== doc.otpIdHash) {
      tx.delete(ref);
      return { outcome: 'expired' };
    }
    const attempts = (doc.attempts || 0) + 1;
    tx.update(ref, { attempts });
    return { outcome: 'claimed', otpId, otpIdHash: doc.otpIdHash, attempts };
  });

  if (claim.outcome === 'expired') {
    throw new ApiError(410, 'That code has expired. Please request a new one.', 'OTP_EXPIRED');
  }
  if (claim.outcome === 'locked') {
    Logger.warn(`Phone OTP locked after too many attempts for ...${last4(phone)}`);
    throw new ApiError(429, 'Too many incorrect attempts. Please request a new code.', 'OTP_TOO_MANY_ATTEMPTS');
  }
  if (claim.outcome !== 'claimed') {
    throw new ApiError(400, 'That code is not valid. Please check it and try again.', 'OTP_INVALID');
  }

  const finish = async (deleteDoc) => {
    if (!deleteDoc) return;
    await fb.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      // Only delete the OTP we just verified against, never a newer
      // code claimed while the Robase call was in flight.
      if (snap.exists && snap.data().otpIdHash === claim.otpIdHash) tx.delete(ref);
    }).catch(() => {});
  };

  let result;
  try {
    result = await verifyOtpImpl({ otpId: claim.otpId, code });
  } catch (err) {
    // Terminal Robase states kill the stored OTP; transient failures
    // keep it so the user can retry within the attempt budget.
    if (['OTP_EXPIRED', 'OTP_TOO_MANY_ATTEMPTS', 'OTP_INVALID'].includes(err.code)) {
      await finish(true);
    }
    throw err;
  }

  if (result.valid) {
    await finish(true);
    Logger.info(`Phone OTP verified via Robase for ...${last4(phone)}`);
    return { phone };
  }
  if (claim.attempts >= MAX_ATTEMPTS) {
    await finish(true);
    Logger.warn(`Phone OTP locked after too many attempts for ...${last4(phone)}`);
    throw new ApiError(429, 'Too many incorrect attempts. Please request a new code.', 'OTP_TOO_MANY_ATTEMPTS');
  }
  throw new ApiError(400, 'That code is not valid. Please check it and try again.', 'OTP_INVALID');
}

module.exports = {
  normalizePhoneNG,
  isEnabled,
  requestOtp,
  verifyOtp,
  CODE_TTL_MS,
  MAX_ATTEMPTS,
  RESEND_COOLDOWN_MS,
  MAX_SENDS_PER_WINDOW,
  _setDepsForTests({ now, sendOtp, verifyOtp: verifyImpl } = {}) {
    if (now) nowMs = now;
    if (sendOtp) sendOtpImpl = sendOtp;
    if (verifyImpl) verifyOtpImpl = verifyImpl;
  },
  _resetForTests() {
    nowMs = () => Date.now();
    sendOtpImpl = (args) => Robase.sendOtp(args);
    verifyOtpImpl = (args) => Robase.verifyOtp(args);
  },
};
