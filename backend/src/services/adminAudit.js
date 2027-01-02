'use strict';
const fb = require('../config/firebase');
const { adminRoles } = require('../utils/adminRoles');
const { Logger } = require('../utils/logger');
const { contextFields } = require('../utils/requestContext');

/**
 * Append-only adminAuditLog. Never blocks the action it records.
 * Every row carries request context (hashed IP, truncated UA,
 * request id) from the ambient request context or an explicit ctx,
 * plus createdAtMs for the hourly detection scan. Callers pass
 * before/after in details for role, bank and verification changes,
 * masked where sensitive (see maskedBank / maskedEmail). Secrets,
 * OTPs, tokens and full account numbers must never be passed here.
 */
async function auditAdmin(actor, action, details = {}, ctx = null) {
  try {
    const fields = contextFields(ctx);
    const safeDetails = { ...details };
    delete safeDetails.actorUid; delete safeDetails.actorEmail;
    delete safeDetails.actorRoles; delete safeDetails.action;
    delete safeDetails.ipHash; delete safeDetails.ua; delete safeDetails.requestId;
    await fb.db.collection('adminAuditLog').add({
      ...safeDetails,
      actorUid: actor?.uid || null,
      actorEmail: maskedEmail(actor?.email),
      actorRoles: actor ? adminRoles(actor) : [],
      action,
      ipHash: fields.ipHash,
      ua: fields.ua,
      requestId: fields.requestId,
      createdAtMs: Date.now(),
      createdAt: fb.FieldValue.serverTimestamp(),
    });
  } catch (err) { Logger.warn(`admin audit write failed (${action}): ${err.message}`); }
}

/** Masked bank destination for audit: bank name/code + last4 only. */
function maskedBank(bank) {
  if (!bank || !(bank.accountNumber || bank.account_number)) return null;
  const accountNumber = String(bank.accountNumber || bank.account_number);
  return {
    bank_name: bank.bankName || bank.bank_name || null,
    bank_code: bank.bankCode || bank.bank_code || null,
    account_last4: accountNumber.slice(-4),
    bank_verified: bank.bankVerified === true || bank.bank_verified === true,
  };
}

/** Masked email for audit details: first char + domain. */
function maskedEmail(email) {
  const value = String(email || '').trim().toLowerCase();
  const at = value.indexOf('@');
  if (at < 1) return null;
  return `${value[0]}***@${value.slice(at + 1)}`;
}

/**
 * Bank destination change (L4): masked before/after audit row plus
 * a bounded security event, so payout-destination swaps are visible
 * to detection. Actor is the account owner (uid) for self-service
 * changes; the plain account number is never stored.
 */
async function auditBankChange({ uid, before, after, source, ctx = null }) {
  const beforeMasked = maskedBank(before);
  const afterMasked = maskedBank(after);
  if (JSON.stringify(beforeMasked) === JSON.stringify(afterMasked)) return false;
  await auditAdmin({ uid }, 'bank_destination_changed', {
    targetUid: uid,
    source: source || null,
    before: beforeMasked,
    after: afterMasked,
  }, ctx);
  try {
    require('./securityDetection').captureSecurityEvent({
      type: 'bank_destination_changed', routeClass: 'wallet', status: 200, ctx,
    });
  } catch { /* capture is best-effort */ }
  return true;
}

module.exports = { auditAdmin, maskedBank, maskedEmail, auditBankChange };
