'use strict';
/**
 * Paystack charge lifecycle events (P2 audit): chargebacks
 * (charge.dispute.*) and refunds (refund.*) were previously acked and
 * ignored, so escrow could release funds the bank had already clawed
 * back. This handler records every event idempotently, freezes the job
 * on dispute, and never invents a money movement: a processed refund
 * against a wallet deposit / already-released escrow becomes a
 * reconciliation for finance instead of a fake debit.
 */
const fb = require('../config/firebase');
const { Logger } = require('../utils/logger');

const TYPES = [
  'charge.dispute.create', 'charge.dispute.remind', 'charge.dispute.resolve',
  'refund.pending', 'refund.processed', 'refund.failed',
];
const nowTs = () => fb.FieldValue.serverTimestamp();

function referenceOf(data) {
  return data?.transaction?.reference || data?.transaction_reference
    || data?.reference || null;
}
function amountKoboOf(data) {
  const n = Math.round(Number(data?.amount ?? data?.transaction?.amount));
  return Number.isFinite(n) && n > 0 ? n : null;
}

async function findPayment(reference) {
  if (!reference) return null;
  const snap = await fb.db.collection('payments').doc(reference).get();
  return snap.exists ? { reference, ...snap.data() } : null;
}

async function handleLifecycleEvent(event) {
  const type = event?.event;
  if (!TYPES.includes(type)) return { handled: false };
  const data = event.data || {};
  const reference = referenceOf(data);
  const amountKobo = amountKoboOf(data);
  const eventId = data.id ? String(data.id) : `${type}_${reference || 'unknown'}`;
  const logRef = fb.db.collection('paystackLifecycleEvents').doc(`${type.replace(/\./g, '_')}_${eventId}`);
  const existing = await logRef.get();
  if (existing.exists && existing.data().processed === true) {
    return { handled: true, processed: true, deduped: true };
  }
  await logRef.set({
    type, reference, amountKobo, processed: false,
    disputeStatus: data.status || null, resolution: data.resolution || null,
    createdAt: existing.exists ? existing.data().createdAt : nowTs(),
    updatedAt: nowTs(),
  }, { merge: true });

  const payment = await findPayment(reference);
  let outcome = 'recorded_no_matching_payment';

  if (type.startsWith('charge.dispute.') && payment) {
    const resolved = type === 'charge.dispute.resolve';
    const resolution = String(data.resolution || data.status || '').toLowerCase();
    const merchantWon = resolved && ['merchant-accepted', 'won', 'merchant_won', 'resolved'].includes(resolution)
      && resolution !== 'merchant-accepted';
    const clientWon = resolved && ['lost', 'client_won', 'chargeback'].includes(resolution);
    await fb.db.collection('payments').doc(reference).update({
      chargebackStatus: resolved ? (clientWon ? 'lost' : 'resolved') : 'disputed',
      chargebackAmountKobo: amountKobo,
      chargebackUpdatedAt: nowTs(), updatedAt: nowTs(),
    });
    if (payment.jobId) {
      await fb.db.collection('jobs').doc(payment.jobId).set({
        // Freeze release/refund while the bank decides; only a merchant
        // win unfreezes. A loss keeps the freeze for finance handling.
        chargebackFrozen: !merchantWon,
        chargebackStatus: resolved ? (clientWon ? 'lost' : 'resolved') : 'disputed',
        updatedAt: nowTs(),
      }, { merge: true }).catch(() => {});
    }
    if (clientWon) {
      await fb.db.collection('paymentReconciliations').doc(reference).set({
        reference, jobId: payment.jobId || null, clientId: payment.clientId || null,
        kind: 'chargeback_lost', amountKobo, status: 'finance_review',
        createdAt: nowTs(), updatedAt: nowTs(),
      }, { merge: true });
    }
    outcome = resolved ? 'dispute_resolved_recorded' : 'dispute_frozen';
  }

  if (type.startsWith('refund.')) {
    const status = type.slice('refund.'.length);
    // Pro payment refund: mark refunded (subscription period already
    // granted is a finance decision, recorded, never silently revoked).
    const proSnap = reference
      ? await fb.db.collection('proPayments').doc(reference).get() : null;
    if (proSnap?.exists && status === 'processed') {
      await proSnap.ref.update({
        status: 'refunded', refundedAt: nowTs(), updatedAt: nowTs(),
        refundReason: 'paystack_refund_processed',
      });
      outcome = 'pro_refund_recorded';
    } else if (payment && status === 'processed') {
      if (['HELD', 'PENDING', ''].includes(payment.escrowStatus || '')) {
        await fb.db.collection('payments').doc(reference).update({
          status: 'refunded', escrowStatus: 'REFUNDED',
          refundCashKobo: amountKobo, refundedAt: nowTs(), updatedAt: nowTs(),
        });
        if (payment.jobId) {
          await fb.db.collection('jobs').doc(payment.jobId).set({
            escrowStatus: 'REFUNDED', updatedAt: nowTs(),
          }, { merge: true }).catch(() => {});
        }
        outcome = 'escrow_refund_recorded';
      } else {
        // Already released/disbursed: money left Artiva twice over.
        // Record for finance; never fake a clawback debit.
        await fb.db.collection('paymentReconciliations').doc(reference).set({
          reference, jobId: payment.jobId || null, clientId: payment.clientId || null,
          kind: 'refund_after_release', amountKobo, status: 'finance_review',
          createdAt: nowTs(), updatedAt: nowTs(),
        }, { merge: true });
        outcome = 'refund_after_release_reconciliation';
      }
    } else if (status === 'failed' && reference) {
      await fb.db.collection('paymentReconciliations').doc(reference).set({
        reference, kind: 'refund_failed', amountKobo, status: 'finance_review',
        createdAt: nowTs(), updatedAt: nowTs(),
      }, { merge: true });
      outcome = 'refund_failed_recorded';
    } else if (status === 'pending' && payment) {
      await fb.db.collection('payments').doc(reference).update({
        refundStatus: 'pending', updatedAt: nowTs(),
      });
      outcome = 'refund_pending_recorded';
    }
  }

  await logRef.update({ processed: true, outcome, updatedAt: nowTs() });
  Logger.warn(`Paystack lifecycle ${type} ref=${reference || 'none'} outcome=${outcome}`);
  return { handled: true, processed: true, outcome };
}

module.exports = { handleLifecycleEvent, TYPES };
