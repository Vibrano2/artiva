const express = require('express');
const router = express.Router();
const { db, FieldValue } = require('../config/firebase');
const { requireAdmin } = require('../middleware/auth');
const { MatchingService } = require('../services/matching');
const { PaystackService } = require('../services/paystack');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');

// All routes require Admin privileges
router.use(requireAdmin);

/**
 * PRD Section 6.3 AD-001 & 9.5: Artisan Verification Queue
 */
router.get('/verification-queue', asyncHandler(async (req, res) => {
  const snap = await db.collection('artisanProfiles').where('isVerified', '==', false).get();

  const queue = await Promise.all(
    snap.docs.map(async (doc) => {
      const pub = doc.data();
      const privSnap = await db.collection('privateArtisans').doc(doc.id).get();
      const priv = privSnap.exists ? privSnap.data() : {};

      return {
        id: doc.id,
        uid: doc.id,
        name: pub.name,
        phone: pub.phone,
        trade: pub.trade,
        services: pub.services || [],
        experienceYears: pub.experienceYears,
        location: pub.location,
        workPhotos: pub.workPhotos || [],
        nin: priv.nin || null,
        idDocumentUrl: priv.idDocumentUrl || null,
        noResponseFlags: pub.no_response_flags || 0,
        createdAt: pub.createdAt
      };
    })
  );

  return res.json({ success: true, count: queue.length, data: queue });
}));

/**
 * PRD Section 6.3 AD-001 & 9.5: Approve or Reject Artisan
 */
router.post('/verify/:artisanId', asyncHandler(async (req, res) => {
  const { artisanId } = req.params;
  const { approved, reason = '' } = req.body;

  const isApproved = Boolean(approved);
  const profileRef = db.collection('artisanProfiles').doc(artisanId);
  const snap = await profileRef.get();
  if (!snap.exists) throw new ApiError(404, 'Artisan not found');

  if (isApproved) {
    await profileRef.update({
      isVerified: true,
      verified: true,
      verificationStatus: 'approved',
      verifiedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });

    // Recalculate priority score with verification bonus
    await MatchingService.recalcReputation(artisanId);

    // Notify artisan
    await db.collection('notifications').add({
      userId: artisanId,
      type: 'verification_approved',
      message: 'Congratulations! Your profile has been verified. You can now receive job matches.',
      read: false,
      createdAt: FieldValue.serverTimestamp()
    });

    Logger.info(`Artisan approved & verified: ${artisanId}`);
    return res.json({ success: true, message: 'Artisan approved and verified' });
  } else {
    await profileRef.update({
      isVerified: false,
      verified: false,
      verificationStatus: 'rejected',
      rejectionReason: reason,
      updatedAt: FieldValue.serverTimestamp()
    });

    await db.collection('notifications').add({
      userId: artisanId,
      type: 'verification_rejected',
      message: `Your verification submission was not approved: ${reason}`,
      read: false,
      createdAt: FieldValue.serverTimestamp()
    });

    Logger.info(`Artisan rejected: ${artisanId}, reason: ${reason}`);
    return res.json({ success: true, message: 'Artisan rejected', reason });
  }
}));

/**
 * PRD Section 6.3 AD-003 & 9.5: Admin Dashboard Analytics
 */
router.get('/analytics', asyncHandler(async (req, res) => {
  const [usersSnap, jobsSnap, paymentsSnap, artisansSnap] = await Promise.all([
    db.collection('users').get(),
    db.collection('jobs').get(),
    db.collection('payments').get(),
    db.collection('artisanProfiles').get()
  ]);

  let totalMatchFees = 0;
  let totalCommission = 0;
  let totalVolume = 0;

  paymentsSnap.forEach((doc) => {
    const p = doc.data();
    if (p.status === 'paid' || p.escrowStatus === 'HELD' || p.escrowStatus === 'RELEASED') {
      totalMatchFees += Number(p.platformFee || 500);
      totalVolume += Number(p.amount || 0);
    }
    if (p.escrowStatus === 'RELEASED') {
      totalCommission += Number(p.commission || 0);
    }
  });

  const totalJobs = jobsSnap.size;
  let completedJobs = 0;
  jobsSnap.forEach((d) => {
    if (d.data().status === 'completed') completedJobs++;
  });

  const totalArtisans = artisansSnap.size;
  let verifiedArtisans = 0;
  artisansSnap.forEach((d) => {
    if (d.data().isVerified || d.data().verified) verifiedArtisans++;
  });

  return res.json({
    success: true,
    data: {
      totalRevenue: totalMatchFees + totalCommission,
      matchFeeRevenue: totalMatchFees,
      commissionRevenue: totalCommission,
      grossEscrowVolume: totalVolume,
      totalUsers: usersSnap.size,
      totalArtisans,
      verifiedArtisans,
      totalJobs,
      completedJobs,
      jobCompletionRate: totalJobs > 0 ? ((completedJobs / totalJobs) * 100).toFixed(1) + '%' : '0%'
    }
  });
}));

/**
 * PRD Section 6.3 AD-004 & 9.5: Non-Response Flags Queue
 */
router.get('/flags', asyncHandler(async (req, res) => {
  const snap = await db.collection('artisanProfiles').where('no_response_flags', '>', 0).get();
  const flags = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  return res.json({ success: true, count: flags.length, data: flags });
}));

/**
 * PRD Section 6.3 AD-005 & 9.5: Proforma Invoices Queue
 */
router.get('/proforma-queue', asyncHandler(async (req, res) => {
  const snap = await db.collection('proformas').where('status', '==', 'pending').get();
  const queue = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  return res.json({ success: true, count: queue.length, data: queue });
}));

/**
 * PRD Section 6.3 AD-005 & 9.5: Approve Proforma Invoice
 */
router.post('/proforma/:id/approve', asyncHandler(async (req, res) => {
  const { id } = req.params;
  const proformaRef = db.collection('proformas').doc(id);
  const snap = await proformaRef.get();
  if (!snap.exists) throw new ApiError(404, 'Proforma invoice not found');

  const proforma = snap.data();
  const jobRef = db.collection('jobs').doc(proforma.jobId);
  const jobSnap = await jobRef.get();

  // Trigger Paystack transfer to supplier if bank details provided
  let transferResult = null;
  const supplierAccount = proforma.supplierAccount || {};
  if (supplierAccount.accountNumber && supplierAccount.bankCode) {
    try {
      const recipient = await PaystackService.createTransferRecipient({
        name: supplierAccount.accountName || proforma.supplier_name,
        accountNumber: supplierAccount.accountNumber,
        bankCode: supplierAccount.bankCode
      });

      transferResult = await PaystackService.initiateTransfer({
        amountInKobo: Math.round(Number(proforma.total_amount) * 100),
        recipientCode: recipient.recipient_code,
        reason: `Artiva supplier disbursement for job ${proforma.jobId}`
      });
    } catch (err) {
      Logger.warn(`Automated supplier transfer skipped (manual transfer required): ${err.message}`);
    }
  }

  // Update status
  await db.runTransaction(async (tx) => {
    tx.update(proformaRef, {
      status: 'approved',
      payoutStatus: transferResult ? 'disbursed' : 'manual_pending',
      transferDetails: transferResult || null,
      approvedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });

    if (jobSnap.exists) {
      tx.update(jobRef, {
        escrowStatus: 'DISBURSED_PARTIAL',
        updatedAt: FieldValue.serverTimestamp()
      });
    }
  });

  // Notify artisan
  await db.collection('notifications').add({
    userId: proforma.artisanId,
    type: 'proforma_approved',
    message: `Your proforma invoice for ₦${proforma.total_amount} was approved and paid directly to ${proforma.supplier_name}.`,
    jobId: proforma.jobId,
    read: false,
    createdAt: FieldValue.serverTimestamp()
  });

  Logger.info(`Proforma ${id} approved for supplier ${proforma.supplier_name} (₦${proforma.total_amount})`);
  return res.json({
    success: true,
    message: 'Proforma approved and payout initiated',
    data: { id, status: 'approved' }
  });
}));

/**
 * Reject Proforma Invoice
 */
router.post('/proforma/:id/reject', asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { reason = 'Rejected by admin' } = req.body;

  const proformaRef = db.collection('proformas').doc(id);
  const snap = await proformaRef.get();
  if (!snap.exists) throw new ApiError(404, 'Proforma invoice not found');

  const proforma = snap.data();
  await proformaRef.update({
    status: 'rejected',
    payoutStatus: 'rejected',
    rejectionReason: reason,
    updatedAt: FieldValue.serverTimestamp()
  });

  // Notify artisan
  await db.collection('notifications').add({
    userId: proforma.artisanId,
    type: 'proforma_rejected',
    message: `Proforma invoice for ${proforma.supplier_name} was rejected: ${reason}`,
    jobId: proforma.jobId,
    read: false,
    createdAt: FieldValue.serverTimestamp()
  });

  return res.json({ success: true, message: 'Proforma rejected', reason });
}));

module.exports = router;
