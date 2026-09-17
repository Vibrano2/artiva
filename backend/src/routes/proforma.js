const express = require('express');
const router = express.Router();
const { db, FieldValue } = require('../config/firebase');
const { requireAuth } = require('../middleware/auth');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');

/**
 * PRD Section 7.6 & 9.4: Artisan Submits Supplier Proforma Invoice
 */
router.post('/submit', requireAuth, asyncHandler(async (req, res) => {
  const artisanUid = req.user.uid;
  const {
    jobId,
    supplierName,
    totalAmount,
    invoiceUrl,
    supplierAccount = {}
  } = req.body;

  if (!jobId) throw new ApiError(400, 'jobId is required');
  if (!supplierName) throw new ApiError(400, 'supplierName is required');
  if (!totalAmount || Number(totalAmount) <= 0) {
    throw new ApiError(400, 'A valid totalAmount is required');
  }

  const jobRef = db.collection('jobs').doc(jobId);
  const jobSnap = await jobRef.get();
  if (!jobSnap.exists) throw new ApiError(404, 'Job not found');

  const job = jobSnap.data();
  if (job.artisanId !== artisanUid && !req.user.admin) {
    throw new ApiError(403, 'Only the assigned artisan can submit proforma invoices');
  }

  const proformaData = {
    jobId,
    artisanId: artisanUid,
    supplier_name: supplierName,
    total_amount: Number(totalAmount),
    invoice_url: invoiceUrl || null,
    supplierAccount: {
      accountNumber: supplierAccount.accountNumber || '',
      bankCode: supplierAccount.bankCode || '',
      accountName: supplierAccount.accountName || supplierName
    },
    status: 'pending',
    payoutStatus: 'pending',
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  };

  const docRef = await db.collection('proformas').add(proformaData);

  // Notify admin queue
  await db.collection('notifications').add({
    userId: process.env.ADMIN_UID || 'admin',
    type: 'proforma_submitted',
    message: `New proforma invoice submitted for ₦${totalAmount} on job ${jobId}.`,
    jobId,
    proformaId: docRef.id,
    read: false,
    createdAt: FieldValue.serverTimestamp()
  });

  Logger.info(`Proforma submitted: ${docRef.id} for job ${jobId} (Amount: ₦${totalAmount})`);
  return res.status(201).json({
    success: true,
    message: 'Proforma invoice submitted for admin verification',
    data: { id: docRef.id, ...proformaData }
  });
}));

/**
 * List Proforma Invoices for a Job
 */
router.get('/job/:jobId', requireAuth, asyncHandler(async (req, res) => {
  const { jobId } = req.params;
  const snap = await db.collection('proformas').where('jobId', '==', jobId).get();
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  return res.json({ success: true, count: list.length, data: list });
}));

module.exports = router;
