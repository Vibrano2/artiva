'use strict';
/**
 * Incident-response payout pause (docs/INCIDENT_RESPONSE.md).
 *
 * PAYOUTS_PAUSED=true in the server .env stops new money leaving
 * Artiva while an incident is contained: wallet withdrawal requests
 * (no reservation), withdrawal approvals (no debit, no transfer),
 * escrow release, proforma supplier disbursement, and, as a central
 * backstop, every Paystack transfer initiation. Rejection of a
 * withdrawal (returns credit), refunds to clients, and reconciliation
 * of already-pending transfers are deliberately NOT paused: they do
 * not send new money to a payout destination. Manual payout records
 * (guarantee/materials) only record transfers made outside the
 * system; the runbook tells the owner to stop making them.
 *
 * The flag is read on every call so flipping the env and restarting
 * the Node app is the whole procedure. Error is honest and generic:
 * 503 PAYOUTS_PAUSED, no debit or reservation has happened.
 */
const { ApiError } = require('../utils/errors');

function isPaused() {
  return String(process.env.PAYOUTS_PAUSED || '').trim().toLowerCase() === 'true';
}

function assertPayoutsNotPaused() {
  if (isPaused()) {
    throw new ApiError(
      503,
      'Payouts are paused right now. Your money has not moved. Please try again later or contact Artiva support.',
      'PAYOUTS_PAUSED',
    );
  }
}

module.exports = { isPaused, assertPayoutsNotPaused };
