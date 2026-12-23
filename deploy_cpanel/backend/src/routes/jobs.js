const express = require('express');
const router = express.Router();
const fb = require('../config/firebase');
const { requireAuth } = require('../middleware/auth');
const { MatchingService, normalizeTrade } = require('../services/matching');
const { EscrowService } = require('../services/escrow');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { jobView, publicArtisan, isAdminUser, notify, analytics, requirePositiveAmount } = require('../utils/helpers');

const now = () => fb.FieldValue.serverTimestamp();
const matchIdFor = (jobId, artisanId) => `${jobId}_${artisanId}`;

async function loadJob(id) {
  const ref = fb.db.collection('jobs').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
  return { ref, job: snap.data() };
}

function assertParticipant(job, user) {
  if (job.clientId !== user.uid && job.artisanId !== user.uid && !isAdminUser(user)) {
    throw new ApiError(403, 'You are not a participant in this job.', 'PERMISSION_DENIED');
  }
}

async function storeMatches(jobId, job, matches) {
  const stored = [];
  for (const match of matches) {
    const matchId = matchIdFor(jobId, match.artisan.uid);
    const ref = fb.db.collection('matches').doc(matchId);
    const existing = await ref.get();
    const status = existing.exists && existing.data().status === 'accepted' ? 'accepted' : 'proposed';
    await ref.set({
      matchId, jobId, clientId: job.clientId, artisanId: match.artisan.uid,
      status, score: match.score, updatedAt: now(),
      createdAt: existing.exists ? existing.data().createdAt : now(),
    }, { merge: true });
    stored.push({ match_id: matchId, status, score: match.score, distance_km: null, artisan: match.artisan });
  }
  return stored;
}

router.post('/', requireAuth, asyncHandler(async (req, res) => {
  const body = req.body || {};
  const trade = String(body.trade_needed || body.trade || '').trim();
  const description = String(body.description || '').trim();
  if (!trade) throw new ApiError(400, 'trade_needed is required');
  if (!description) throw new ApiError(400, 'description is required');
  const budget = requirePositiveAmount(body.budget ?? body.job_value, 'budget');
  if (budget > 100_000_000) throw new ApiError(400, 'budget exceeds the maximum supported job value');
  const location = body.location_details || body.location || null;
  const photos = (Array.isArray(body.photos) ? body.photos : [])
    .filter((p) => typeof p === 'string' && p.startsWith('https://')).slice(0, 10);

  const newJob = {
    clientId: req.user.uid, client_id: req.user.uid,
    artisanId: null, artisan_id: null,
    trade, trade_needed: trade,
    title: String(body.title || `${trade} service request`).trim().slice(0, 100),
    description: description.slice(0, 5000),
    location, location_details: location,
    urgency: String(body.urgency || body.timing || 'Today'),
    budget, job_value: budget, locked_job_value: null,
    photos,
    status: 'open',
    escrowStatus: 'unfunded', escrow_status: 'unfunded',
    tracking_state: 'awaiting_departure',
    createdAt: now(), updatedAt: now(),
  };
  const docRef = await fb.db.collection('jobs').add(newJob);
  await analytics('job_posted', req.user.uid, { jobId: docRef.id, trade });
  Logger.info(`Job created: ${docRef.id} by client ${req.user.uid} (${trade})`);
  const view = jobView(docRef.id, newJob);
  return res.status(201).json({ success: true, data: { job: view, ...view } });
}));

/** Own jobs only (as client or assigned artisan); admin sees all. */
router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const uid = req.user.uid;
  let docs;
  if (isAdminUser(req.user)) {
    docs = (await fb.db.collection('jobs').get()).docs;
  } else {
    const [asClient, asArtisan] = await Promise.all([
      fb.db.collection('jobs').where('clientId', '==', uid).get(),
      fb.db.collection('jobs').where('artisanId', '==', uid).get(),
    ]);
    const byId = new Map();
    [...asClient.docs, ...asArtisan.docs].forEach((d) => byId.set(d.id, d));
    docs = [...byId.values()];
  }
  let jobs = docs.map((d) => jobView(d.id, d.data()));
  const { trade, location, status, urgency } = req.query;
  if (status) jobs = jobs.filter((j) => j.status === status);
  if (trade) jobs = jobs.filter((j) => normalizeTrade(j.trade) === normalizeTrade(trade));
  if (urgency) jobs = jobs.filter((j) => j.urgency === urgency);
  if (location) jobs = jobs.filter((j) => JSON.stringify(j.location || '').toLowerCase().includes(String(location).toLowerCase().split('(')[0].trim()));
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
  const page = jobs.slice(offset, offset + limit);
  return res.json({ success: true, count: jobs.length, data: { jobs: page } });
}));

router.get('/:id', requireAuth, asyncHandler(async (req, res) => {
  const { job } = await loadJob(req.params.id);
  assertParticipant(job, req.user);
  const view = jobView(req.params.id, job);
  return res.json({ success: true, data: { job: view, ...view } });
}));

/** Run matching and store match records. Client owner or admin. */
router.post('/:id/match', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { job } = await loadJob(id);
  if (job.clientId !== req.user.uid && !isAdminUser(req.user)) {
    throw new ApiError(403, 'Only the job owner can run matching.', 'PERMISSION_DENIED');
  }
  if (['completed', 'refunded', 'cancelled'].includes(job.status)) {
    throw new ApiError(409, `Job is ${job.status}; matching is closed.`, 'JOB_CLOSED');
  }
  const matches = await storeMatches(id, job, await MatchingService.getMatchingArtisans(id));
  await analytics('artisan_matched', req.user.uid, { jobId: id, matchCount: matches.length });
  return res.json({ success: true, count: matches.length, data: { matches } });
}));

router.get('/:id/matches', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { job } = await loadJob(id);
  assertParticipant(job, req.user);
  const snap = await fb.db.collection('matches').where('jobId', '==', id).get();
  const matches = [];
  for (const doc of snap.docs) {
    const m = doc.data();
    const profileSnap = await fb.db.collection('artisanProfiles').doc(m.artisanId).get();
    if (!profileSnap.exists) continue;
    matches.push({
      match_id: doc.id, status: m.status, score: m.score, distance_km: null,
      artisan: publicArtisan(m.artisanId, profileSnap.data()),
    });
  }
  matches.sort((a, b) => (b.score || 0) - (a.score || 0));
  return res.json({ success: true, count: matches.length, data: { matches } });
}));

/** Select artisan. Pre-payment only: no reassignment or price change after payment. */
router.post('/:id/select-artisan', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const artisanId = req.body.artisan_id || req.body.artisanId;
  if (!artisanId) throw new ApiError(400, 'artisan_id is required');
  const { ref, job } = await loadJob(id);
  if (job.clientId !== req.user.uid) throw new ApiError(403, 'Only the client can select an artisan', 'PERMISSION_DENIED');
  if (!['open', 'matched'].includes(job.status) || !['unfunded', 'pending'].includes(job.escrowStatus || 'unfunded')) {
    throw new ApiError(409, 'Artisan cannot be changed after payment or once work has started.', 'JOB_LOCKED');
  }
  let agreedPrice = null;
  const rawPrice = req.body.agreed_price ?? req.body.agreedPrice;
  if (rawPrice !== undefined && rawPrice !== null) agreedPrice = requirePositiveAmount(rawPrice, 'agreed_price');

  const profileSnap = await fb.db.collection('artisanProfiles').doc(artisanId).get();
  if (!profileSnap.exists) throw new ApiError(404, 'Artisan not found', 'ARTISAN_NOT_FOUND');
  const profile = profileSnap.data();
  if (!(profile.isVerified || profile.verified)) throw new ApiError(409, 'This artisan is not verified yet.', 'ARTISAN_NOT_VERIFIED');

  const price = agreedPrice ?? Number(job.locked_job_value ?? job.budget ?? job.job_value);
  if (!Number.isFinite(price) || price <= 0) throw new ApiError(400, 'A valid agreed price is required.', 'INVALID_AMOUNT');

  const matchId = matchIdFor(id, artisanId);
  await Promise.all([
    ref.update({
      artisanId, artisan_id: artisanId, status: 'matched',
      budget: price, job_value: price, locked_job_value: price, updatedAt: now(),
    }),
    fb.db.collection('matches').doc(matchId).set({
      matchId, jobId: id, clientId: req.user.uid, artisanId, status: 'accepted',
      score: null, createdAt: now(), updatedAt: now(),
    }, { merge: true }),
  ]);
  await notify(artisanId, {
    type: 'job_assigned',
    message: `You have been selected for a ${job.trade} job.`,
    jobId: id,
  }).catch(() => {});
  const data = { match_id: matchId, status: 'accepted', job_id: id, artisan_id: artisanId, agreed_price: price };
  return res.json({ success: true, message: 'Artisan selected for job', match_id: matchId, data });
}));

router.post('/:id/accept', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { ref, job } = await loadJob(id);
  if (job.artisanId !== req.user.uid) throw new ApiError(403, 'You are not the assigned artisan for this job', 'PERMISSION_DENIED');
  if (job.status === 'in_progress') return res.json({ success: true, message: 'Job already accepted', data: { status: 'in_progress' } });
  if (job.status !== 'matched') throw new ApiError(409, `Job is ${job.status}; it cannot be accepted.`, 'JOB_NOT_ACCEPTABLE');
  await ref.update({
    status: 'in_progress', artisanAcceptedAt: now(),
    noResponseDeadline: fb.FieldValue.delete(), updatedAt: now(),
  });
  await notify(job.clientId, { type: 'job_accepted', message: 'The artisan has accepted your job and will begin shortly.', jobId: id }).catch(() => {});
  return res.json({ success: true, message: 'Job accepted by artisan', data: { status: 'in_progress' } });
}));

router.post('/:id/progress', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { ref, job } = await loadJob(id);
  assertParticipant(job, req.user);
  if (!['matched', 'in_progress'].includes(job.status)) {
    throw new ApiError(409, `Job is ${job.status}; progress cannot be updated.`, 'JOB_NOT_ACTIVE');
  }
  const allowed = ['materials_purchased', 'work_started', 'in_progress', 'work_done'];
  const progressStatus = req.body.progress_status || req.body.progressStatus || 'in_progress';
  if (!allowed.includes(progressStatus)) throw new ApiError(400, `progress_status must be one of: ${allowed.join(', ')}`);
  await ref.update({ progressStatus, progress_status: progressStatus, lastProgressNote: String(req.body.note || '').slice(0, 1000), updatedAt: now() });
  return res.json({ success: true, message: 'Progress updated', data: { progress_status: progressStatus } });
}));

async function trackingTransition(req, res, target) {
  const { id } = req.params;
  const { ref, job } = await loadJob(id);
  if (job.artisanId !== req.user.uid) throw new ApiError(403, 'Only the assigned artisan can update tracking.', 'PERMISSION_DENIED');
  if (!['matched', 'in_progress'].includes(job.status)) {
    throw new ApiError(409, `Job is ${job.status}; tracking cannot be updated.`, 'JOB_NOT_ACTIVE');
  }
  const current = job.tracking_state || 'awaiting_departure';
  if (target === 'en_route' && current === 'arrived') throw new ApiError(409, 'Artisan has already arrived.', 'TRACKING_STATE');
  const update = { tracking_state: target, updatedAt: now(), noResponseDeadline: fb.FieldValue.delete() };
  if (target === 'en_route') update.trackingStartedAt = now();
  if (target === 'arrived') { update.trackingArrivedAt = now(); update.status = 'in_progress'; }
  await ref.update(update);
  await notify(job.clientId, {
    type: 'tracking_update',
    message: target === 'arrived' ? 'The artisan has arrived.' : 'The artisan is on the way.',
    jobId: id,
  }).catch(() => {});
  return res.json({ success: true, data: { job_id: id, tracking_state: target, status: target } });
}

router.post('/:id/tracking/start', requireAuth, asyncHandler((req, res) => trackingTransition(req, res, 'en_route')));
router.post('/:id/tracking/arrive', requireAuth, asyncHandler((req, res) => trackingTransition(req, res, 'arrived')));

/**
 * Complete + release escrow (+ optional rating, as the frontend sends both).
 * Release pays the artisan; failure surfaces and the job stays unreleased.
 */
router.post('/:id/complete', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { job } = await loadJob(id);
  const result = await EscrowService.releaseEscrowPayout(
    id, { uid: req.user.uid, isAdmin: isAdminUser(req.user) }, { completeTransition: true },
  );

  let ratingRecorded = false;
  const rating = req.body.rating !== undefined ? Number(req.body.rating) : null;
  if (rating !== null) {
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) throw new ApiError(400, 'Rating must be between 1 and 5');
    const ratingRef = fb.db.collection('ratings').doc(id);
    if (!(await ratingRef.get()).exists && job.artisanId) {
      await ratingRef.set({
        ratingId: id, jobId: id, artisanId: job.artisanId, clientId: req.user.uid,
        score: rating, review: String(req.body.review || '').slice(0, 2000), createdAt: now(),
      });
      await fb.db.collection('jobs').doc(id).update({ rating, review: String(req.body.review || '').slice(0, 2000), ratedAt: now() });
      await MatchingService.recalcReputation(job.artisanId).catch(() => {});
      ratingRecorded = true;
    }
  }
  await analytics('job_completed', req.user.uid, { jobId: id, artisanNetLabor: result.artisanNetLabor });
  return res.json({
    success: true, message: 'Job marked complete and escrow payout released',
    data: { ...result, rating_recorded: ratingRecorded },
  });
}));

router.post('/:id/rating', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const score = Number(req.body.score ?? req.body.rating);
  if (!Number.isFinite(score) || score < 1 || score > 5) throw new ApiError(400, 'Score must be a number between 1 and 5');
  const { ref, job } = await loadJob(id);
  if (job.clientId !== req.user.uid) throw new ApiError(403, 'Only the job owner can submit a rating', 'PERMISSION_DENIED');
  if (job.status !== 'completed') throw new ApiError(409, 'Only a completed job can be rated.', 'JOB_NOT_COMPLETED');
  const ratingRef = fb.db.collection('ratings').doc(id);
  if ((await ratingRef.get()).exists) throw new ApiError(409, 'A rating has already been submitted for this job', 'RATING_ALREADY_EXISTS');
  const review = String(req.body.review || '').slice(0, 2000);
  const ratingData = { ratingId: id, jobId: id, artisanId: job.artisanId, clientId: req.user.uid, score, review, createdAt: now() };
  await ratingRef.set(ratingData);
  await ref.update({ rating: score, review, ratedAt: now() });
  if (job.artisanId) await MatchingService.recalcReputation(job.artisanId).catch(() => {});
  return res.status(201).json({ success: true, message: 'Rating recorded successfully', data: { job_id: id, score, review } });
}));

module.exports = router;
