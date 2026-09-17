const express = require('express');
const router = express.Router();
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { callableHandler } = require('../middleware/callableAdapter');
const { EscrowService } = require('../services/escrow');
const { PaystackService } = require('../services/paystack');
const { MatchingService } = require('../services/matching');
const { db, auth, FieldValue } = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');

// ─── Payment Callables ────────────────────────────────────────────────────────
router.post('/initializePayment', requireAuth, callableHandler(async (data, context) => {
  const { jobId, email } = data;
  if (!jobId) throw new ApiError(400, 'jobId is required');

  const receiptEmail = email || context.auth?.token?.email || 'customer@myartiva.app';
  return EscrowService.initializeEscrow({
    jobId,
    clientUid: context.auth.uid,
    email: receiptEmail
  });
}));

router.post('/verifyPayment', requireAuth, callableHandler(async (data) => {
  const { reference } = data;
  if (!reference) throw new ApiError(400, 'reference is required');

  const paystackData = await PaystackService.verifyTransaction(reference);
  if (paystackData.status === 'success') {
    await EscrowService.markPaymentPaid(reference, paystackData);
  }

  return {
    status: paystackData.status,
    reference: paystackData.reference,
    amount: paystackData.amount / 100,
    currency: paystackData.currency
  };
}));

router.post('/releaseEscrowPayout', requireAuth, callableHandler(async (data, context) => {
  const { jobId } = data;
  if (!jobId) throw new ApiError(400, 'jobId is required');
  return EscrowService.releaseEscrowPayout(jobId, context.auth.uid);
}));

router.post('/refundPayment', requireAdmin, callableHandler(async (data) => {
  const { jobId, reason = 'admin_discretion' } = data;
  if (!jobId) throw new ApiError(400, 'jobId is required');
  return EscrowService.refundPayment(jobId, reason);
}));

router.post('/registerPaystackRecipient', requireAuth, callableHandler(async (data, context) => {
  const { accountNumber, bankCode, accountName } = data;
  if (!accountNumber || !bankCode || !accountName) {
    throw new ApiError(400, 'Missing bank details');
  }

  const recipient = await PaystackService.createTransferRecipient({
    name: accountName,
    accountNumber,
    bankCode
  });

  await db.collection('artisanProfiles').doc(context.auth.uid).update({
    bankDetails: {
      accountNumber,
      bankCode,
      accountName,
      recipientCode: recipient.recipient_code
    },
    updatedAt: FieldValue.serverTimestamp()
  });

  return { success: true, recipientCode: recipient.recipient_code };
}));

// ─── Job & Artisan Callables ──────────────────────────────────────────────────
router.post('/selectArtisan', requireAuth, callableHandler(async (data, context) => {
  const { jobId, artisanId, agreedPrice } = data;
  const jobRef = db.collection('jobs').doc(jobId);
  const snap = await jobRef.get();
  if (!snap.exists) throw new ApiError(404, 'Job not found');

  if (snap.data().clientId !== context.auth.uid) {
    throw new ApiError(403, 'Permission denied');
  }

  const update = { artisanId, status: 'matched', updatedAt: FieldValue.serverTimestamp() };
  if (agreedPrice) {
    update.budget = Number(agreedPrice);
    update.locked_job_value = Number(agreedPrice);
  }

  await jobRef.update(update);
  return { success: true };
}));

router.post('/acceptJob', requireAuth, callableHandler(async (data, context) => {
  const { jobId } = data;
  const jobRef = db.collection('jobs').doc(jobId);
  const snap = await jobRef.get();
  if (!snap.exists) throw new ApiError(404, 'Job not found');

  if (snap.data().artisanId !== context.auth.uid) {
    throw new ApiError(403, 'Permission denied');
  }

  await jobRef.update({
    status: 'in_progress',
    artisanAcceptedAt: FieldValue.serverTimestamp(),
    noResponseDeadline: FieldValue.delete(),
    updatedAt: FieldValue.serverTimestamp()
  });

  return { success: true };
}));

router.post('/updateJobProgress', requireAuth, callableHandler(async (data, context) => {
  const { jobId, progressStatus, note } = data;
  const jobRef = db.collection('jobs').doc(jobId);
  const snap = await jobRef.get();
  if (!snap.exists) throw new ApiError(404, 'Job not found');

  const job = snap.data();
  if (job.clientId !== context.auth.uid && job.artisanId !== context.auth.uid) {
    throw new ApiError(403, 'Permission denied');
  }

  await jobRef.update({
    progressStatus: progressStatus || 'in_progress',
    lastProgressNote: note || '',
    updatedAt: FieldValue.serverTimestamp()
  });

  return { success: true };
}));

router.post('/completeJob', requireAuth, callableHandler(async (data, context) => {
  const { jobId } = data;
  return EscrowService.releaseEscrowPayout(jobId, context.auth.uid);
}));

router.post('/submitRating', requireAuth, callableHandler(async (data, context) => {
  const { jobId, score, review = '' } = data;
  const ratingScore = Number(score);
  if (!ratingScore || ratingScore < 1 || ratingScore > 5) {
    throw new ApiError(400, 'Score must be 1-5');
  }

  const jobRef = db.collection('jobs').doc(jobId);
  const snap = await jobRef.get();
  if (!snap.exists) throw new ApiError(404, 'Job not found');

  const job = snap.data();
  if (job.clientId !== context.auth.uid) {
    throw new ApiError(403, 'Permission denied');
  }

  const ratingRef = db.collection('ratings').doc(jobId);
  const existing = await ratingRef.get();
  if (existing.exists) {
    throw new ApiError(409, 'Rating already submitted', 'ALREADY_EXISTS');
  }

  await ratingRef.set({
    ratingId: jobId,
    jobId,
    artisanId: job.artisanId,
    clientId: context.auth.uid,
    score: ratingScore,
    review,
    createdAt: FieldValue.serverTimestamp()
  });

  await jobRef.update({ rating: ratingScore, review, ratedAt: FieldValue.serverTimestamp() });

  if (job.artisanId) {
    await MatchingService.recalcReputation(job.artisanId);
  }

  return { success: true };
}));

// ─── Proforma Callables ───────────────────────────────────────────────────────
router.post('/submitProforma', requireAuth, callableHandler(async (data, context) => {
  const { jobId, supplierName, totalAmount, invoiceUrl, supplierAccount } = data;
  const proformaData = {
    jobId,
    artisanId: context.auth.uid,
    supplier_name: supplierName,
    total_amount: Number(totalAmount),
    invoice_url: invoiceUrl || null,
    supplierAccount: supplierAccount || {},
    status: 'pending',
    payoutStatus: 'pending',
    createdAt: FieldValue.serverTimestamp()
  };

  const doc = await db.collection('proformas').add(proformaData);
  return { id: doc.id, success: true };
}));

router.post('/approveProforma', requireAdmin, callableHandler(async (data) => {
  const { proformaId } = data;
  const docRef = db.collection('proformas').doc(proformaId);
  await docRef.update({
    status: 'approved',
    approvedAt: FieldValue.serverTimestamp()
  });
  return { success: true };
}));

router.post('/rejectProforma', requireAdmin, callableHandler(async (data) => {
  const { proformaId, reason } = data;
  const docRef = db.collection('proformas').doc(proformaId);
  await docRef.update({
    status: 'rejected',
    rejectionReason: reason || '',
    updatedAt: FieldValue.serverTimestamp()
  });
  return { success: true };
}));

// ─── Admin Callables ──────────────────────────────────────────────────────────
router.post('/bootstrapAdmin', requireAuth, callableHandler(async (_data, context) => {
  const adminUid = process.env.ADMIN_UID || '';
  if (context.auth.uid !== adminUid) {
    throw new ApiError(403, 'Caller UID does not match ADMIN_UID');
  }

  await auth.setCustomUserClaims(context.auth.uid, { admin: true });
  await db.collection('users').doc(context.auth.uid).set({
    role: 'admin',
    isAdmin: true,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  return { success: true, message: 'Admin claim granted' };
}));

router.post('/setAdminClaim', requireAdmin, callableHandler(async (data) => {
  const { targetUid, isAdmin } = data;
  await auth.setCustomUserClaims(targetUid, { admin: Boolean(isAdmin) });
  await db.collection('users').doc(targetUid).set({
    role: isAdmin ? 'admin' : 'client',
    isAdmin: Boolean(isAdmin),
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  return { success: true };
}));

router.post('/logAnalyticsEvent', callableHandler(async (data, context) => {
  const { eventType, metadata } = data;
  await db.collection('analyticsEvents').add({
    eventType: eventType || 'generic_event',
    userId: context.auth?.uid || null,
    metadata: metadata || {},
    timestamp: FieldValue.serverTimestamp()
  });
  return { success: true };
}));

module.exports = router;
