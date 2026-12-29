'use strict';
/**
 * Robase SMS OTP client (docs/OTP_SMS.md, https://robase.dev/agents.md).
 *
 * Robase is Artiva's SMS OTP provider: it generates the code, texts it
 * and verifies it. Artiva never generates or stores a code, it stores
 * only the Robase otp_id (encrypted, see services/phoneOtp.js).
 *
 * Rules from the Robase agent playbook, enforced here:
 * - Server only. The key is read from ROBASE_API_KEY, never logged,
 *   never sent to a client. Unconfigured -> fail closed 503, nothing
 *   is sent or claimed sent.
 * - No test mode exists: every send is live and spends credits. Tests
 *   inject a mock client (_setClientForTests) and never touch network.
 * - Official Node SDK (@robasedev/sdk), which adds an Idempotency-Key
 *   per POST; callers pass a deterministic key per claimed send slot.
 * - maxRetries 0: the user is waiting on the reply, so a failure
 *   surfaces as "try again" instead of silently retrying a paid send.
 * - One error-mapping function keyed on error.type (stable), never on
 *   error.message prose. Robase account/credit detail is logged
 *   server-side by type only, the client gets generic copy.
 */
const { Robase } = require('@robasedev/sdk');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');

const TIMEOUT_MS = 10000;

let clientOverride = null;

function apiKey() {
  return String(process.env.ROBASE_API_KEY || '').trim();
}

/** Configured only with a plausible live key (robe_ prefix). */
function isConfigured() {
  return apiKey().startsWith('robe_');
}

function client() {
  if (clientOverride) return clientOverride;
  return new Robase({ apiKey: apiKey(), timeout: TIMEOUT_MS, maxRetries: 0 });
}

const last4 = (phone) => String(phone || '').replace(/\D/g, '').slice(-4);

/**
 * The single Robase error.type -> Artiva behaviour map.
 * `context` is 'send' or 'verify' (affects only the generic fallback).
 */
function mapRobaseError(err, context) {
  const type = err && typeof err.type === 'string' ? err.type : null;
  switch (type) {
    case 'invalid_phone':
    case 'country_not_supported':
      return new ApiError(400, 'Please enter a valid Nigerian mobile phone number (e.g. 0803 123 4567).', 'INVALID_PHONE');
    case 'rate_limited':
      return new ApiError(429, 'Too many code requests. Please wait a while and try again.', 'OTP_RATE_LIMITED',
        err.retryAfter ? { retryAfterSeconds: err.retryAfter } : null);
    case 'otp_expired':
      return new ApiError(410, 'That code has expired. Please request a new one.', 'OTP_EXPIRED');
    case 'max_attempts_exceeded':
      return new ApiError(429, 'Too many incorrect attempts. Please request a new code.', 'OTP_TOO_MANY_ATTEMPTS');
    case 'otp_not_found':
    case 'otp_already_verified':
      // Generic on purpose: indistinguishable from a wrong code.
      return new ApiError(400, 'That code is not valid. Please check it and try again.', 'OTP_INVALID');
    case 'unauthorized':
    case 'insufficient_credits':
    case 'kyc_required':
    case 'account_suspended':
    case 'account_temporarily_restricted':
    case 'insufficient_scope':
    case 'prefix_blocked':
    case 'country_not_enabled':
    case 'sender_id_required':
      // Account-side blockers only the owner can fix in the Robase
      // dashboard. Never leak which one to the end user.
      Logger.warn(`Robase ${context} blocked: type=${type} status=${err.status ?? 'n/a'}`);
      return new ApiError(503, 'SMS sign-in is not available right now.', 'SMS_NOT_CONFIGURED');
    default:
      Logger.warn(`Robase ${context} failed: type=${type || 'unknown'} status=${err?.status ?? 'n/a'}`);
      return context === 'verify'
        ? new ApiError(502, 'We could not verify the code. Please try again shortly.', 'OTP_VERIFY_FAILED')
        : new ApiError(502, 'We could not send the SMS code. Please try again shortly.', 'SMS_SEND_FAILED');
  }
}

function requireConfigured() {
  if (!isConfigured()) {
    throw new ApiError(503, 'SMS sign-in is not available right now.', 'SMS_NOT_CONFIGURED');
  }
}

/**
 * Ask Robase to generate and text a 6-digit code (10-minute TTL).
 * `idempotencyKey` is unique per claimed send slot, so a retry of the
 * same slot cannot double-send or double-charge. Resolves
 * {otpId, expiresAtMs}; the code itself is never returned by Robase.
 */
async function sendOtp({ phone, idempotencyKey }) {
  requireConfigured();
  let sent;
  try {
    sent = await client().otp.send(
      { phone_number: phone, code_length: 6, ttl_seconds: 600 },
      { idempotencyKey, maxRetries: 0 },
    );
  } catch (err) {
    throw mapRobaseError(err, 'send');
  }
  if (!sent || !sent.id) {
    Logger.warn(`Robase send returned no otp id for ...${last4(phone)}`);
    throw new ApiError(502, 'We could not send the SMS code. Please try again shortly.', 'SMS_SEND_FAILED');
  }
  const expiresAtMs = Date.parse(sent.expires_at || '');
  Logger.info(`Robase OTP sent to ...${last4(phone)}`);
  return { otpId: String(sent.id), expiresAtMs: Number.isFinite(expiresAtMs) ? expiresAtMs : null };
}

/**
 * Verify a user-entered code with Robase. Resolves {valid} — a wrong
 * code with attempts left is valid:false, not an error. Terminal
 * states (expired / already verified / attempts exhausted) throw the
 * mapped ApiError.
 */
async function verifyOtp({ otpId, code }) {
  requireConfigured();
  let result;
  try {
    result = await client().otp.verify(
      { otp_id: otpId, code },
      { maxRetries: 0 },
    );
  } catch (err) {
    throw mapRobaseError(err, 'verify');
  }
  return { valid: result?.valid === true };
}

module.exports = {
  isConfigured,
  sendOtp,
  verifyOtp,
  mapRobaseError,
  _setClientForTests(mock) { clientOverride = mock; },
  _resetForTests() { clientOverride = null; },
};
