'use strict';
/**
 * Custom phone-OTP sign-in codes (docs/OTP_SMS.md).
 *
 * Firebase phone sign-in was not delivering codes, so Artiva sends its
 * own SMS (services/sms.js) and, once a code verifies, mints a Firebase
 * custom token for the phone's account (routes/auth.js). The same flow
 * links a phone to a signed-in account.
 *
 * Storage (backend-only; Firestore rules deny client access):
 * - phoneOtps/{sha256(phone) hex}
 *   {phoneHash, codeHash, expiresAt, attempts, lastSentAt,
 *    sendWindowStart, sendCount, createdAt} — all times epoch ms.
 *   The plaintext code and the full phone number are NEVER stored:
 *   codeHash = HMAC-SHA256(pepper, phone + ':' + code), and the doc id
 *   / phoneHash are a plain SHA-256 of the E.164 number.
 *
 * Pepper: OTP_PEPPER env, falling back to FILE_LINK_SECRET (the existing
 * pattern for safety/support secrets). Unlike those, there is NO
 * per-boot random fallback: without a pepper, status reports disabled
 * and send/verify answer 503 OTP_NOT_CONFIGURED — an OTP system whose
 * hashes silently rotate on restart would strand in-flight codes.
 * Pepper and provider env are read per call (not at load) so config
 * changes apply on restart-free env reloads and tests can toggle them.
 *
 * Limits: 6-digit code, 10-minute expiry, max 5 verify attempts, 60s
 * resend cooldown, max 5 sends per phone per rolling hour, one active
 * code per phone (a resend overwrites and invalidates the old code).
 * Verification compares HMACs with crypto.timingSafeEqual and deletes
 * the doc on success, expiry and lockout.
 */
const crypto = require('crypto');
const fb = require('../config/firebase');
const Sms = require('./sms');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');

const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60 * 1000;
const SEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = 5;

// Injectable clock / sender / code generator for tests.
let nowMs = () => Date.now();
let sendSmsImpl = (args) => Sms.sendSms(args);
let randomCodeImpl = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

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

/** Phone sign-in is live only with an SMS provider AND a pepper. */
function isEnabled() {
  return Sms.isConfigured() && Boolean(pepper());
}

const phoneHashOf = (phone) => crypto.createHash('sha256').update(phone).digest('hex');
const codeHashOf = (phone, code) => crypto
  .createHmac('sha256', pepper()).update(`${phone}:${code}`).digest('hex');
const last4 = (phone) => phone.slice(-4);

function requireConfigured() {
  if (!Sms.isConfigured()) {
    throw new ApiError(503, 'SMS sign-in is not available right now.', 'SMS_NOT_CONFIGURED');
  }
  if (!pepper()) {
    throw new ApiError(503, 'SMS sign-in is not available right now.', 'OTP_NOT_CONFIGURED');
  }
}

const otpRef = (phone) => fb.db.collection('phoneOtps').doc(phoneHashOf(phone));

/**
 * Generate, store (hashed) and SMS a fresh code for `phoneRaw`.
 * Throws 400 INVALID_PHONE, 429 OTP_COOLDOWN / OTP_RATE_LIMITED,
 * 503 SMS_NOT_CONFIGURED / OTP_NOT_CONFIGURED, 502 SMS_SEND_FAILED.
 * Resolves {phone} — the caller answers enumeration-safe copy and must
 * not reveal whether the number has an account.
 */
async function requestOtp(phoneRaw) {
  const phone = normalizePhoneNG(phoneRaw);
  if (!phone) {
    throw new ApiError(400, 'Please enter a valid Nigerian mobile phone number (e.g. 0803 123 4567).', 'INVALID_PHONE');
  }
  requireConfigured();

  const now = nowMs();
  const code = randomCodeImpl();
  const ref = otpRef(phone);

  // Claim the send slot transactionally (cooldown + hourly cap + single
  // active code) BEFORE calling the provider, so concurrent requests
  // cannot both send. Throwing inside the transaction aborts it.
  await fb.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists ? snap.data() : null;
    if (existing?.lastSentAt && now - existing.lastSentAt < RESEND_COOLDOWN_MS) {
      throw new ApiError(429, 'Please wait a minute before requesting another code.', 'OTP_COOLDOWN');
    }
    const inWindow = existing?.sendWindowStart && now - existing.sendWindowStart < SEND_WINDOW_MS;
    const sendCount = inWindow ? (existing.sendCount || 0) : 0;
    if (sendCount >= MAX_SENDS_PER_WINDOW) {
      throw new ApiError(429, 'Too many codes requested for this number. Please try again later.', 'OTP_RATE_LIMITED');
    }
    tx.set(ref, {
      phoneHash: phoneHashOf(phone),
      codeHash: codeHashOf(phone, code),
      expiresAt: now + CODE_TTL_MS,
      attempts: 0,
      lastSentAt: now,
      sendWindowStart: inWindow ? existing.sendWindowStart : now,
      sendCount: sendCount + 1,
      createdAt: existing?.createdAt || now,
    });
  });

  try {
    await sendSmsImpl({
      to: phone,
      message: `Your Artiva verification code is ${code}. It expires in 10 minutes. Do not share it with anyone.`,
    });
  } catch (err) {
    // No code reached the user: invalidate the stored hash so nothing
    // verifiable exists, but keep lastSentAt/sendCount so a failing
    // provider cannot be hammered past the cooldown/cap.
    await ref.update({ codeHash: null, expiresAt: 0 }).catch(() => {});
    throw err;
  }
  Logger.info(`Phone OTP sent to ...${last4(phone)}`);
  return { phone };
}

/**
 * Verify `codeRaw` for `phoneRaw`. Resolves {phone} on success (doc
 * deleted). Throws 400 OTP_INVALID, 410 OTP_EXPIRED,
 * 429 OTP_TOO_MANY_ATTEMPTS, 503 OTP_NOT_CONFIGURED. Messages are
 * generic: a missing doc, a wrong code and a malformed input are
 * indistinguishable to the caller.
 */
async function verifyOtp(phoneRaw, codeRaw) {
  const phone = normalizePhoneNG(phoneRaw);
  const code = String(codeRaw ?? '').trim();
  if (!pepper()) {
    throw new ApiError(503, 'SMS sign-in is not available right now.', 'OTP_NOT_CONFIGURED');
  }
  if (!phone || !/^\d{6}$/.test(code)) {
    throw new ApiError(400, 'That code is not valid. Please check it and try again.', 'OTP_INVALID');
  }

  const now = nowMs();
  const ref = otpRef(phone);
  // The transaction returns an outcome instead of throwing, so its
  // writes (attempt increment / doc deletion) commit either way.
  const outcome = await fb.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return 'invalid';
    const doc = snap.data();
    if (!doc.codeHash || !doc.expiresAt || now > doc.expiresAt) {
      tx.delete(ref);
      return 'expired';
    }
    if ((doc.attempts || 0) >= MAX_ATTEMPTS) {
      tx.delete(ref);
      return 'locked';
    }
    const expected = Buffer.from(doc.codeHash, 'hex');
    const provided = Buffer.from(codeHashOf(phone, code), 'hex');
    const match = expected.length === provided.length
      && crypto.timingSafeEqual(expected, provided);
    if (match) {
      tx.delete(ref);
      return 'ok';
    }
    const attempts = (doc.attempts || 0) + 1;
    if (attempts >= MAX_ATTEMPTS) {
      tx.delete(ref);
      return 'locked';
    }
    tx.update(ref, { attempts });
    return 'invalid';
  });

  if (outcome === 'ok') {
    Logger.info(`Phone OTP verified for ...${last4(phone)}`);
    return { phone };
  }
  if (outcome === 'expired') {
    throw new ApiError(410, 'That code has expired. Please request a new one.', 'OTP_EXPIRED');
  }
  if (outcome === 'locked') {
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
  _setDepsForTests({ now, sendSms, randomCode } = {}) {
    if (now) nowMs = now;
    if (sendSms) sendSmsImpl = sendSms;
    if (randomCode) randomCodeImpl = randomCode;
  },
  _resetForTests() {
    nowMs = () => Date.now();
    sendSmsImpl = (args) => Sms.sendSms(args);
    randomCodeImpl = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  },
};
