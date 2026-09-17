const express = require('express');
const router = express.Router();
const { db, FieldValue } = require('../config/firebase');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { PaystackService } = require('../services/paystack');
const { MatchingService } = require('../services/matching');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');

/**
 * PRD Section 7.1 & 9.2: 3-Step Artisan Signup
 */
router.post('/', requireAuth, asyncHandler(async (req, res) => {
  const uid = req.user.uid;
  const {
    name,
    phone,
    trade,
    services = [],
    experienceYears = 1,
    location = 'Life Camp',
    nin,
    idDocumentUrl,
    workPhotos = [],
    ndprConsent = true
  } = req.body;

  if (!trade) throw new ApiError(400, 'Trade is required');
  if (!nin) throw new ApiError(400, 'NIN is required for verification per PRD §7.1');

  // Initial Priority Score (v1)
  const initialPriorityScore = MatchingService.calculatePriorityScore({
    avgRating: 0,
    completedJobs: 0,
    responseSpeedMinutes: null,
    isVerified: false
  });

  const publicProfile = {
    uid,
    name: name || 'Artisan',
    phone: phone || req.user.phone_number || null,
    trade,
    services: Array.isArray(services) ? services : [services],
    experienceYears: Number(experienceYears) || 1,
    location,
    workPhotos: Array.isArray(workPhotos) ? workPhotos : [],
    available: true,
    isVerified: false,
    verified: false,
    reputation_score: 0.0,
    completed_jobs: 0,
    priority_score: initialPriorityScore,
    no_response_flags: 0,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  };

  // Store NDPR sensitive information securely
  const privateProfile = {
    uid,
    nin,
    idDocumentUrl: idDocumentUrl || null,
    ndprConsent: Boolean(ndprConsent),
    submittedAt: FieldValue.serverTimestamp()
  };

  await Promise.all([
    db.collection('artisanProfiles').doc(uid).set(publicProfile, { merge: true }),
    db.collection('privateArtisans').doc(uid).set(privateProfile, { merge: true }),
    db.collection('users').doc(uid).set({ role: 'artisan', updatedAt: FieldValue.serverTimestamp() }, { merge: true })
  ]);

  Logger.info(`New artisan registered and queued for verification: ${uid} (${trade})`);
  return res.status(201).json({
    success: true,
    message: 'Artisan profile submitted for verification',
    data: publicProfile
  });
}));

/**
 * PRD Section 9.2: List Artisans with Filters
 */
router.get('/', optionalAuth, asyncHandler(async (req, res) => {
  const { trade, available, location } = req.query;
  let query = db.collection('artisanProfiles');

  if (trade) query = query.where('trade', '==', trade);
  if (available !== undefined) query = query.where('available', '==', available === 'true');

  const snap = await query.get();
  const list = snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      uid: d.id,
      name: data.name,
      trade: data.trade,
      services: data.services,
      location: data.location,
      workPhotos: data.workPhotos,
      available: data.available,
      isVerified: Boolean(data.isVerified || data.verified),
      reputationScore: data.reputation_score || 0,
      completedJobs: data.completed_jobs || 0,
      priorityScore: data.priority_score || 0
    };
  });

  return res.json({ success: true, count: list.length, data: list });
}));

/**
 * PRD Section 9.2: Get Artisan Profile Detail (Masked NIN for non-admin)
 */
router.get('/:id', optionalAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const doc = await db.collection('artisanProfiles').doc(id).get();
  if (!doc.exists) throw new ApiError(404, 'Artisan profile not found');

  const data = doc.data();
  const isAdmin = req.user?.admin === true || req.user?.uid === process.env.ADMIN_UID;

  let privateData = {};
  if (isAdmin || req.user?.uid === id) {
    const privSnap = await db.collection('privateArtisans').doc(id).get();
    if (privSnap.exists) {
      privateData = privSnap.data();
    }
  }

  return res.json({
    success: true,
    data: {
      ...data,
      id: doc.id,
      nin: isAdmin ? privateData.nin : undefined,
      idDocumentUrl: isAdmin ? privateData.idDocumentUrl : undefined
    }
  });
}));

/**
 * PRD Section 9.2 & A-004: Toggle Availability
 */
router.patch('/:id/availability', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { available } = req.body;

  if (req.user.uid !== id && !req.user.admin) {
    throw new ApiError(403, 'You can only update your own availability');
  }

  const isAvailable = Boolean(available);
  await db.collection('artisanProfiles').doc(id).update({
    available: isAvailable,
    updatedAt: FieldValue.serverTimestamp()
  });

  return res.json({
    success: true,
    message: `Availability updated to ${isAvailable}`,
    available: isAvailable
  });
}));

/**
 * Register Paystack Bank Account for Payouts
 */
router.post('/bank-account', requireAuth, asyncHandler(async (req, res) => {
  const uid = req.user.uid;
  const { accountNumber, bankCode, accountName } = req.body;

  if (!accountNumber || !bankCode || !accountName) {
    throw new ApiError(400, 'accountNumber, bankCode, and accountName are required');
  }

  const recipient = await PaystackService.createTransferRecipient({
    name: accountName,
    accountNumber,
    bankCode
  });

  await db.collection('artisanProfiles').doc(uid).update({
    bankDetails: {
      accountNumber,
      bankCode,
      accountName,
      recipientCode: recipient.recipient_code
    },
    updatedAt: FieldValue.serverTimestamp()
  });

  return res.json({
    success: true,
    message: 'Bank account registered successfully',
    recipientCode: recipient.recipient_code
  });
}));

/**
 * PRD Section 6.2 & A-005: Artisan Dashboard Summary
 */
router.get('/:id/dashboard', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (req.user.uid !== id && !req.user.admin) {
    throw new ApiError(403, 'Access denied');
  }

  const [profileSnap, paymentsSnap, jobsSnap] = await Promise.all([
    db.collection('artisanProfiles').doc(id).get(),
    db.collection('payments').where('artisanId', '==', id).get(),
    db.collection('jobs').where('artisanId', '==', id).get()
  ]);

  const profile = profileSnap.exists ? profileSnap.data() : {};
  let heldTotal = 0;
  let releasedTotal = 0;

  paymentsSnap.forEach((d) => {
    const p = d.data();
    if (p.escrowStatus === 'HELD') heldTotal += Number(p.breakdown?.artisanLabor || p.jobValue || 0);
    if (p.escrowStatus === 'RELEASED') releasedTotal += Number(p.artisanNetLabor || 0);
  });

  return res.json({
    success: true,
    data: {
      held_total: heldTotal,
      released_total: releasedTotal,
      completed_jobs: profile.completed_jobs || 0,
      reputation_score: profile.reputation_score || 0,
      priority_score: profile.priority_score || 0,
      is_verified: Boolean(profile.isVerified || profile.verified),
      available: profile.available ?? true,
      no_response_flags: profile.no_response_flags || 0
    }
  });
}));

module.exports = router;
