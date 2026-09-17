const express = require('express');
const router = express.Router();
const { db, FieldValue } = require('../config/firebase');
const { requireAuth } = require('../middleware/auth');
const { MatchingService } = require('../services/matching');
const { EscrowService } = require('../services/escrow');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');

/**
 * PRD Section 6.1 C-001 & 9.3: Create Job Posting
 */
router.post('/', requireAuth, asyncHandler(async (req, res) => {
  const clientUid = req.user.uid;
  const {
    trade,
    description,
    location = 'Life Camp',
    urgency = 'Today',
    budget = 0,
    address = ''
  } = req.body;

  if (!trade) throw new ApiError(400, 'Trade category is required');
  if (!description) throw new ApiError(400, 'Description is required');

  const newJob = {
    clientId: clientUid,
    trade,
    description,
    location,
    urgency,
    budget: Number(budget) || 0,
    price: Number(budget) || 0,
    address,
    status: 'open',
    escrowStatus: 'unfunded',
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  };

  const docRef = await db.collection('jobs').add(newJob);

  await db.collection('analyticsEvents').add({
    eventType: 'job_posted',
    userId: clientUid,
    metadata: { jobId: docRef.id, trade, urgency },
    timestamp: FieldValue.serverTimestamp()
  });

  Logger.info(`Job created: ${docRef.id} by client ${clientUid} (Trade: ${trade})`);
  return res.status(201).json({
    success: true,
    data: { id: docRef.id, ...newJob }
  });
}));

/**
 * Get user jobs (client or artisan)
 */
router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const uid = req.user.uid;
  const { status, role } = req.query;

  let query = db.collection('jobs');
  if (role === 'artisan') {
    query = query.where('artisanId', '==', uid);
  } else {
    query = query.where('clientId', '==', uid);
  }

  if (status) query = query.where('status', '==', status);

  const snap = await query.get();
  const jobs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  return res.json({ success: true, count: jobs.length, data: jobs });
}));

/**
 * PRD Section 9.3: Get Job Details
 */
router.get('/:id', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const snap = await db.collection('jobs').doc(id).get();
  if (!snap.exists) throw new ApiError(404, 'Job not found');

  return res.json({ success: true, data: { id: snap.id, ...snap.data() } });
}));

/**
 * PRD Section 7.2 & 9.3: Get Matching Artisans
 */
router.get('/:id/matches', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const matches = await MatchingService.getMatchingArtisans(id);

  // Track analytics event
  await db.collection('analyticsEvents').add({
    eventType: 'artisan_matched',
    userId: req.user.uid,
    metadata: { jobId: id, matchCount: matches.length },
    timestamp: FieldValue.serverTimestamp()
  });

  return res.json({
    success: true,
    count: matches.length,
    data: matches
  });
}));

/**
 * Select / Assign Artisan to Job
 */
router.post('/:id/select-artisan', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { artisanId, agreedPrice } = req.body;
  if (!artisanId) throw new ApiError(400, 'artisanId is required');

  const jobRef = db.collection('jobs').doc(id);
  const snap = await jobRef.get();
  if (!snap.exists) throw new ApiError(404, 'Job not found');

  const job = snap.data();
  if (job.clientId !== req.user.uid) {
    throw new ApiError(403, 'Only the client can select an artisan');
  }

  const updateData = {
    artisanId,
    status: 'matched',
    updatedAt: FieldValue.serverTimestamp()
  };
  if (agreedPrice) {
    updateData.budget = Number(agreedPrice);
    updateData.locked_job_value = Number(agreedPrice);
  }

  await jobRef.update(updateData);

  // Notify artisan
  await db.collection('notifications').add({
    userId: artisanId,
    type: 'job_assigned',
    message: `You have been selected for a ${job.trade} job in ${job.location || 'Life Camp'}.`,
    jobId: id,
    read: false,
    createdAt: FieldValue.serverTimestamp()
  });

  return res.json({ success: true, message: 'Artisan selected for job', data: updateData });
}));

/**
 * Artisan Accepts Job
 */
router.post('/:id/accept', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const jobRef = db.collection('jobs').doc(id);
  const snap = await jobRef.get();
  if (!snap.exists) throw new ApiError(404, 'Job not found');

  const job = snap.data();
  if (job.artisanId !== req.user.uid) {
    throw new ApiError(403, 'You are not the assigned artisan for this job');
  }

  await jobRef.update({
    status: 'in_progress',
    artisanAcceptedAt: FieldValue.serverTimestamp(),
    noResponseDeadline: FieldValue.delete(), // Artisan accepted/responded
    updatedAt: FieldValue.serverTimestamp()
  });

  // Notify client
  await db.collection('notifications').add({
    userId: job.clientId,
    type: 'job_accepted',
    message: 'The artisan has accepted your job and will begin shortly.',
    jobId: id,
    read: false,
    createdAt: FieldValue.serverTimestamp()
  });

  return res.json({ success: true, message: 'Job accepted by artisan' });
}));

/**
 * Update Job Progress (e.g. materials_purchased, work_done)
 */
router.post('/:id/progress', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { progressStatus, note } = req.body;

  const jobRef = db.collection('jobs').doc(id);
  const snap = await jobRef.get();
  if (!snap.exists) throw new ApiError(404, 'Job not found');

  const job = snap.data();
  if (job.artisanId !== req.user.uid && job.clientId !== req.user.uid) {
    throw new ApiError(403, 'Unauthorized');
  }

  await jobRef.update({
    progressStatus: progressStatus || 'in_progress',
    lastProgressNote: note || '',
    updatedAt: FieldValue.serverTimestamp()
  });

  return res.json({ success: true, message: 'Progress updated' });
}));

/**
 * PRD Section 7.3 & 9.3: Mark Job Complete + Release Escrow
 */
router.post('/:id/complete', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const clientUid = req.user.uid;

  const escrowResult = await EscrowService.releaseEscrowPayout(id, clientUid);

  await db.collection('analyticsEvents').add({
    eventType: 'job_completed',
    userId: clientUid,
    metadata: { jobId: id, artisanNetLabor: escrowResult.artisanNetLabor, commission: escrowResult.commission },
    timestamp: FieldValue.serverTimestamp()
  });

  return res.json({
    success: true,
    message: 'Job marked complete and escrow payout released',
    data: escrowResult
  });
}));

/**
 * PRD Section 7.3 & 9.3: Submit Rating (Duplicate rejected with 409)
 */
router.post('/:id/rating', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const clientUid = req.user.uid;
  const { score, review = '' } = req.body;

  const ratingScore = Number(score);
  if (!ratingScore || ratingScore < 1 || ratingScore > 5) {
    throw new ApiError(400, 'Score must be a number between 1 and 5');
  }

  const jobRef = db.collection('jobs').doc(id);
  const jobSnap = await jobRef.get();
  if (!jobSnap.exists) throw new ApiError(404, 'Job not found');

  const job = jobSnap.data();
  if (job.clientId !== clientUid) {
    throw new ApiError(403, 'Only the job owner can submit a rating');
  }

  // Check for duplicate rating -> PRD Section 7.3: Reject with 409
  const ratingRef = db.collection('ratings').doc(id);
  const ratingSnap = await ratingRef.get();
  if (ratingSnap.exists) {
    throw new ApiError(409, 'A rating has already been submitted for this job', 'RATING_ALREADY_EXISTS');
  }

  const ratingData = {
    ratingId: id,
    jobId: id,
    artisanId: job.artisanId,
    clientId: clientUid,
    score: ratingScore,
    review,
    createdAt: FieldValue.serverTimestamp()
  };

  await ratingRef.set(ratingData);
  await jobRef.update({
    rating: ratingScore,
    review,
    ratedAt: FieldValue.serverTimestamp()
  });

  // Recalculate artisan reputation score
  if (job.artisanId) {
    await MatchingService.recalcReputation(job.artisanId);
  }

  await db.collection('analyticsEvents').add({
    eventType: 'rating_submitted',
    userId: clientUid,
    metadata: { jobId: id, artisanId: job.artisanId, score: ratingScore },
    timestamp: FieldValue.serverTimestamp()
  });

  return res.status(201).json({
    success: true,
    message: 'Rating recorded successfully',
    data: ratingData
  });
}));

module.exports = router;
