const crypto = require('crypto');
const fb = require('../config/firebase');
const { PaystackService } = require('./paystack');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { round2, analytics, isAdminUser } = require('../utils/helpers');
const NotificationService = require('./notifications');

const PLATFORM_MATCH_FEE = 500; // ₦500 flat platform fee (preserved)
const COMMISSION_RATE = 0.10;   // 10% of job value (existing logic, preserved)
const HELD_STATES = ['HELD', 'DISBURSED_PARTIAL']; // legacy partial-disbursement marker counts as held

const now = () => fb.FieldValue.serverTimestamp();
const jobValueOf = (job) => Number(job.locked_job_value ?? job.budget ?? job.job_value ?? 0);

const EscrowService = {
  PLATFORM_MATCH_FEE,
  COMMISSION_RATE,
  HELD_STATES,

  calculateBreakdown(jobValue) {
    const value = round2(jobValue);
    const commission = round2(value * COMMISSION_RATE);
    const total = round2(value + PLATFORM_MATCH_FEE);
    return {
      jobValue: value,
      platformFee: PLATFORM_MATCH_FEE,
      total,
      totalInKobo: Math.round(total * 100),
      commission,
      artisanLabor: round2(value - commission),
    };
  },

  /**
   * Initialize checkout for the owning client only, for a payable job
   * (artisan selected, not paid/completed/refunded/released).
   * Accepts the frontend's match_id or a jobId.
   */
  async initializeEscrow({ matchId, jobId, clientUid, email }) {
    let match = null;
    if (matchId) {
      const matchSnap = await fb.db.collection('matches').doc(matchId).get();
      if (!matchSnap.exists) throw new ApiError(404, 'Match not found. Select an artisan first.', 'MATCH_NOT_FOUND');
      match = matchSnap.data();
      jobId = match.jobId;
      if (match.clientId !== clientUid) throw new ApiError(403, 'This match belongs to another client.', 'PERMISSION_DENIED');
      if (match.status !== 'accepted') throw new ApiError(409, 'Select this artisan before paying.', 'MATCH_NOT_ACCEPTED');
    }
    if (!jobId) throw new ApiError(400, 'match_id is required', 'MATCH_REQUIRED');

    const jobRef = fb.db.collection('jobs').doc(jobId);
    const jobSnap = await jobRef.get();
    if (!jobSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
    const job = jobSnap.data();

    if (job.clientId !== clientUid) throw new ApiError(403, 'Only the job owner can pay for this job.', 'PERMISSION_DENIED');
    if (!job.artisanId) throw new ApiError(409, 'Select an artisan before paying.', 'NO_ARTISAN_SELECTED');
    if (match && match.artisanId !== job.artisanId) throw new ApiError(409, 'The selected artisan has changed. Re-select before paying.', 'MATCH_STALE');
    if (['completed', 'refunded', 'cancelled'].includes(job.status)) {
      throw new ApiError(409, `Job is ${job.status} and cannot be paid.`, 'JOB_NOT_PAYABLE');
    }
    if (job.status !== 'matched') throw new ApiError(409, `Job in status '${job.status}' cannot be paid.`, 'JOB_NOT_PAYABLE');
    const escrow = job.escrowStatus || 'unfunded';
    if (!['unfunded', 'pending'].includes(escrow)) {
      throw new ApiError(409, `Escrow is ${escrow}; this job cannot be paid again.`, 'JOB_NOT_PAYABLE');
    }
    const jobValue = jobValueOf(job);
    if (!Number.isFinite(jobValue) || jobValue <= 0) throw new ApiError(400, 'A valid agreed price is required for checkout.', 'INVALID_AMOUNT');
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      throw new ApiError(400, 'An email address is required for the payment receipt.', 'EMAIL_REQUIRED');
    }

    const breakdown = this.calculateBreakdown(jobValue);
    const reference = `artiva_${crypto.randomBytes(16).toString('hex')}`;

    // Supersede earlier unpaid checkouts so only the newest reference can mark paid.
    const prior = await fb.db.collection('payments').where('jobId', '==', jobId).get();
    const batch = fb.db.batch();
    prior.forEach((doc) => {
      if (doc.data().status === 'pending') batch.update(doc.ref, { status: 'superseded', escrowStatus: 'superseded', updatedAt: now() });
    });
    const payRef = fb.db.collection('payments').doc(reference);
    batch.set(payRef, {
      reference, jobId, matchId: matchId || null,
      clientId: clientUid, artisanId: job.artisanId,
      jobValue: breakdown.jobValue, platformFee: breakdown.platformFee,
      commission: breakdown.commission, artisanLabor: breakdown.artisanLabor,
      amount: breakdown.total, currency: 'NGN',
      status: 'pending', escrowStatus: 'pending',
      proformaDisbursedTotal: 0, breakdown,
      createdAt: now(), updatedAt: now(),
    });
    batch.update(jobRef, { escrowStatus: 'pending', escrow_status: 'pending', paymentInitializationReference: reference, updatedAt: now() });
    await batch.commit();

    let paystackData;
    try {
      const frontend = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
      paystackData = await PaystackService.initializePayment({
        email,
        amountInKobo: breakdown.totalInKobo,
        reference,
        metadata: { jobId, clientId: clientUid, artisanId: job.artisanId },
        callbackUrl: frontend ? `${frontend}/?reference=${reference}` : undefined,
      });
    } catch (err) {
      await Promise.all([
        payRef.update({ status: 'failed', escrowStatus: 'failed', updatedAt: now() }),
        jobRef.update({ escrowStatus: 'unfunded', escrow_status: 'unfunded', updatedAt: now() }),
      ]).catch(() => {});
      throw err;
    }

    return {
      authorization_url: paystackData.authorization_url,
      access_code: paystackData.access_code,
      reference,
      transaction_id: reference,
      breakdown,
    };
  },

  /**
   * Transactional, idempotent mark-paid. Validates amount (kobo), currency and
   * payable state inside the transaction; a replay after refund/release can
   * never resurrect the payment.
   */
  async markPaymentPaid(reference, paystackTx) {
    if (!paystackTx || paystackTx.status !== 'success') {
      throw new ApiError(400, 'Paystack transaction is not successful.', 'PAYMENT_NOT_SUCCESSFUL');
    }
    const payRef = fb.db.collection('payments').doc(reference);
    let transitioned = false;
    let result = null;

    await fb.db.runTransaction(async (tx) => {
      const paySnap = await tx.get(payRef);
      if (!paySnap.exists) throw new ApiError(404, 'Payment reference not found', 'PAYMENT_NOT_FOUND');
      const payment = paySnap.data();

      if (paystackTx.currency !== 'NGN') throw new ApiError(400, `Unexpected currency ${paystackTx.currency}`, 'CURRENCY_MISMATCH');
      if (Math.round(Number(paystackTx.amount)) !== Math.round(Number(payment.amount) * 100)) {
        throw new ApiError(400, 'Paid amount does not match the stored amount.', 'AMOUNT_MISMATCH');
      }

      if (payment.status === 'paid' && [...HELD_STATES, 'RELEASING', 'RELEASED', 'REFUNDING'].includes(payment.escrowStatus)) {
        result = payment; return; // idempotent replay, no state change
      }
      if (payment.status !== 'pending' || payment.escrowStatus !== 'pending') {
        throw new ApiError(409, `Payment is ${payment.status}/${payment.escrowStatus} and cannot be marked paid.`, 'PAYMENT_NOT_PAYABLE');
      }

      const jobRef = fb.db.collection('jobs').doc(payment.jobId);
      const jobSnap = await tx.get(jobRef);
      if (!jobSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
      const job = jobSnap.data();
      if (['completed', 'refunded', 'cancelled'].includes(job.status) ||
          [...HELD_STATES, 'RELEASED', 'REFUNDED'].includes(job.escrowStatus)) {
        throw new ApiError(409, 'Job escrow is already settled; payment cannot be applied.', 'JOB_NOT_PAYABLE');
      }

      const noResponseDeadline = require('./scheduling').noResponseDeadlineFor(job);
      tx.update(payRef, {
        status: 'paid', escrowStatus: 'HELD',
        paidAt: now(), updatedAt: now(),
        paystackTransactionId: paystackTx.id || null,
      });
      tx.update(jobRef, {
        escrowStatus: 'HELD', escrow_status: 'HELD', status: 'matched',
        paymentReference: reference, noResponseDeadline, updatedAt: now(),
      });
      transitioned = true;
      result = { ...payment, status: 'paid', escrowStatus: 'HELD' };
    });

    if (transitioned) {
      await Promise.all([
        NotificationService.notifyUser({
          uid: result.clientId, event: 'payment_held_client', jobId: result.jobId,
          amount: result.amount, dedupeState: reference,
          message: `Payment of ₦${result.amount} is held in escrow for your job.`,
        }),
        NotificationService.notifyUser({
          uid: result.artisanId, event: 'payment_held_artisan', jobId: result.jobId,
          amount: result.amount, dedupeState: reference,
          message: `Payment of ₦${result.amount} is held in escrow. Please message the client to confirm the job.`,
        }),
      ]);
      await analytics('payment_success', result.clientId, { jobId: result.jobId, reference, amount: result.amount });
      Logger.info(`Escrow HELD for job ${result.jobId}, ref ${reference}`);
    }
    return result;
  },

  /** Sum of proforma amounts already disbursed for a job (legacy fallback). */
  async proformaDisbursed(jobId, payment) {
    if (typeof payment.proformaDisbursedTotal === 'number') return round2(payment.proformaDisbursedTotal);
    const snap = await fb.db.collection('proformas').where('jobId', '==', jobId).get();
    let total = 0;
    snap.forEach((doc) => {
      const p = doc.data();
      if (p.payoutStatus === 'disbursed' || p.payoutStatus === 'confirmed') total += Number(p.total_amount || 0);
    });
    return round2(total);
  },

  /** Resolve (creating if needed) the artisan's Paystack recipient code. Honest errors only. */
  async artisanRecipientCode(artisanId) {
    const [privSnap, profSnap] = await Promise.all([
      fb.db.collection('privateArtisans').doc(artisanId).get(),
      fb.db.collection('artisanProfiles').doc(artisanId).get(),
    ]);
    const priv = privSnap.exists ? privSnap.data() : {};
    const prof = profSnap.exists ? profSnap.data() : {};
    const bank = priv.bankDetails || prof.bankDetails || {};
    if (bank.recipientCode) return bank.recipientCode;
    if (!bank.accountNumber || !bank.bankCode) {
      throw new ApiError(400, 'The artisan has no payout bank account registered.', 'NO_PAYOUT_ACCOUNT');
    }
    const resolved = await PaystackService.resolveAccount({ accountNumber: bank.accountNumber, bankCode: bank.bankCode });
    const recipient = await PaystackService.createTransferRecipient({
      name: resolved.account_name, accountNumber: bank.accountNumber, bankCode: bank.bankCode,
    });
    const updated = { ...bank, accountName: resolved.account_name, recipientCode: recipient.recipient_code, bankVerified: true };
    await fb.db.collection('privateArtisans').doc(artisanId).set({ bankDetails: updated, updatedAt: now() }, { merge: true });
    return recipient.recipient_code;
  },

  /**
   * Release escrow to the artisan: held − proforma disbursed − ₦500 fee − 10% commission
   * (= jobValue − commission − disbursed, existing logic). Transactional claim
   * HELD→RELEASING→RELEASED with a deterministic transfer reference: pays exactly once.
   * actor: { uid, isAdmin } — client owner or admin. Job must be completed, unless
   * opts.completeTransition (the /complete endpoint completing + releasing in one step).
   */
  async releaseEscrowPayout(jobId, actor, opts = {}) {
    const jobRef = fb.db.collection('jobs').doc(jobId);
    const jobSnap = await jobRef.get();
    if (!jobSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
    const job = jobSnap.data();
    if (job.clientId !== actor.uid && !actor.isAdmin) {
      throw new ApiError(403, 'Only the client who booked the job (or an admin) can release escrow.', 'PERMISSION_DENIED');
    }
    if (!job.paymentReference) throw new ApiError(400, 'No payment found for this job.', 'NO_PAYMENT');
    const payRef = fb.db.collection('payments').doc(job.paymentReference);
    const paySnap0 = await payRef.get();
    if (!paySnap0.exists) throw new ApiError(404, 'Payment document not found', 'PAYMENT_NOT_FOUND');
    const disbursed = await this.proformaDisbursed(jobId, paySnap0.data());

    let claim = null;
    await fb.db.runTransaction(async (tx) => {
      const [jSnap, pSnap] = await Promise.all([tx.get(jobRef), tx.get(payRef)]);
      const j = jSnap.data(); const p = pSnap.data();
      if (j.openDisputeId) {
        throw new ApiError(409, 'Funds are frozen by an open dispute; only an admin dispute decision can move them.', 'DISPUTE_FROZEN');
      }
      if (p.escrowStatus === 'RELEASED') { claim = { alreadyReleased: true, payment: p }; return; }
      if (p.status !== 'paid' || !HELD_STATES.includes(p.escrowStatus)) {
        throw new ApiError(409, `Escrow is ${p.escrowStatus}; it cannot be released.`, 'ESCROW_NOT_HELD');
      }
      const completable = opts.completeTransition && ['matched', 'in_progress'].includes(j.status);
      if (j.status !== 'completed' && !completable) {
        throw new ApiError(409, `Job is ${j.status}; complete it before releasing escrow.`, 'JOB_NOT_COMPLETED');
      }
      const breakdown = this.calculateBreakdown(p.jobValue);
      const artisanNetLabor = round2(breakdown.artisanLabor - disbursed);
      if (artisanNetLabor < 0) throw new ApiError(409, 'Proforma disbursements exceed the artisan payout.', 'DISBURSEMENT_EXCEEDS_ESCROW');
      const transferReference = `escrow_release_${jobId}`;
      tx.update(payRef, {
        escrowStatus: 'RELEASING', releaseTransferReference: transferReference,
        commission: breakdown.commission, artisanNetLabor, supplierDisbursements: disbursed,
        proformaDisbursedTotal: disbursed, updatedAt: now(),
      });
      claim = { payment: p, artisanNetLabor, commission: breakdown.commission, transferReference };
    });

    if (claim.alreadyReleased) {
      return { success: true, alreadyReleased: true, escrowStatus: 'RELEASED', artisanNetLabor: claim.payment.artisanNetLabor ?? null, commission: claim.payment.commission ?? null };
    }

    try {
      let transfer = null;
      if (claim.artisanNetLabor > 0) {
        const recipientCode = await this.artisanRecipientCode(job.artisanId);
        transfer = await PaystackService.initiateTransfer({
          amountInKobo: Math.round(claim.artisanNetLabor * 100),
          recipientCode,
          reason: `Artiva escrow release for job ${jobId}`,
          reference: claim.transferReference,
        });
      }
      await fb.db.runTransaction(async (tx) => {
        const pSnap = await tx.get(payRef);
        if (pSnap.data().escrowStatus !== 'RELEASING') return;
        tx.update(payRef, { escrowStatus: 'RELEASED', releaseTransfer: transfer ? { status: transfer.status, transfer_code: transfer.transfer_code || null } : null, releasedAt: now(), updatedAt: now() });
        tx.update(jobRef, { escrowStatus: 'RELEASED', escrow_status: 'RELEASED', status: 'completed', completedAt: now(), updatedAt: now() });
      });
    } catch (err) {
      // Back to HELD so the release can be retried; surface the failure.
      await fb.db.runTransaction(async (tx) => {
        const pSnap = await tx.get(payRef);
        if (pSnap.data().escrowStatus === 'RELEASING') {
          tx.update(payRef, { escrowStatus: 'HELD', releaseError: err.message, updatedAt: now() });
        }
      }).catch(() => {});
      throw err instanceof ApiError ? err : new ApiError(502, `Escrow release failed: ${err.message}`, 'RELEASE_FAILED');
    }

    // Referral tracking: first released job qualifies the client's referral.
    await require('./referrals').maybeQualifyReferral(job.clientId, jobId).catch(() => {});
    await NotificationService.notifyUser({
      uid: job.artisanId, event: 'payout_released', jobId,
      amount: claim.artisanNetLabor,
      message: `Escrow released: ₦${claim.artisanNetLabor} payout sent to your bank account.`,
    });
    Logger.info(`Escrow RELEASED for job ${jobId}: artisan ₦${claim.artisanNetLabor}, commission ₦${claim.commission}, disbursed ₦${disbursed}`);
    return { success: true, escrowStatus: 'RELEASED', artisanNetLabor: claim.artisanNetLabor, commission: claim.commission, supplierDisbursements: disbursed, transferReference: claim.transferReference };
  },

  /**
   * Full refund, only pre-disbursement and pre-release. Transactional claim
   * HELD→REFUNDING→REFUNDED closes the double-refund race.
   */
  async refundPayment(jobId, reason = 'client_request') {
    const jobRef = fb.db.collection('jobs').doc(jobId);
    const jobSnap = await jobRef.get();
    if (!jobSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
    const job = jobSnap.data();
    if (!job.paymentReference) throw new ApiError(400, 'No payment reference associated with this job.', 'NO_PAYMENT');
    const payRef = fb.db.collection('payments').doc(job.paymentReference);
    const paySnap0 = await payRef.get();
    if (!paySnap0.exists) throw new ApiError(404, 'Payment document not found', 'PAYMENT_NOT_FOUND');
    const disbursed = await this.proformaDisbursed(jobId, paySnap0.data());

    let claim = null;
    await fb.db.runTransaction(async (tx) => {
      const [pSnap, jSnap] = await Promise.all([tx.get(payRef), tx.get(jobRef)]);
      const p = pSnap.data();
      if (jSnap.data()?.openDisputeId) {
        throw new ApiError(409, 'Funds are frozen by an open dispute; only an admin dispute decision can move them.', 'DISPUTE_FROZEN');
      }
      if (p.escrowStatus === 'REFUNDED' || p.status === 'refunded') { claim = { alreadyRefunded: true }; return; }
      if (p.escrowStatus === 'RELEASED' || p.escrowStatus === 'RELEASING') {
        throw new ApiError(409, 'Escrow has been released to the artisan; a full refund is no longer possible.', 'ALREADY_RELEASED');
      }
      if (disbursed > 0) {
        throw new ApiError(409, 'Supplier proforma funds have already been disbursed; a full refund is no longer possible.', 'ALREADY_DISBURSED');
      }
      if (p.status !== 'paid' || !HELD_STATES.includes(p.escrowStatus)) {
        throw new ApiError(409, `Payment is ${p.status}/${p.escrowStatus}; it cannot be refunded.`, 'NOT_REFUNDABLE');
      }
      tx.update(payRef, { escrowStatus: 'REFUNDING', refundReason: reason, updatedAt: now() });
      claim = { payment: p };
    });

    if (claim.alreadyRefunded) return { success: true, alreadyRefunded: true, escrowStatus: 'REFUNDED' };

    try {
      await PaystackService.refundTransaction({
        reference: claim.payment.reference,
        merchantNote: `Artiva refund: ${reason} for job ${jobId}`,
      });
    } catch (err) {
      await fb.db.runTransaction(async (tx) => {
        const pSnap = await tx.get(payRef);
        if (pSnap.data().escrowStatus === 'REFUNDING') tx.update(payRef, { escrowStatus: 'HELD', refundError: err.message, updatedAt: now() });
      }).catch(() => {});
      throw err;
    }

    await fb.db.runTransaction(async (tx) => {
      tx.update(payRef, { status: 'refunded', escrowStatus: 'REFUNDED', refundReason: reason, refundedAt: now(), updatedAt: now() });
      tx.update(jobRef, { status: 'refunded', escrowStatus: 'REFUNDED', escrow_status: 'REFUNDED', refundReason: reason, noResponseDeadline: fb.FieldValue.delete(), updatedAt: now() });
    });
    await NotificationService.notifyUser({
      uid: claim.payment.clientId, event: 'refund_issued', jobId,
      amount: claim.payment.amount,
      message: `Your payment of ₦${claim.payment.amount} has been refunded.`,
    });
    Logger.info(`Refund processed for job ${jobId} (ref ${claim.payment.reference}), reason: ${reason}`);
    return { success: true, escrowStatus: 'REFUNDED', message: 'Refund processed successfully' };
  },
};

module.exports = { EscrowService, PLATFORM_MATCH_FEE, COMMISSION_RATE };
