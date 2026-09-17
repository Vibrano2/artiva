const { db, FieldValue } = require('../config/firebase');
const { PaystackService } = require('./paystack');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');

const PLATFORM_MATCH_FEE = 500; // ₦500 per PRD v1.9 Section 12.1
const COMMISSION_RATE = 0.10;   // 10% on job value

const EscrowService = {
  /**
   * PRD v1.9 Consolidated Checkout Breakdown
   */
  calculateBreakdown(jobValue) {
    const value = Math.max(0, Number(jobValue) || 0);
    const fee = PLATFORM_MATCH_FEE;
    const total = value + fee;
    const commission = Math.round(value * COMMISSION_RATE * 100) / 100;
    const artisanLabor = Math.round((value - commission) * 100) / 100;

    return {
      jobValue: value,
      platformFee: fee,
      total,
      totalInKobo: Math.round(total * 100),
      commission,
      artisanLabor
    };
  },

  /**
   * PRD Section 7.3: Initialize single consolidated Paystack checkout
   */
  async initializeEscrow({ jobId, clientUid, email }) {
    const jobRef = db.collection('jobs').doc(jobId);
    const jobSnap = await jobRef.get();
    if (!jobSnap.exists) {
      throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
    }

    const job = jobSnap.data();
    if (job.clientId && job.clientId !== clientUid) {
      throw new ApiError(403, 'Unauthorized access to this job', 'PERMISSION_DENIED');
    }

    const jobValue = Number(job.budget || job.locked_job_value || job.price || 0);
    if (!jobValue || jobValue <= 0) {
      throw new ApiError(400, 'A valid job value or agreed price is required for checkout', 'INVALID_AMOUNT');
    }

    const breakdown = this.calculateBreakdown(jobValue);
    const reference = `artiva_${jobId.slice(0, 8)}_${Date.now()}`;

    // Initialize with Paystack
    const paystackData = await PaystackService.initializePayment({
      email,
      amountInKobo: breakdown.totalInKobo,
      reference,
      metadata: {
        jobId,
        clientId: clientUid,
        artisanId: job.artisanId || null,
        breakdown
      }
    });

    // Record pending transaction in Firestore
    await db.collection('payments').doc(reference).set({
      reference,
      jobId,
      clientId: clientUid,
      artisanId: job.artisanId || null,
      jobValue: breakdown.jobValue,
      platformFee: breakdown.platformFee,
      amount: breakdown.total,
      currency: 'NGN',
      status: 'pending',
      escrowStatus: 'pending',
      breakdown,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });

    await jobRef.update({
      paymentInitializationReference: reference,
      updatedAt: FieldValue.serverTimestamp()
    });

    return {
      authorizationUrl: paystackData.authorization_url,
      accessCode: paystackData.access_code,
      reference,
      breakdown
    };
  },

  /**
   * Mark Payment Paid and start 4-hour countdown
   */
  async markPaymentPaid(reference, paystackTx = null) {
    const payRef = db.collection('payments').doc(reference);
    const paySnap = await payRef.get();
    if (!paySnap.exists) {
      throw new ApiError(404, 'Payment reference not found');
    }

    const payment = paySnap.data();
    if (payment.status === 'paid') {
      return payment; // Idempotent
    }

    // 4-Hour Deadline per PRD Section 7.3 & Section 14.2
    const noResponseDeadline = new Date(Date.now() + 4 * 60 * 60 * 1000);

    await db.runTransaction(async (tx) => {
      tx.update(payRef, {
        status: 'paid',
        escrowStatus: 'HELD',
        paidAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        paystackDetails: paystackTx || null
      });

      const jobRef = db.collection('jobs').doc(payment.jobId);
      tx.update(jobRef, {
        escrowStatus: 'HELD',
        status: 'matched',
        paymentReference: reference,
        noResponseDeadline,
        updatedAt: FieldValue.serverTimestamp()
      });
    });

    // Record event in analytics
    await db.collection('analyticsEvents').add({
      eventType: 'payment_success',
      userId: payment.clientId,
      metadata: {
        jobId: payment.jobId,
        reference,
        amount: payment.amount
      },
      timestamp: FieldValue.serverTimestamp()
    });

    Logger.info(`Payment verified and escrow locked for job ${payment.jobId}, ref: ${reference}`);
    return { ...payment, status: 'paid', escrowStatus: 'HELD' };
  },

  /**
   * Release Escrow Payout upon Mark Complete
   */
  async releaseEscrowPayout(jobId, clientUid) {
    const jobRef = db.collection('jobs').doc(jobId);
    const jobSnap = await jobRef.get();
    if (!jobSnap.exists) {
      throw new ApiError(404, 'Job not found');
    }

    const job = jobSnap.data();
    if (job.clientId !== clientUid) {
      throw new ApiError(403, 'Only the client who booked the job can release escrow payout');
    }

    if (!job.paymentReference) {
      throw new ApiError(400, 'No payment found for this job');
    }

    const payRef = db.collection('payments').doc(job.paymentReference);
    const paySnap = await payRef.get();
    if (!paySnap.exists || paySnap.data().status !== 'paid') {
      throw new ApiError(400, 'Payment is not in funded status');
    }

    const payment = paySnap.data();
    if (payment.escrowStatus === 'RELEASED') {
      return { success: true, message: 'Escrow has already been released' };
    }

    const jobValue = Number(payment.jobValue || 0);
    const commission = Math.round(jobValue * COMMISSION_RATE * 100) / 100;

    // Check if any proforma supplier payouts were disbursed
    const proformasSnap = await db.collection('proformas').where('jobId', '==', jobId).get();
    let supplierDisbursements = 0;
    proformasSnap.forEach((doc) => {
      const data = doc.data();
      if (data.payoutStatus === 'disbursed' || data.payoutStatus === 'confirmed') {
        supplierDisbursements += Number(data.total_amount || 0);
      }
    });

    const artisanNetLabor = Math.max(0, Math.round((jobValue - commission - supplierDisbursements) * 100) / 100);

    await db.runTransaction(async (tx) => {
      tx.update(payRef, {
        escrowStatus: 'RELEASED',
        commission,
        artisanNetLabor,
        supplierDisbursements,
        releasedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });

      tx.update(jobRef, {
        escrowStatus: 'RELEASED',
        status: 'completed',
        completedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
    });

    Logger.info(`Escrow released for job ${jobId}. Artisan net: ₦${artisanNetLabor}, Commission: ₦${commission}`);
    return {
      success: true,
      artisanNetLabor,
      commission,
      supplierDisbursements,
      escrowStatus: 'RELEASED'
    };
  },

  /**
   * Refund escrow payment (e.g. 4-hour non-response or mutual cancellation)
   */
  async refundPayment(jobId, reason = 'client_request') {
    const jobRef = db.collection('jobs').doc(jobId);
    const jobSnap = await jobRef.get();
    if (!jobSnap.exists) throw new ApiError(404, 'Job not found');

    const job = jobSnap.data();
    if (!job.paymentReference) throw new ApiError(400, 'No payment reference associated with this job');

    const payRef = db.collection('payments').doc(job.paymentReference);
    const paySnap = await payRef.get();
    if (!paySnap.exists) throw new ApiError(404, 'Payment document not found');

    const payment = paySnap.data();
    if (payment.status !== 'paid') {
      throw new ApiError(400, `Cannot refund payment with status '${payment.status}'`);
    }

    // Call Paystack refund API
    await PaystackService.refundTransaction({
      reference: payment.reference,
      merchantNote: `Artiva refund: ${reason} for job ${jobId}`
    });

    await db.runTransaction(async (tx) => {
      tx.update(payRef, {
        status: 'refunded',
        escrowStatus: 'REFUNDED',
        refundReason: reason,
        refundedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });

      tx.update(jobRef, {
        status: 'refunded',
        escrowStatus: 'REFUNDED',
        refundReason: reason,
        updatedAt: FieldValue.serverTimestamp()
      });
    });

    Logger.info(`Refund processed for job ${jobId} (Ref: ${payment.reference}), reason: ${reason}`);
    return { success: true, message: 'Refund processed successfully' };
  }
};

module.exports = { EscrowService };
