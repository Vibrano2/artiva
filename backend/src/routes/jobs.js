const express = require('express');
const router = express.Router();
const fb = require('../config/firebase');
const { requireAuth } = require('../middleware/auth');
const { MatchingService, normalizeTrade } = require('../services/matching');
const { EscrowService } = require('../services/escrow');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { jobView, publicArtisan, hasAdminRole, notify, analytics, requirePositiveAmount, isDemoArtisan, isSelectableArtisan } = require('../utils/helpers');
const isAdminUser = (u) => hasAdminRole(u, 'support', 'disputes', 'finance');
const Scheduling = require('../services/scheduling');
const Quotes = require('../services/quotes');
const Catalogue = require('../services/catalogue');
const Safety = require('../services/safety');
const CustomerCore = require('../services/customerCore');
const Organizations = require('../services/organizations');
const { WalletService } = require('../services/wallet');
const { PromoService } = require('../services/promos');
const { sanitizeAttribution } = require('../utils/attribution');
const JobPhotos = require('../services/jobPhotos');
const Batch8 = require('../services/batch8');
const { uploadImage, removeUpload, serveUpload } = require('../middleware/upload');
const { verifyFileLink } = require('../utils/fileLinks');
const crypto = require('crypto');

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

/** Read access: participants, admin, or any active member of the job's org. */
async function assertCanViewJob(job, user) {
  if (job.clientId === user.uid || job.artisanId === user.uid || isAdminUser(user)) return;
  if (await Organizations.isOrgMemberOfJob(job, user.uid)) return;
  throw new ApiError(403, 'You are not a participant in this job.', 'PERMISSION_DENIED');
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
    stored.push({ match_id: matchId, status, score: match.score, distance_km: null, preferred: Boolean(match.preferred), artisan: match.artisan });
  }
  return stored;
}

/**
 * Upload one job photo before creating the job (upload-then-create).
 * Returns a photo_id to pass in photo_ids[] on POST /api/jobs within 24h.
 * Private storage, magic-byte checked, metadata stripped, rate limited by
 * the shared upload limiter. See docs/JOB_PHOTOS.md.
 */
router.post('/photos', requireAuth, uploadImage('job-photos'), asyncHandler(async (req, res) => {
  try {
    await Safety.assertNotSuspended(req.user.uid);
    const data = await JobPhotos.registerPendingPhoto(req.user.uid, req.uploadPath);
    return res.status(201).json({ success: true, data });
  } catch (err) {
    removeUpload(req.uploadPath);
    throw err;
  }
}));

router.post('/', requireAuth, require('../middleware/security').jobCreateLimiter, asyncHandler(async (req, res) => {
  await Safety.assertNotSuspended(req.user.uid);
  const body = req.body || {};
  const trade = String(body.trade_needed || body.trade || '').trim();
  const description = String(body.description || '').trim();
  if (!trade) throw new ApiError(400, 'trade_needed is required');
  if (!description) throw new ApiError(400, 'description is required');
  const budget = requirePositiveAmount(body.budget ?? body.job_value, 'budget');
  if (budget > 100_000_000) throw new ApiError(400, 'budget exceeds the maximum supported job value');
  const location = body.location_details || body.location || null;
  const schedule = Scheduling.parseSchedule(body);
  const quoteReq = Quotes.parseQuoteRequest(body, schedule);
  const photos = (Array.isArray(body.photos) ? body.photos : [])
    .filter((p) => typeof p === 'string' && p.startsWith('https://')).slice(0, 10);
  // Uploaded job photos (POST /api/jobs/photos first). Validated now so a
  // foreign/expired id fails before any job or approval is created; the
  // claim itself is atomic with job creation below.
  const photoIds = JobPhotos.parsePhotoIds(body, photos.length);
  if (photoIds.length) await JobPhotos.validatePhotoIds(req.user.uid, photoIds);
  // Org booking (optional): property address becomes the job location;
  // over-limit bookings create an approval request and NO job (202).
  const amountKobo = Math.round(budget * 100);
  const orgContext = await Organizations.resolveBookingContext(req.user.uid, body, {
    mode: quoteReq.mode, amountKobo,
  });
  if (orgContext?.approvalRequired) {
    return res.status(202).json({
      success: true,
      message: 'This booking is over your organisation spend limit, so it needs owner/admin approval first. No job has been created yet.',
      // No job yet, so photos stay pending (24h) and can be attached when
      // the approved booking is completed with the same photo_ids.
      data: { approval_required: true, approval: orgContext.approval, photo_ids: photoIds },
    });
  }
  const jobLocation = orgContext ? orgContext.location : location;
  const locationText = typeof jobLocation === 'string'
    ? jobLocation.trim()
    : [jobLocation?.address, jobLocation?.area, jobLocation?.city].filter(Boolean).join(' ').trim();
  if (!locationText) {
    throw new ApiError(400, 'Select your city and area so artisans near you can be matched.', 'LOCATION_REQUIRED');
  }

  const newJob = {
    clientId: req.user.uid, client_id: req.user.uid,
    artisanId: null, artisan_id: null,
    trade, trade_needed: trade,
    title: String(body.title || `${trade} service request`).trim().slice(0, 100),
    description: description.slice(0, 5000),
    location: jobLocation, location_details: jobLocation,
    ...Organizations.jobStamp(orgContext, amountKobo),
    urgency: schedule.scheduledFor ? 'Scheduled' : String(body.urgency || body.timing || 'Today'),
    scheduledFor: schedule.scheduledFor, scheduled_for: schedule.scheduledFor,
    scheduledLocal: schedule.scheduledLocal,
    durationMinutes: schedule.durationMinutes,
    budget, job_value: budget, locked_job_value: null,
    photos,
    status: 'open',
    // Multi-quote mode: budget is the client's target guidance; the agreed
    // price is locked only when a quote is accepted.
    mode: quoteReq.mode,
    quoteStatus: quoteReq.mode === 'quotes' ? 'open' : null,
    quoteDeadline: quoteReq.mode === 'quotes' ? quoteReq.quoteDeadline : null,
    quote_deadline: quoteReq.mode === 'quotes' ? quoteReq.quoteDeadline : null,
    quoteInviteLimit: quoteReq.mode === 'quotes' ? Quotes.quoteInviteLimit() : null,
    quoteExtended: false,
    acceptedQuoteId: null,
    escrowStatus: 'unfunded', escrow_status: 'unfunded',
    tracking_state: 'awaiting_departure',
    // Sanitized UTM attribution for this booking, when the frontend sends it.
    attribution: sanitizeAttribution(body),
    createdAt: now(), updatedAt: now(),
  };
  // With photos, job creation + photo claim are one transaction so a
  // photo can never attach twice or to another client's job.
  const docRef = photoIds.length
    ? await JobPhotos.createJobWithPhotos(
      req.user.uid, `job_${crypto.randomBytes(10).toString('hex')}`, newJob, photoIds,
    )
    : await fb.db.collection('jobs').add(newJob);
  if (photoIds.length) {
    newJob.photoUploads = (await docRef.get()).data().photoUploads;
  }
  await Organizations.markApprovalConsumed(orgContext, docRef.id);
  await analytics('job_posted', req.user.uid, { jobId: docRef.id, trade, mode: quoteReq.mode });
  Logger.info(`Job created: ${docRef.id} by client ${req.user.uid} (${trade}, mode ${quoteReq.mode})`);
  const view = jobView(docRef.id, newJob);
  if (quoteReq.mode !== 'quotes') {
    return res.status(201).json({ success: true, data: { job: view, ...view } });
  }
  let invitedCount = 0;
  let inviteRejected = [];
  let inviteError = null;
  try {
    const result = await Quotes.inviteForNewJob(docRef.id, newJob, quoteReq.specificIds);
    invitedCount = result.invited.length;
    inviteRejected = result.rejected;
  } catch (err) {
    // The job/round exist; surface the invite failure honestly instead of
    // failing a creation that already happened. Client can invite favorites
    // via POST /:id/quotes/invite.
    Logger.error(`Quote invites failed for job ${docRef.id}: ${err.message}`);
    inviteError = 'Invitations could not be sent automatically; invite favorites from the job page.';
  }
  return res.status(201).json({
    success: true,
    data: {
      job: view, ...view,
      invited_count: invitedCount, invite_rejected: inviteRejected,
      ...(inviteError ? { invite_error: inviteError } : {}),
    },
  });
}));

/** Own jobs only (as client or assigned artisan); admin sees all. */
router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const uid = req.user.uid;
  let docs;
  if (isAdminUser(req.user)) {
    // Bounded scan (P2 audit): newest first, capped; filters apply
    // within the cap and truncated flags a fuller history exists.
    docs = (await fb.db.collection('jobs').orderBy('createdAt', 'desc').limit(1000).get()).docs;
  } else {
    const [asClient, asArtisan] = await Promise.all([
      fb.db.collection('jobs').where('clientId', '==', uid).limit(1000).get(),
      fb.db.collection('jobs').where('artisanId', '==', uid).limit(1000).get(),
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
  return res.json({
    success: true, count: jobs.length,
    data: { jobs: page, offset, limit, has_more: offset + page.length < jobs.length, truncated: docs.length >= 1000 },
  });
}));

router.get('/:id', requireAuth, asyncHandler(async (req, res) => {
  const { job } = await loadJob(req.params.id);
  await assertCanViewJob(job, req.user);
  const view = jobView(req.params.id, job);
  return res.json({ success: true, data: { job: view, ...view } });
}));

/**
 * One uploaded job photo: 5-minute signed link (minted in jobView for
 * image tags, which send no Authorization header), or Bearer auth for the
 * client, assigned artisan, org member, admin, or an artisan currently
 * invited to quote / accept this job. Nobody else, no public listing.
 */
router.get('/:id/photos/:index', asyncHandler(async (req, res, next) => {
  const serve = async () => {
    const { job } = await loadJob(req.params.id);
    const entries = JobPhotos.jobPhotoEntries(job);
    const entry = entries[Number(req.params.index)];
    if (!entry) throw new ApiError(404, 'Photo not found', 'PHOTO_NOT_FOUND');
    return serveUpload(res, entry.path, ['job-photos']);
  };
  if (verifyFileLink(req)) return serve();
  return requireAuth(req, res, async (err) => {
    if (err) return next(err);
    try {
      const { job } = await loadJob(req.params.id);
      try {
        await assertCanViewJob(job, req.user);
      } catch (viewErr) {
        // Invited artisans (quote/catalogue round) may see the photos of
        // the job they are pricing, matching their invite visibility.
        const [quoteInvite, catalogueInvite] = await Promise.all([
          fb.db.collection('quoteInvites').doc(`${req.params.id}_${req.user.uid}`).get(),
          fb.db.collection('catalogueInvites').doc(`${req.params.id}_${req.user.uid}`).get(),
        ]);
        const invited = [quoteInvite, catalogueInvite].some(
          (s) => s.exists && ['invited', 'quoted'].includes(s.data().status),
        );
        if (!invited) throw viewErr;
      }
      return await serve();
    } catch (e) { return next(e); }
  });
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
  if (job.quoteStatus === 'open') {
    throw new ApiError(409, 'This job has an open quote round. Accept a quote, or close/convert the round before matching.', 'QUOTE_ROUND_OPEN');
  }
  if (job.catalogueStatus === 'open') {
    throw new ApiError(409, 'This is a fixed-price catalogue booking awaiting an artisan accept. Wait for an accept, or cancel/convert it before matching.', 'CATALOGUE_OPEN');
  }
  const matches = await storeMatches(id, job, await MatchingService.getMatchingArtisans(id));
  await analytics('artisan_matched', req.user.uid, { jobId: id, matchCount: matches.length });
  return res.json({ success: true, count: matches.length, data: { matches } });
}));

router.get('/:id/matches', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { job } = await loadJob(id);
  await assertCanViewJob(job, req.user);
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
  if (job.quoteStatus === 'open') {
    throw new ApiError(409, 'This job has an open quote round. Accept a quote, or close/convert the round before selecting an artisan.', 'QUOTE_ROUND_OPEN');
  }
  if (job.catalogueStatus === 'open') {
    throw new ApiError(409, 'This is a fixed-price catalogue booking awaiting an artisan accept. Wait for an accept, or cancel/convert it before matching.', 'CATALOGUE_OPEN');
  }
  // Artisan + price freeze the moment checkout is initialized: a pending
  // payment already carries frozen terms, so reassignment/repricing must
  // wait for that checkout to fail, expire via re-initialization, or fund.
  if (!['open', 'matched'].includes(job.status) || (job.escrowStatus || 'unfunded') !== 'unfunded') {
    throw new ApiError(409, 'Artisan cannot be changed after payment has started or once work has started.', 'JOB_LOCKED');
  }
  let agreedPrice = null;
  const rawPrice = req.body.agreed_price ?? req.body.agreedPrice;
  if (rawPrice !== undefined && rawPrice !== null) agreedPrice = requirePositiveAmount(rawPrice, 'agreed_price');

  const profileSnap = await fb.db.collection('artisanProfiles').doc(artisanId).get();
  if (!profileSnap.exists) throw new ApiError(404, 'Artisan not found', 'ARTISAN_NOT_FOUND');
  const profile = profileSnap.data();
  if (await Safety.isBlockedPair(req.user.uid, artisanId)) {
    throw new ApiError(403, 'You cannot select this artisan because one of you has blocked the other. Unblock them in the Safety Centre first.', 'BLOCKED');
  }
  if (profile.suspended === true) throw new ApiError(409, 'This artisan is currently unavailable.', 'ARTISAN_UNAVAILABLE');
  if (!isSelectableArtisan(profile)) throw new ApiError(409, 'This artisan is not verified yet.', 'ARTISAN_NOT_VERIFIED');
  const demoArtisan = isDemoArtisan(profile);
  const scheduledFor = Scheduling.toDate(job.scheduledFor || job.scheduled_for);
  if (scheduledFor) {
    await Scheduling.assertArtisanSlot(artisanId, scheduledFor, Number(job.durationMinutes) || 120, { excludeJobId: id });
  }

  const price = agreedPrice ?? Number(job.locked_job_value ?? job.budget ?? job.job_value);
  if (!Number.isFinite(price) || price <= 0) throw new ApiError(400, 'A valid agreed price is required.', 'INVALID_AMOUNT');
  // Org jobs: an agreed price over the booker's limit needs approval first;
  // the artisan is not selected (and cannot be paid) until it is approved
  // and the selection is completed with the approval id.
  let orgContext = null;
  if (job.orgId) {
    orgContext = await Organizations.resolveBookingContext(req.user.uid, {
      org_id: job.orgId, property_id: job.propertyId,
      approval_request_id: req.body.approval_request_id ?? req.body.approvalRequestId,
      job_id: id, artisan_id: artisanId, agreed_price: price,
    }, {
      mode: 'select_artisan', amountKobo: Math.round(price * 100),
      committedAdjustmentKobo: Math.round(Number(job.budget ?? job.job_value ?? 0) * 100),
    });
    if (orgContext?.approvalRequired) {
      return res.status(202).json({
        success: true,
        message: 'This agreed price is over your organisation spend limit, so it needs owner/admin approval first. The artisan has not been selected yet.',
        data: { approval_required: true, approval: orgContext.approval },
      });
    }
  }

  const matchId = matchIdFor(id, artisanId);
  // Atomic claim: re-read the job inside the transaction so a concurrent
  // checkout initialization, payment confirmation or cancel that commits
  // first makes this selection 409 instead of overwriting frozen terms.
  await fb.db.runTransaction(async (tx) => {
    const freshSnap = await tx.get(ref);
    if (!freshSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
    const fresh = freshSnap.data();
    if (fresh.clientId !== req.user.uid) throw new ApiError(403, 'Only the client can select an artisan', 'PERMISSION_DENIED');
    if (fresh.quoteStatus === 'open' || fresh.catalogueStatus === 'open'
      || !['open', 'matched'].includes(fresh.status)
      || (fresh.escrowStatus || 'unfunded') !== 'unfunded') {
      throw new ApiError(409, 'Artisan cannot be changed after payment has started or once work has started.', 'JOB_LOCKED');
    }
    tx.update(ref, {
      artisanId, artisan_id: artisanId, status: 'matched',
      demoArtisan, demo_artisan: demoArtisan,
      budget: price, job_value: price, locked_job_value: price,
      ...(fresh.orgId ? { budgetKobo: Math.round(price * 100) } : {}),
      updatedAt: now(),
    });
    tx.set(fb.db.collection('matches').doc(matchId), {
      matchId, jobId: id, clientId: req.user.uid, artisanId, status: 'accepted', demoArtisan, is_demo: demoArtisan,
      score: null, createdAt: now(), updatedAt: now(),
    }, { merge: true });
  });
  await Organizations.markApprovalConsumed(orgContext, id);
  await notify(artisanId, {
    type: 'job_assigned',
    message: `You have been selected for a ${job.trade} job.`,
    jobId: id, amount: price, trade: job.trade,
  }).catch(() => {});
  const data = { match_id: matchId, status: 'accepted', job_id: id, artisan_id: artisanId, agreed_price: price, is_demo: demoArtisan, demo_artisan: demoArtisan };
  return res.json({ success: true, message: 'Artisan selected for job', match_id: matchId, data });
}));

router.post('/:id/accept', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { ref, job } = await loadJob(id);
  if (job.artisanId !== req.user.uid) throw new ApiError(403, 'You are not the assigned artisan for this job', 'PERMISSION_DENIED');
  if (job.status === 'in_progress') return res.json({ success: true, message: 'Job already accepted', data: { status: 'in_progress' } });
  if (job.status !== 'matched') throw new ApiError(409, `Job is ${job.status}; it cannot be accepted.`, 'JOB_NOT_ACCEPTABLE');
  const scheduledFor = Scheduling.toDate(job.scheduledFor || job.scheduled_for);
  if (scheduledFor) {
    await Scheduling.assertArtisanSlot(req.user.uid, scheduledFor, Number(job.durationMinutes) || 120, { excludeJobId: id });
  }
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
  await ref.update({
    progressStatus, progress_status: progressStatus,
    lastProgressNote: String(req.body.note || '').slice(0, 1000),
    ...(progressStatus === 'work_done' ? { workDoneAt: now() } : {}),
    updatedAt: now(),
  });
  if (progressStatus === 'work_done') {
    await Safety.recordCheckoutEvent(id, 'work_done', req.user.uid);
    await notify(job.clientId, {
      type: 'job_completed_awaiting_confirmation',
      message: 'The artisan has marked your job done. Please confirm completion to release payment.',
      jobId: id, trade: job.trade,
    }).catch(() => {});
  }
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
  if (target === 'arrived') await Safety.recordSafetyEvent(id, 'artisan_arrived', req.user.uid);
  await notify(job.clientId, {
    type: target === 'arrived' ? 'artisan_arrived' : 'artisan_en_route',
    message: target === 'arrived' ? 'The artisan has arrived.' : 'The artisan is on the way.',
    jobId: id, trade: job.trade,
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
    id, { uid: req.user.uid, isAdmin: hasAdminRole(req.user, 'finance') }, { completeTransition: true },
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
  await Safety.recordCheckoutEvent(id, 'client_confirmed_completion', req.user.uid);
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

/**
 * Repeat booking: new job prefilled from a completed, settled job, directly
 * matched to the same artisan when still verified + available. The new job
 * goes through the normal payment/escrow flow, no payment is copied.
 * If the artisan is unavailable/unverified: honest 409 (with reason) unless
 * the client passes open_job: true to post it as an open job instead.
 */
router.post('/:id/rebook', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const body = req.body || {};
  const { job: original } = await loadJob(id);
  if (original.clientId !== req.user.uid) {
    throw new ApiError(403, 'Only the client who booked the original job can rebook it.', 'PERMISSION_DENIED');
  }
  const escrow = original.escrowStatus || original.escrow_status || 'unfunded';
  if (original.status !== 'completed' || !['RELEASED', 'SPLIT_SETTLED'].includes(escrow)) {
    throw new ApiError(409, 'Only a completed job with settled payment can be rebooked.', 'JOB_NOT_REBOOKABLE');
  }
  if (!original.artisanId) throw new ApiError(409, 'The original job has no artisan to rebook.', 'JOB_NOT_REBOOKABLE');

  // Client overrides, validated the same way as a fresh job post.
  const budget = requirePositiveAmount(
    body.budget ?? body.job_value ?? original.locked_job_value ?? original.budget ?? original.job_value,
    'budget',
  );
  if (budget > 100_000_000) throw new ApiError(400, 'budget exceeds the maximum supported job value');
  const description = String(body.description ?? original.description ?? '').trim();
  if (!description) throw new ApiError(400, 'description is required');
  const trade = String(body.trade_needed || body.trade || original.trade || original.trade_needed || '').trim();
  if (!trade) throw new ApiError(400, 'trade_needed is required');
  const location = body.location_details ?? body.location ?? original.location_details ?? original.location ?? null;
  const urgency = String(body.urgency || body.timing || original.urgency || 'Today').slice(0, 50);
  const schedule = Scheduling.parseSchedule(body);
  const scheduledFor = schedule.scheduledFor;
  const photos = (Array.isArray(body.photos) ? body.photos : (original.photos || []))
    .filter((p) => typeof p === 'string' && p.startsWith('https://')).slice(0, 10);
  const postAsOpen = body.open_job === true || body.openJob === true;

  const profileSnap = await fb.db.collection('artisanProfiles').doc(original.artisanId).get();
  const profile = profileSnap.exists ? profileSnap.data() : null;
  const verified = Boolean(profile && (profile.isVerified || profile.verified));
  const blockedPair = await Safety.isBlockedPair(req.user.uid, original.artisanId);
  const available = Boolean(profile && (profile.is_available ?? profile.available))
    && !blockedPair && profile?.suspended !== true
    && profile?.accountPaused !== true && profile?.account_paused !== true;
  let slotCheck = { ok: true };
  if (profile && verified && available && scheduledFor) {
    slotCheck = await Scheduling.checkArtisanSlot(
      original.artisanId, scheduledFor, schedule.durationMinutes || 120,
    );
  }
  const artisanReady = Boolean(profile && verified && available && slotCheck.ok);
  if (!artisanReady && !postAsOpen) {
    const reason = !profile ? 'artisan_not_found'
      : blockedPair ? 'blocked'
        : !verified ? 'artisan_not_verified'
          : !available ? 'artisan_unavailable' : slotCheck.reason;
    throw new ApiError(
      409,
      slotCheck.ok === false
        ? `${slotCheck.message} You can post this as an open job instead.`
        : reason === 'artisan_unavailable'
          ? 'This artisan is currently unavailable. You can post this as an open job instead.'
          : 'This artisan is no longer verified. You can post this as an open job instead.',
      'ARTISAN_UNAVAILABLE',
      { reason, artisan_id: original.artisanId, can_post_open_job: true },
    );
  }

  const matched = artisanReady && !postAsOpen;
  const rebookBody = { ...((body.org_id || body.orgId || !original.orgId) ? body : {
    ...body, org_id: original.orgId, property_id: original.propertyId,
  }), rebook_job_id: id };
  const amountKobo = Math.round(budget * 100);
  const orgContext = await Organizations.resolveBookingContext(req.user.uid, rebookBody, {
    mode: 'match', amountKobo,
  });
  if (orgContext?.approvalRequired) {
    return res.status(202).json({
      success: true,
      message: 'This rebooking is over your organisation spend limit, so it needs owner/admin approval first. No job has been created yet.',
      data: { approval_required: true, approval: orgContext.approval },
    });
  }
  const newJob = {
    clientId: req.user.uid, client_id: req.user.uid,
    artisanId: matched ? original.artisanId : null,
    artisan_id: matched ? original.artisanId : null,
    trade, trade_needed: trade,
    title: String(body.title || original.title || `${trade} service request`).trim().slice(0, 100),
    description: description.slice(0, 5000),
    location: orgContext ? orgContext.location : location,
    location_details: orgContext ? orgContext.location : location,
    ...Organizations.jobStamp(orgContext, amountKobo),
    urgency: scheduledFor ? 'Scheduled' : urgency,
    scheduledFor, scheduled_for: scheduledFor,
    scheduledLocal: schedule.scheduledLocal, durationMinutes: schedule.durationMinutes,
    budget, job_value: budget,
    locked_job_value: matched ? budget : null,
    photos,
    // Same client, same photos: carry the uploaded-photo references over.
    photoUploads: JobPhotos.jobPhotoEntries(original),
    status: matched ? 'matched' : 'open',
    mode: 'match', quoteStatus: null, quoteDeadline: null, quote_deadline: null,
    quoteInviteLimit: null, quoteExtended: false, acceptedQuoteId: null,
    escrowStatus: 'unfunded', escrow_status: 'unfunded',
    tracking_state: 'awaiting_departure',
    rebookedFromJobId: id,
    createdAt: now(), updatedAt: now(),
  };
  const docRef = await fb.db.collection('jobs').add(newJob);
  await Organizations.markApprovalConsumed(orgContext, docRef.id);
  let matchId = null;
  if (matched) {
    matchId = matchIdFor(docRef.id, original.artisanId);
    await fb.db.collection('matches').doc(matchId).set({
      matchId, jobId: docRef.id, clientId: req.user.uid, artisanId: original.artisanId,
      status: 'accepted', score: null, rebookedFromJobId: id, createdAt: now(), updatedAt: now(),
    }, { merge: true });
    await notify(original.artisanId, {
      type: 'job_assigned',
      message: `A previous client rebooked you for a ${trade} job.`,
      jobId: docRef.id, amount: budget, trade,
    }).catch(() => {});
  }
  await analytics('job_rebooked', req.user.uid, { jobId: docRef.id, rebookedFromJobId: id, matched });
  Logger.info(`Job rebooked: ${id} -> ${docRef.id} (${matched ? 'direct match' : 'open job'})`);
  const view = jobView(docRef.id, newJob);
  return res.status(201).json({
    success: true,
    message: matched ? 'Rebooked with the same artisan' : 'Posted as an open job',
    data: { job: view, ...view, match_id: matchId, matched },
  });
}));


/**
 * Reschedule by agreement: either participant proposes, the other accepts
 * or declines. The scheduled time never changes silently.
 */
router.post('/:id/reschedule', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { ref, job } = await loadJob(id);
  assertParticipant(job, req.user);
  if (['completed', 'refunded', 'cancelled'].includes(job.status)) {
    throw new ApiError(409, `Job is ${job.status}; it cannot be rescheduled.`, 'JOB_CLOSED');
  }
  if (job.openDisputeId) throw new ApiError(409, 'This job is frozen by an open dispute.', 'DISPUTE_FROZEN');
  const schedule = Scheduling.parseSchedule(req.body || {});
  if (!schedule.scheduledFor) throw new ApiError(400, 'scheduled_for (or scheduled_date + scheduled_time) is required');
  if (job.artisanId) {
    await Scheduling.assertArtisanSlot(job.artisanId, schedule.scheduledFor, schedule.durationMinutes || 120, { excludeJobId: id });
  }
  const proposal = {
    proposedBy: req.user.uid,
    proposedFor: schedule.scheduledFor,
    durationMinutes: schedule.durationMinutes,
    scheduledLocal: schedule.scheduledLocal,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  await ref.update({ rescheduleProposal: proposal, updatedAt: now() });
  const other = req.user.uid === job.clientId ? job.artisanId : job.clientId;
  if (other) {
    await notify(other, {
      type: 'reschedule_proposed',
      message: `A new time was proposed for your ${job.trade} job: ${Scheduling.formatLagos(schedule.scheduledFor)}. Accept or decline in the app.`,
      jobId: id, trade: job.trade, dedupeState: schedule.scheduledFor.toISOString(),
    }).catch(() => {});
  }
  const view = jobView(id, { ...job, rescheduleProposal: proposal });
  return res.json({ success: true, message: 'Reschedule proposed; waiting for the other party.', data: { job: view, ...view } });
}));

router.post('/:id/reschedule/respond', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { ref, job } = await loadJob(id);
  assertParticipant(job, req.user);
  const proposal = job.rescheduleProposal;
  if (!proposal || proposal.status !== 'pending') {
    throw new ApiError(409, 'There is no pending reschedule proposal for this job.', 'NO_RESCHEDULE_PROPOSAL');
  }
  if (proposal.proposedBy === req.user.uid) {
    throw new ApiError(403, 'You proposed this time; the other party must respond.', 'PERMISSION_DENIED');
  }
  const accept = req.body?.accept === true;
  if (!accept) {
    await ref.update({ rescheduleProposal: { ...proposal, status: 'declined' }, updatedAt: now() });
    await notify(proposal.proposedBy, {
      type: 'reschedule_declined',
      message: `Your proposed new time for the ${job.trade} job was declined. The original time stands.`,
      jobId: id, trade: job.trade, dedupeState: String(proposal.proposedFor),
    }).catch(() => {});
    const view = jobView(id, { ...job, rescheduleProposal: { ...proposal, status: 'declined' } });
    return res.json({ success: true, message: 'Reschedule declined; original time stands.', data: { job: view, ...view } });
  }
  const scheduledFor = Scheduling.toDate(proposal.proposedFor);
  if (!scheduledFor || scheduledFor.getTime() < Date.now() - 60_000) {
    throw new ApiError(409, 'The proposed time has already passed. Propose a new time.', 'RESCHEDULE_EXPIRED');
  }
  if (job.artisanId) {
    await Scheduling.assertArtisanSlot(job.artisanId, scheduledFor, Number(proposal.durationMinutes) || 120, { excludeJobId: id });
  }
  const update = {
    scheduledFor, scheduled_for: scheduledFor,
    scheduledLocal: proposal.scheduledLocal || {
      date: Scheduling.lagosDateStr(scheduledFor), time: Scheduling.lagosTimeStr(scheduledFor), timezone: 'Africa/Lagos',
    },
    durationMinutes: Number(proposal.durationMinutes) || 120,
    urgency: 'Scheduled',
    rescheduleProposal: { ...proposal, status: 'accepted' },
    updatedAt: now(),
  };
  // A held job's no-response clock follows the new slot.
  if (['HELD'].includes(job.escrowStatus) && job.noResponseDeadline) {
    update.noResponseDeadline = Scheduling.noResponseDeadlineFor({ scheduledFor });
    update.noResponseWarningSentAt = fb.FieldValue.delete();
  }
  await ref.update(update);
  // Arrival code is derived from the scheduled slot, so it rotates with
  // the reschedule; clear any failed attempts against the old code.
  await fb.db.collection('safetyJobs').doc(id).set(
    { jobId: id, codeAttempts: 0, codeLockedUntil: null, updatedAt: now() }, { merge: true },
  ).catch(() => {});
  await Safety.recordSafetyEvent(id, 'job_rescheduled', req.user.uid);
  await notify(proposal.proposedBy, {
    type: 'reschedule_accepted',
    message: `Your ${job.trade} job was rescheduled to ${Scheduling.formatLagos(scheduledFor)}.`,
    jobId: id, trade: job.trade, dedupeState: scheduledFor.toISOString(),
  }).catch(() => {});
  const view = jobView(id, { ...job, ...update });
  return res.json({ success: true, message: 'Job rescheduled.', data: { job: view, ...view } });
}));

/**
 * Cancel before payment is free. Once escrow is HELD, cancellation follows
 * the existing refund/dispute rules, no cancellation fee is invented here
 * (owner policy decision pending).
 */
router.post('/:id/cancel', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { ref, job } = await loadJob(id);
  assertParticipant(job, req.user);
  if (job.status === 'cancelled') return res.json({ success: true, message: 'Job already cancelled', data: { status: 'cancelled' } });
  if (['completed', 'refunded'].includes(job.status)) {
    throw new ApiError(409, `Job is ${job.status}; it cannot be cancelled.`, 'JOB_CLOSED');
  }
  if (job.openDisputeId) throw new ApiError(409, 'This job is frozen by an open dispute.', 'DISPUTE_FROZEN');
  const escrow = job.escrowStatus || 'unfunded';
  if (!['unfunded', 'pending'].includes(escrow)) {
    throw new ApiError(
      409,
      'Payment is already held in escrow for this job. Cancellation now follows the refund/dispute process, contact support or open a dispute.',
      'CANCEL_REQUIRES_REFUND_FLOW',
      { escrow_status: escrow },
    );
  }
  // Atomic cancel: re-read inside the transaction so cancel and payment
  // confirmation are mutually exclusive on the job document. Whichever
  // commits first wins: a funded job 409s here (refund/dispute flow), a
  // cancelled job makes confirmation fail into the stranded-payment
  // auto-refund path. Never a paid cancelled job with held escrow.
  let cancelledJob = job;
  await fb.db.runTransaction(async (tx) => {
    const freshSnap = await tx.get(ref);
    if (!freshSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
    const fresh = freshSnap.data();
    cancelledJob = fresh;
    assertParticipant(fresh, req.user);
    if (fresh.status === 'cancelled') return; // idempotent
    if (['completed', 'refunded'].includes(fresh.status)) {
      throw new ApiError(409, `Job is ${fresh.status}; it cannot be cancelled.`, 'JOB_CLOSED');
    }
    if (fresh.openDisputeId) throw new ApiError(409, 'This job is frozen by an open dispute.', 'DISPUTE_FROZEN');
    const freshEscrow = fresh.escrowStatus || 'unfunded';
    if (!['unfunded', 'pending'].includes(freshEscrow)) {
      throw new ApiError(
        409,
        'Payment is already held in escrow for this job. Cancellation now follows the refund/dispute process, contact support or open a dispute.',
        'CANCEL_REQUIRES_REFUND_FLOW',
        { escrow_status: freshEscrow },
      );
    }
    tx.update(ref, {
      status: 'cancelled', cancelReason: String(req.body?.reason || 'cancelled_by_participant').slice(0, 200),
      cancelledBy: req.user.uid, noResponseDeadline: fb.FieldValue.delete(), updatedAt: now(),
    });
  });
  // A pending checkout for the cancelled job can never fund now: supersede
  // it and release its wallet/promo holds. If the client had in fact paid
  // Paystack, the webhook/verify path sees a superseded checkout on a
  // cancelled job and auto-refunds via stranded reconciliation.
  if ((cancelledJob.escrowStatus || 'unfunded') === 'pending') {
    const pending = await fb.db.collection('payments').where('jobId', '==', id).get().catch(() => ({ docs: [] }));
    for (const doc of pending.docs) {
      if (doc.data().status !== 'pending') continue;
      await doc.ref.update({ status: 'superseded', escrowStatus: 'superseded', updatedAt: now() }).catch(() => {});
      await WalletService.releaseReservation(doc.id, 'job_cancelled').catch(() => {});
      await PromoService.releaseHold(doc.id, 'job_cancelled').catch(() => {});
    }
  }
  // Cancelling a quote-round job closes the round: active quotes declined,
  // invitations closed, invited artisans notified in-app.
  if (['open', 'expired'].includes(job.quoteStatus)) {
    await Quotes.closeRound(id, job, {
      action: 'cancel', actorUid: req.user.uid, jobAlreadyCancelled: true,
    }).catch((err) => Logger.error(`Quote round close on cancel failed for job ${id}: ${err.message}`));
  }
  // Cancelling an unaccepted catalogue booking closes its invitations.
  if (['open', 'expired'].includes(job.catalogueStatus)) {
    await Catalogue.closeForCancel(id, job, req.user.uid)
      .catch((err) => Logger.error(`Catalogue close on cancel failed for job ${id}: ${err.message}`));
  }
  const other = req.user.uid === job.clientId ? job.artisanId : job.clientId;
  if (other) {
    await notify(other, {
      type: 'job_cancelled',
      message: `The ${job.trade} job was cancelled before payment. No funds were held.`,
      jobId: id, trade: job.trade,
    }).catch(() => {});
  }
  return res.json({ success: true, message: 'Job cancelled. No funds were held.', data: { status: 'cancelled' } });
}));

/* ---------------- Customer core: edit, variations, PIN, incomplete ----------------
 * Ownership and money state are enforced in services/customerCore.js.
 * Note: these are registered after /:id/cancel; Express matches the
 * distinct sub-paths, and PATCH /:id has no other handler. */

/** Owner edits the request before payment starts (see customerCore). */
router.patch('/:id', requireAuth, asyncHandler(async (req, res) => {
  const data = await CustomerCore.editJob(req.params.id, req.user.uid, req.body || {});
  return res.json({ success: true, message: data.changed.length ? 'Request updated' : 'Nothing changed', data });
}));

router.get('/:id/variations', requireAuth, asyncHandler(async (req, res) => {
  const variations = await CustomerCore.listVariations(req.params.id, req.user.uid);
  return res.json({ success: true, count: variations.length, data: { variations } });
}));

/** Assigned artisan proposes additional work; nothing is charged. */
router.post('/:id/variations', requireAuth, asyncHandler(async (req, res) => {
  const variation = await CustomerCore.proposeVariation(req.params.id, req.user.uid, req.body || {});
  return res.status(201).json({ success: true, message: 'Additional work proposed. The client must approve it before it is added.', data: { variation } });
}));

/** Client approves/declines. Approval after escrow is held fails closed
 * (409) until a separate top-up payment exists. */
router.post('/:id/variations/:variationId/respond', requireAuth, asyncHandler(async (req, res) => {
  const variation = await CustomerCore.respondVariation(
    req.params.id, req.params.variationId, req.user.uid, req.body || {},
  );
  return res.json({
    success: true,
    message: variation.status === 'approved'
      ? 'Additional work approved and added to the amount to be held in escrow at checkout.'
      : 'Additional work declined. The agreed price is unchanged.',
    data: { variation },
  });
}));

/** Batch 11: separate top-up checkout for additional work after escrow
 * is held. Approval happens only on backend Paystack confirmation;
 * the held main payment and accepted quote are never changed. */
router.post('/:id/variations/:variationId/topup', requireAuth, asyncHandler(async (req, res) => {
  const Batch11 = require('../services/batch11');
  const topup = await Batch11.initializeVariationTopup(
    req.params.id, req.params.variationId, req.user.uid, req.body || {},
  );
  return res.status(201).json({
    success: true,
    message: 'Top-up checkout ready. The additional work is approved only after the server confirms this separate payment.',
    data: { topup },
  });
}));

router.get('/:id/topups', requireAuth, asyncHandler(async (req, res) => {
  const Batch11 = require('../services/batch11');
  const topups = await Batch11.listVariationTopups(req.params.id, req.user.uid);
  return res.json({ success: true, count: topups.length, data: { topups } });
}));

/** Client creates the completion PIN; plaintext returns only here. */
router.post('/:id/completion-pin', requireAuth, asyncHandler(async (req, res) => {
  const data = await CustomerCore.generateCompletionPin(req.params.id, req.user.uid);
  return res.json({
    success: true,
    message: 'Give this PIN to the artisan only when you are satisfied the work is complete. Entering it releases the held payment.',
    data,
  });
}));

/** Artisan confirms with the client PIN; escrow release still runs the
 * full EscrowService checks (held state, dispute freeze, one payout). */
router.post('/:id/completion-pin/confirm', requireAuth, asyncHandler(async (req, res) => {
  await CustomerCore.confirmCompletionPin(req.params.id, req.user.uid, req.body || {});
  const result = await EscrowService.releaseEscrowPayout(
    req.params.id, { uid: req.user.uid, isAdmin: false },
    { completeTransition: true, viaCompletionPin: true },
  );
  await Safety.recordCheckoutEvent(req.params.id, 'completion_pin_confirmed', req.user.uid).catch(() => {});
  return res.json({ success: true, message: 'Completion confirmed with PIN and escrow payout released', data: result });
}));

/** Client reports the work incomplete; payment stays held, no release. */
router.post('/:id/report-incomplete', requireAuth, asyncHandler(async (req, res) => {
  const data = await CustomerCore.reportIncomplete(req.params.id, req.user.uid, req.body || {});
  return res.json({
    success: true,
    message: 'Reported incomplete. Payment stays held in escrow while you and the artisan agree the next step, or open a dispute.',
    data,
  });
}));

/* ---------------- Progress evidence (private, participants only) ---------------- */

router.post('/:id/progress-evidence', requireAuth, uploadImage('progress-evidence'), asyncHandler(async (req, res) => {
  try {
    const data = await Batch8.addProgressEvidence(
      req.params.id, req.user.uid, req.uploadPath, req.body || {},
      { isAdmin: isAdminUser(req.user) },
    );
    return res.status(201).json({ success: true, message: 'Progress photo added. Only you and the other party on this job can see it.', data });
  } catch (err) {
    removeUpload(req.uploadPath);
    throw err;
  }
}));

router.get('/:id/progress-evidence', requireAuth, asyncHandler(async (req, res) => {
  const evidence = await Batch8.listProgressEvidence(
    req.params.id, req.user.uid, { isAdmin: isAdminUser(req.user) },
  );
  return res.json({ success: true, count: evidence.length, data: { evidence } });
}));

/* Batch 10: uploader-only progress evidence delete, blocked in dispute. */
router.delete('/:id/progress-evidence/:evidenceId', requireAuth, asyncHandler(async (req, res) => {
  const Batch10 = require('../services/batch10');
  const data = await Batch10.deleteProgressEvidence(
    req.params.id, req.params.evidenceId, req.user.uid, { isAdmin: isAdminUser(req.user) },
  );
  return res.json({ success: true, message: 'Progress photo deleted.', data });
}));

router.get('/:id/progress-evidence/:index', asyncHandler(async (req, res, next) => {
  const serve = async (uid, isAdmin, signed) => {
    const path = await Batch8.progressEvidencePath(req.params.id, req.params.index, uid, { isAdmin, signed });
    return serveUpload(res, path, ['progress-evidence']);
  };
  if (verifyFileLink(req)) return serve(null, false, true);
  return requireAuth(req, res, (err) => {
    if (err) return next(err);
    return serve(req.user.uid, isAdminUser(req.user), false).catch(next);
  });
}));

module.exports = router;
