'use strict';
/**
 * Bank-change step-up (P2 audit): a stolen session token must not be
 * able to redirect payouts. Saving a bank that differs from the stored
 * one (including the first bank) requires either a fresh sign-in
 * (auth_time within 15 minutes, e.g. just completed phone OTP login /
 * artisan signup) or a bank_change OTP sent to the token-verified
 * phone number. A body-supplied phone is never used. Identical re-save
 * is an idempotent no-op and needs no step-up.
 */
const { ApiError } = require('../utils/errors');
const PhoneOtp = require('./phoneOtp');

const FRESH_AUTH_MS = 15 * 60 * 1000;
const PURPOSE = 'bank_change';

function sameBank(existing, accountNumber, bankCode) {
  return Boolean(existing)
    && String(existing.accountNumber || '') === String(accountNumber || '')
    && String(existing.bankCode || '') === String(bankCode || '');
}

function freshAuth(user, nowMs = Date.now()) {
  const authTime = Number(user?.auth_time) * 1000;
  return Number.isFinite(authTime) && authTime > 0 && nowMs - authTime < FRESH_AUTH_MS;
}

/** Send a bank_change code to the caller's token phone only. */
async function requestBankChangeOtp(user) {
  const phone = PhoneOtp.normalizePhoneNG(user?.phone_number);
  if (!phone) {
    throw new ApiError(403,
      'Verify your phone number before changing your bank account.',
      'PHONE_VERIFICATION_REQUIRED');
  }
  await PhoneOtp.requestOtp(phone, PURPOSE);
  return { sent: true, phone_last4: phone.slice(-4) };
}

/**
 * Assert step-up for saving (accountNumber, bankCode) over `existing`.
 * otpCode comes from the request body (otp_code). Throws 403
 * BANK_STEP_UP_REQUIRED / PHONE_VERIFICATION_REQUIRED, or the OTP
 * service errors (400/410/429/503) for a bad/expired code.
 */
async function assertBankStepUp({ user, existing, accountNumber, bankCode, otpCode }) {
  if (sameBank(existing, accountNumber, bankCode)) return { stepUp: 'same_bank' };
  if (freshAuth(user)) return { stepUp: 'fresh_auth' };
  const phone = PhoneOtp.normalizePhoneNG(user?.phone_number);
  if (!phone) {
    throw new ApiError(403,
      'Verify your phone number before changing your bank account.',
      'PHONE_VERIFICATION_REQUIRED');
  }
  if (!String(otpCode || '').trim()) {
    throw new ApiError(403,
      'For your security, enter the code sent to your phone to change your bank account.',
      'BANK_STEP_UP_REQUIRED');
  }
  await PhoneOtp.verifyOtp(phone, otpCode, PURPOSE);
  return { stepUp: 'otp' };
}

module.exports = { assertBankStepUp, requestBankChangeOtp, sameBank, freshAuth, FRESH_AUTH_MS };
