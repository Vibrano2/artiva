const express = require('express');
const router = express.Router();
const fb = require('../config/firebase');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { uploadImage, uploadDocument, removeUpload, serveUpload } = require('../middleware/upload');
const { PaystackService } = require('../services/paystack');
const { MatchingService, normalizeTrade } = require('../services/matching');
const { EarningsService } = require('../services/earnings');
const FavoritesService = require('../services/favorites');
const ReferralsService = require('../services/referrals');
const Scheduling = require('../services/scheduling');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { publicArtisan, isListableArtisan, isAdminUser, isAnyAdmin, hasAdminRole, toIso } = require('../utils/helpers');
const { profileLimiter, resolveLimiter, otpLimiter, searchLimiter } = require('../middleware/security');
const AccountExtras = require('../services/accountExtras');
const Batch8 = require('../services/batch8');
const Batch10 = require('../services/batch10');
const PublicProfiles = require('../services/publicProfiles');
const { firstTouchAttribution } = require('../utils/attribution');

const now = () => fb.FieldValue.serverTimestamp();

function parseBankDetails(raw) {
  if (!raw) return null;
  const accountNumber = String(raw.account_number || raw.accountNumber || '').trim();
  const bankCode = String(raw.bank_code || raw.bankCode || '').trim();
  const accountName = String(raw.account_name || raw.accountName || '').trim();
  if (!accountNumber && !bankCode && !accountName) return null;
  if (!/^\d{10}$/.test(accountNumber)) throw new ApiError(400, 'bank_details.account_number must be 10 digits');
  if (!bankCode) throw new ApiError(400, 'Select your bank');
  return { accountNumber, bankCode, accountName };
}

/** Resolve + create recipient when Paystack is configured; otherwise store honestly unverified. */
async function prepareBank(bank) {
  if (!bank) return null;
  if (!PaystackService.hasKey()) return { ...bank, bankVerified: false, recipientCode: null };
  const resolved = await PaystackService.resolveAccount({ accountNumber: bank.accountNumber, bankCode: bank.bankCode });
  const recipient = await PaystackService.createTransferRecipient({
    name: resolved.account_name, accountNumber: bank.accountNumber, bankCode: bank.bankCode,
  });
  let bankName = null;
  try {
    const banks = await PaystackService.listBanks();
    bankName = banks.find((b) => String(b.code) === String(bank.bankCode))?.name || null;
  } catch { bankName = null; }
  return { ...bank, bankName, accountName: resolved.account_name, bankVerified: true, recipientCode: recipient.recipient_code };
}

/**
 * Artisan registration (frontend payload: first_name/last_name, trade,
 * experience_years, services, bank_details, nin, ndpr_consent).
 * Re-registration preserves verification, reputation and flags.
 */
router.post('/', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const uid = req.user.uid;
  const body = req.body || {};
  if (body.ndprConsent !== true && body.ndpr_consent !== true) {
    throw new ApiError(400, 'NDPR consent is required: send ndpr_consent: true after the user accepts.', 'NDPR_CONSENT_REQUIRED');
  }
  const firstName = String(body.first_name || body.firstName || (body.name ? String(body.name).split(' ')[0] : '')).trim();
  const lastName = String(body.last_name || body.lastName || (body.name ? String(body.name).split(' ').slice(1).join(' ') : '')).trim();
  if (!firstName) throw new ApiError(400, 'first_name is required');
  const trade = String(body.trade || '').trim();
  if (!trade) throw new ApiError(400, 'trade is required');
  const nin = String(body.nin || '').replace(/\D/g, '');
  if (nin.length !== 11) throw new ApiError(400, 'A valid 11-digit NIN is required for verification.');
  const experienceYears = Number(body.experience_years ?? body.experienceYears ?? 0);
  if (!Number.isFinite(experienceYears) || experienceYears < 0 || experienceYears > 60) {
    throw new ApiError(400, 'experience_years must be between 0 and 60');
  }
  const hourlyRate = Number(body.hourly_rate ?? body.hourlyRate ?? 0);
  if (!Number.isFinite(hourlyRate) || hourlyRate < 0) throw new ApiError(400, 'hourly_rate must be a non-negative number');
  const services = Array.isArray(body.services) ? body.services : (Array.isArray(body.skills) ? body.skills : []);
  const rawLocation = body.location_details || body.location || null;
  const location = rawLocation && typeof rawLocation === 'object'
    ? { city: String(rawLocation.city || '').trim().slice(0, 80), area: String(rawLocation.area || '').trim().slice(0, 80) || null }
    : rawLocation;
  const parsedBank = parseBankDetails(body.bank_details || body.bankDetails);
  let existingBank = null;
  if (parsedBank) {
    const privSnap = await fb.db.collection('privateArtisans').doc(uid).get();
    existingBank = privSnap.exists ? privSnap.data().bankDetails : null;
    const { assertBankStepUp } = require('../services/bankStepUp');
    await assertBankStepUp({
      user: req.user,
      existing: existingBank,
      accountNumber: parsedBank.accountNumber, bankCode: parsedBank.bankCode,
      otpCode: body.otp_code || body.otpCode
        || body.bank_details?.otp_code || body.bankDetails?.otpCode,
    });
  }
  const bank = await prepareBank(parsedBank);

  const locationCity = location && typeof location === 'object'
    ? location.city
    : (typeof location === 'string' ? location.trim() : '');
  const profileRef = fb.db.collection('artisanProfiles').doc(uid);
  const existingSnap = await profileRef.get();
  const existing = existingSnap.exists ? existingSnap.data() : null;
  // New artisan registration normally requires a verified phone (custom OTP
  // sets phone_number; payload phone is never trusted as verified). Manual
  // pilot exception (docs/PILOT_ONBOARDING.md): a signed-in
  // email/Google user may register into PENDING verification only, with a
  // contact phone for the owner's manual call/WhatsApp check. Pending pilot
  // artisans are unverified and blocked from selection/matching until an
  // admin approves with explicit manual attestation.
  const pilotRequested = body.registration_method === 'manual_pilot' || body.registrationMethod === 'manual_pilot';
  const pilotPhone = String(body.phone || '').replace(/[^\d+]/g, '');
  if (!existing && !locationCity) {
    throw new ApiError(400, 'Select your service city and area. Location is never assigned automatically.', 'LOCATION_REQUIRED');
  }
  if (existing && (existing.isVerified || existing.verified || existing.verificationStatus === 'verified')) {
    const priv = await fb.db.collection('privateArtisans').doc(uid).get().catch(() => null);
    const existingNin = priv?.exists ? String(priv.data().nin || '') : '';
    const nameChanged = [firstName,lastName].join(' ').trim().toLowerCase()
      !== String(existing.name || `${existing.first_name||''} ${existing.last_name||''}`).trim().toLowerCase();
    if (trade !== existing.trade || (existingNin && nin !== existingNin) || nameChanged) {
      throw new ApiError(409, 'Verified identity details cannot be changed by re-registering. Use the trade-change or reverification flow.', 'REVERIFICATION_REQUIRED');
    }
  }
  const isPilot = !existing && !req.user.phone_number && pilotRequested;
  if (!existing && !req.user.phone_number && !isPilot) {
    throw new ApiError(403, 'Verify your phone number before registering as an artisan.', 'PHONE_VERIFICATION_REQUIRED');
  }
  if (isPilot && !req.user.email) {
    throw new ApiError(403, 'Sign in with email or Google before pilot artisan registration.', 'PILOT_EMAIL_REQUIRED');
  }
  if (isPilot && req.user.email_verified !== true
    && req.user.firebase?.sign_in_provider !== 'google.com') {
    throw new ApiError(403, 'Verify your email before pilot artisan registration. Check your inbox for the verification link, then sign in again.', 'PILOT_EMAIL_NOT_VERIFIED');
  }
  if (isPilot && pilotPhone.replace(/\D/g, '').length < 10) {
    throw new ApiError(400, 'A contact phone number is required for manual pilot verification.', 'PILOT_PHONE_REQUIRED');
  }

  const profile = {
    uid,
    first_name: firstName, last_name: lastName, name: [firstName, lastName].filter(Boolean).join(' '),
    trade, services: services.map(String).slice(0, 50), skills: services.map(String).slice(0, 50),
    tagline: String(body.tagline || '').trim().slice(0, 300),
    experience_years: experienceYears, experienceYears,
    hourly_rate: hourlyRate,
    location, location_details: location,
    is_available: existing?.is_available ?? existing?.available ?? true,
    available: existing?.available ?? existing?.is_available ?? true,
    // Trust fields are preserved on re-registration, never reset by the client:
    isVerified: existing?.isVerified ?? false,
    verified: existing?.verified ?? false,
    verificationStatus: existing?.verificationStatus || 'pending',
    registrationMethod: existing?.registrationMethod || (isPilot ? 'manual_pilot' : (req.user.phone_number ? 'phone_otp' : 'standard')),
    phoneVerification: existing?.phoneVerification || (isPilot ? 'manual_pending' : (req.user.phone_number ? 'otp_verified' : 'pending')),
    reputation_score: existing?.reputation_score ?? 0,
    completed_jobs: existing?.completed_jobs ?? 0,
    no_response_flags: existing?.no_response_flags ?? 0,
    priority_score: existing?.priority_score ?? MatchingService.calculatePriorityScore({}),
    work_photos: existing?.work_photos || existing?.workPhotos || [],
    workPhotos: existing?.workPhotos || existing?.work_photos || [],
    createdAt: existing?.createdAt || now(),
    updatedAt: now(),
  };

  const privateData = {
    uid, nin,
    phone: req.user.phone_number || String(body.phone || ''),
    ndprConsent: true, ndprConsentAt: now(),
    updatedAt: now(),
  };
  if (bank) privateData.bankDetails = bank;
  if (!existingSnap.exists) privateData.submittedAt = now();

  // First-touch UTM attribution on the user record (stored once).
  const userSnap = await fb.db.collection('users').doc(uid).get();
  const attribution = firstTouchAttribution(
    userSnap.exists ? userSnap.data().attribution : null, body,
  );
  await Promise.all([
    profileRef.set(profile, { merge: true }),
    fb.db.collection('privateArtisans').doc(uid).set(privateData, { merge: true }),
    fb.db.collection('users').doc(uid).set({
      first_name: firstName, last_name: lastName,
      role: isAnyAdmin(req.user) ? 'admin' : 'artisan',
      // users.phone is an identity field: only the OTP-verified token
      // phone may stamp it. A body/pilot contact phone stays in
      // privateArtisans only and never overwrites a verified phone.
      phone: req.user.phone_number
        || (userSnap.exists ? userSnap.data().phone : null) || null,
      ...(attribution ? { attribution } : {}),
      updatedAt: now(),
    }, { merge: true }),
  ]);

  if (bank) {
    await require('../services/adminAudit').auditBankChange({
      uid, before: existingBank, after: bank, source: 'artisan_registration',
    });
  }
  // Referral attribution (once only; no-op if already attributed).
  await ReferralsService.attributeReferral(uid, body.referral_code || body.referralCode || null);
  Logger.info(`Artisan ${existing ? 're-registered' : 'registered'}: ${uid} (${trade})`);
  const view = publicArtisan(uid, profile);
  return res.status(existing ? 200 : 201).json({
    success: true, message: 'Artisan profile submitted for verification',
    data: { profile: view, ...view },
  });
}));

/**
 * Public list: verified artisans plus labelled DEMO artisans (admin sees
 * all), sensitive fields
 * stripped. ?tier=trusted|top_pro|elite|verified filters by trust tier;
 * ?sort=recommended|tier|rating|completed (default recommended: tier,
 * then priority score, rating, completed jobs).
 */
router.get('/', searchLimiter, optionalAuth, asyncHandler(async (req, res) => {
  const { trade, available, location, tier, sort } = req.query;
  const search = String(req.query.search ?? req.query.q ?? '').trim().toLowerCase();
  const verifiedOnly = req.query.verified_only === 'true' || req.query.verifiedOnly === 'true';
  const Trust = require('../services/trust');
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
  const offset = Math.min(Math.max(Number(req.query.offset) || 0, 0), 10000);
  // Bounded scan (P2 audit): never read the whole collection. Trade /
  // location / tier filtering is normalised in code, so the scan cap is
  // generous; truncated=true tells clients more may exist beyond it.
  const SCAN_CAP = 1000;
  const snap = await fb.db.collection('artisanProfiles').limit(SCAN_CAP).get();
  const admin = hasAdminRole(req.user, 'support');
  let list = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  if (!admin) list = list.filter(({ data }) => isListableArtisan(data));
  if (trade && trade !== 'All') list = list.filter(({ data }) => normalizeTrade(data.trade) === normalizeTrade(trade));
  if (available !== undefined) {
    const want = available === 'true';
    list = list.filter(({ data }) => Boolean(data.is_available ?? data.available) === want);
  }
  if (location && location !== 'All') {
    const needle = String(location).toLowerCase();
    list = list.filter(({ data }) => JSON.stringify(data.location_details || data.location || '').toLowerCase().includes(needle.split('(')[0].trim()));
  }
  if (verifiedOnly) {
    // DEMO listings are never verified, so they drop out here honestly.
    list = list.filter(({ data }) => !data.isDemo && !data.is_demo
      && Boolean(data.is_verified ?? data.isVerified ?? data.verified));
  }
  if (search) {
    list = list.filter(({ data }) => [data.name, data.first_name, data.last_name, data.trade,
      data.tagline, ...(Array.isArray(data.services) ? data.services : []),
      ...(Array.isArray(data.skills) ? data.skills : [])]
      .join(' ').toLowerCase().includes(search));
  }
  if (tier && tier !== 'All') {
    if (!Trust.TIERS.includes(tier)) {
      throw new ApiError(400, `tier must be one of: ${Trust.TIERS.join(', ')}`, 'INVALID_TIER');
    }
    list = list.filter(({ data }) => Trust.storedTrust(data).tier === tier);
  }
  const tierOf = (data) => Trust.tierRank(Trust.storedTrust(data).tier);
  const byTier = (a, b) => tierOf(b.data) - tierOf(a.data);
  const byRating = (a, b) => Number(b.data.reputation_score || 0) - Number(a.data.reputation_score || 0);
  const byCompleted = (a, b) => Number(b.data.completed_jobs || 0) - Number(a.data.completed_jobs || 0);
  const hourly = (data) => Number(data.hourly_rate ?? data.hourlyRate ?? 0);
  const createdMs = (data) => {
    const v = data.createdAt || data.created_at;
    const d = v?.toDate ? v.toDate() : new Date(v || 0);
    return Number.isNaN(d.getTime()) ? 0 : d.getTime();
  };
  if (sort === 'price_low' || sort === 'price') {
    // Artisans with no listed hourly rate go last, never as free.
    list.sort((a, b) => (hourly(a.data) > 0 ? hourly(a.data) : Infinity)
      - (hourly(b.data) > 0 ? hourly(b.data) : Infinity) || byRating(a, b));
  } else if (sort === 'price_high') {
    list.sort((a, b) => hourly(b.data) - hourly(a.data) || byRating(a, b));
  } else if (sort === 'newest') list.sort((a, b) => createdMs(b.data) - createdMs(a.data));
  else if (sort === 'tier') list.sort((a, b) => byTier(a, b) || byRating(a, b) || byCompleted(a, b));
  else if (sort === 'rating') list.sort((a, b) => byRating(a, b) || byCompleted(a, b));
  else if (sort === 'completed') list.sort((a, b) => byCompleted(a, b) || byRating(a, b));
  else if (!sort || sort === 'recommended') {
    list.sort((a, b) => byTier(a, b)
      || Number(b.data.priority_score || 0) - Number(a.data.priority_score || 0)
      || byRating(a, b) || byCompleted(a, b));
  } else {
    throw new ApiError(400, 'sort must be one of: recommended, tier, rating, completed, price_low, price_high, newest', 'INVALID_SORT');
  }
  // Heart state for a signed-in client (one favorites query; ids endpoint
  // also exists for hydration). Anonymous/artisan viewers get false.
  const favoriteSet = req.user
    ? new Set(await FavoritesService.favoriteIds(req.user.uid).catch(() => []))
    : new Set();
  const artisans = list.slice(offset, offset + limit).map(({ id, data }) => ({
    ...publicArtisan(id, data), is_favorite: favoriteSet.has(id),
  }));
  return res.json({
    success: true, count: artisans.length,
    data: {
      artisans, offset, limit,
      has_more: offset + artisans.length < list.length,
      truncated: snap.docs.length >= SCAN_CAP,
    },
  });
}));

/** Own earnings summary, derived from real payment/proforma/dispute records. */
router.get('/me/earnings', requireAuth, asyncHandler(async (req, res) => {
  const earnings = await EarningsService.artisanEarnings(req.user.uid);
  return res.json({ success: true, data: { earnings } });
}));

/* Batch 10: artisan detail, own-only real counts. */
router.get('/me/performance', requireAuth, asyncHandler(async (req, res) => {
  return res.json({ success: true, data: { performance: await Batch10.performance(req.user.uid) } });
}));
router.get('/me/onboarding', requireAuth, asyncHandler(async (req, res) => {
  return res.json({ success: true, data: { onboarding: await Batch10.onboarding(req.user.uid) } });
}));
router.get('/me/calendar-conflicts', requireAuth, asyncHandler(async (req, res) => {
  return res.json({ success: true, data: { calendar: await Batch10.calendarConflicts(req.user.uid) } });
}));

/** Own payout history: payout rows + proforma disbursement rows (type filter). */
router.get('/me/payouts', requireAuth, asyncHandler(async (req, res) => {
  const data = await EarningsService.artisanPayouts(req.user.uid, req.query);
  return res.json({ success: true, data });
}));

/**
 * Own trust tier + badges, recomputed fresh: stats, criteria checklist for
 * the current and next tier, earned/locked badges, tier history.
 * Admin-internal detail (override reason, provider note) is never included.
 */
router.get('/me/trust', requireAuth, asyncHandler(async (req, res) => {
  const Trust = require('../services/trust');
  const trust = await Trust.recompute(req.user.uid, { reason: 'own_view', notifyArtisan: false });
  const record = await Trust.loadRecord(req.user.uid);
  return res.json({
    success: true,
    data: { trust: { ...trust, ...Trust.ownAttestationView(record) } },
  });
}));

async function assertPublicArtisan(req, uid) {
  const doc = await fb.db.collection('artisanProfiles').doc(uid).get();
  if (!doc.exists) throw new ApiError(404, 'Artisan profile not found');
  const data = doc.data();
  const ownOrAdmin = req.user && (req.user.uid === uid || hasAdminRole(req.user, 'support'));
  if (!ownOrAdmin && !isListableArtisan(data)) throw new ApiError(404, 'Artisan profile not found');
  return doc;
}

router.get('/:uid/reviews', optionalAuth, asyncHandler(async (req, res) => {
  const { uid } = req.params;
  await assertPublicArtisan(req, uid);
  const snap = await fb.db.collection('ratings').where('artisanId', '==', uid).get();
  const reviews = snap.docs.map((d) => {
    const r = d.data();
    return {
      id: d.id, job_id: r.jobId, rating: Number(r.score), score: Number(r.score),
      review: r.review || '', created_at: toIso(r.createdAt),
      artisan_response: AccountExtras.reviewResponseView(r),
    };
  });
  return res.json({ success: true, count: reviews.length, data: { reviews, ratings: reviews } });
}));

/* Batch 9: review detail + report (public detail, auth report). */
router.get('/:uid/reviews/:reviewId', optionalAuth, asyncHandler(async (req, res) => {
  await assertPublicArtisan(req, req.params.uid);
  const Batch9 = require('../services/batch9');
  return res.json({ success: true, data: { review: await Batch9.getReview(req.params.uid, req.params.reviewId) } });
}));
router.post('/:uid/reviews/:reviewId/report', requireAuth, asyncHandler(async (req, res) => {
  const Batch9 = require('../services/batch9');
  const data = await Batch9.reportReview(req.user.uid, req.params.uid, req.params.reviewId, req.body || {});
  return res.status(data.duplicate ? 200 : 201).json({ success: true, message: 'Report sent to the Artiva team for review.', data });
}));

router.get('/:uid/dashboard', requireAuth, asyncHandler(async (req, res) => {
  const { uid } = req.params;
  if (req.user.uid !== uid && !isAdminUser(req.user)) throw new ApiError(403, 'Access denied');
  const [profileSnap, paymentsSnap, jobsSnap] = await Promise.all([
    fb.db.collection('artisanProfiles').doc(uid).get(),
    fb.db.collection('payments').where('artisanId', '==', uid).get(),
    fb.db.collection('jobs').where('artisanId', '==', uid).get(),
  ]);
  if (!profileSnap.exists) throw new ApiError(404, 'Artisan profile not found');
  const profile = profileSnap.data();
  let held = 0; let released = 0;
  paymentsSnap.forEach((d) => {
    const p = d.data();
    if (['HELD', 'DISBURSED_PARTIAL', 'RELEASING'].includes(p.escrowStatus)) {
      held += Math.max(0, Number(p.artisanLabor ?? (Number(p.jobValue || 0) * 0.9)) - Number(p.proformaDisbursedTotal || 0));
    }
    if (p.escrowStatus === 'RELEASED') released += Number(p.artisanNetLabor || 0);
  });
  let completed = 0;
  jobsSnap.forEach((d) => { if (d.data().status === 'completed') completed++; });
  const view = publicArtisan(uid, profile);
  return res.json({
    success: true,
    data: {
      profile: view,
      finances: { held: Math.round(held * 100) / 100, released: Math.round(released * 100) / 100 },
      matches: { completed, total: jobsSnap.size },
      held_total: Math.round(held * 100) / 100,
      released_total: Math.round(released * 100) / 100,
      completed_jobs: completed,
      reputation_score: view.reputation_score,
      is_verified: view.is_verified,
      is_available: view.is_available,
    },
  });
}));

router.get('/:uid', optionalAuth, asyncHandler(async (req, res) => {
  const { uid } = req.params;
  const doc = await assertPublicArtisan(req, uid);
  const view = publicArtisan(uid, doc.data());
  // Approved qualification titles + portfolio projects (documents and
  // stored paths never leave the server; DEMO shows neither as real).
  if (view.is_demo) { view.qualifications = []; view.portfolio_projects = []; }
  else {
    view.qualifications = await Batch8.approvedQualifications(uid).catch(() => []);
    const entries = doc.data().portfolioPhotos || doc.data().work_photos || doc.data().workPhotos || [];
    view.portfolio_projects = PublicProfiles.projectViews(doc.data(), (entry) => {
      if (/^https:\/\//.test(entry)) return entry;
      const i = entries.indexOf(entry);
      return i >= 0 ? `/api/artisans/${uid}/work-photos/${i}` : null;
    }).map((pr) => ({ ...pr, photos: pr.photos.filter((ph) => ph.url) }));
  }
  view.is_favorite = req.user
    ? (await FavoritesService.favoriteIds(req.user.uid).catch(() => [])).includes(uid)
    : false;
  // Owner/admin additionally see their own phone + masked bank summary (never NIN/ID here).
  if (req.user && (req.user.uid === uid || hasAdminRole(req.user, 'support'))) {
    const privSnap = await fb.db.collection('privateArtisans').doc(uid).get();
    const priv = privSnap.exists ? privSnap.data() : {};
    view.phone = priv.phone || null;
    if (priv.bankDetails) {
      view.bank_registered = true;
      view.bank_verified = Boolean(priv.bankDetails.bankVerified);
      view.bank_account_last4 = String(priv.bankDetails.accountNumber || '').slice(-4);
    }
    // Own/admin only: ID-uploaded flag (never the document path/URL),
    // pause state and pending trade-change request.
    Object.assign(view, await AccountExtras.verificationFields(uid, doc.data()));
    const pause = await AccountExtras.pauseState(uid);
    view.account_paused = pause.paused; view.paused = pause.paused;
    view.account_paused_at = pause.paused_at;
    if (req.user.uid === uid) {
      view.trade_change_request = (await AccountExtras.myTradeRequests(uid)).pending;
    }
  }
  return res.json({ success: true, data: { profile: view, ...view } });
}));

/** Update own profile (frontend PATCH /api/artisans/me). */
router.patch('/me', requireAuth, asyncHandler(async (req, res) => {
  const uid = req.user.uid;
  const ref = fb.db.collection('artisanProfiles').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Artisan profile not found. Register first.');
  const body = req.body || {};
  const update = { updatedAt: now() };
  if (body.is_available !== undefined || body.available !== undefined) {
    const v = Boolean(body.is_available ?? body.available);
    if (v && snap.data().suspended === true) throw new ApiError(409, 'Suspended artisans cannot set themselves available.', 'ARTISAN_SUSPENDED');
    if (v && (snap.data().accountPaused === true || snap.data().account_paused === true)) {
      throw new ApiError(409, 'Your account is paused. Resume it before turning availability on.', 'ACCOUNT_PAUSED');
    }
    update.is_available = v; update.available = v;
  }
  if (body.tagline !== undefined) update.tagline = String(body.tagline).trim().slice(0, 300);
  if (body.first_name !== undefined) update.first_name = String(body.first_name).trim().slice(0, 80);
  if (body.last_name !== undefined) update.last_name = String(body.last_name).trim().slice(0, 80);
  if (body.services !== undefined || body.skills !== undefined) {
    const services = body.services ?? body.skills;
    if (!Array.isArray(services)) throw new ApiError(400, 'services must be an array');
    update.services = services.map((s) => String(s).trim().slice(0, 80)).filter(Boolean).slice(0, 50);
    update.skills = update.services;
  }
  if (body.hourly_rate !== undefined) {
    const rate = Number(body.hourly_rate);
    if (!Number.isFinite(rate) || rate < 0) throw new ApiError(400, 'hourly_rate must be a non-negative number');
    update.hourly_rate = rate;
  }
  if (body.experience_years !== undefined) {
    const years = Number(body.experience_years);
    if (!Number.isFinite(years) || years < 0 || years > 60) throw new ApiError(400, 'experience_years must be between 0 and 60');
    update.experience_years = years; update.experienceYears = years;
  }
  if (body.location !== undefined || body.location_details !== undefined) {
    const rawLoc = body.location_details ?? body.location;
    const location = rawLoc && typeof rawLoc === 'object' ? {
      area: String(rawLoc.area || '').trim().slice(0, 120) || null,
      city: String(rawLoc.city || '').trim().slice(0, 120) || null,
      state: String(rawLoc.state || '').trim().slice(0, 120) || null,
      lga: String(rawLoc.lga || '').trim().slice(0, 120) || null,
    } : null;
    update.location = location; update.location_details = location;
  }
  if (update.first_name !== undefined || update.last_name !== undefined) {
    const current = snap.data();
    update.name = [update.first_name ?? current.first_name ?? '', update.last_name ?? current.last_name ?? ''].filter(Boolean).join(' ');
  }
  await ref.update(update);
  const view = publicArtisan(uid, { ...snap.data(), ...update });
  return res.json({ success: true, data: { profile: view, ...view } });
}));

/** Weekly availability + blocked dates (private record, own only). */
router.get('/me/availability', requireAuth, asyncHandler(async (req, res) => {
  const profileSnap = await fb.db.collection('artisanProfiles').doc(req.user.uid).get();
  if (!profileSnap.exists) throw new ApiError(404, 'Artisan profile not found. Register first.');
  const availability = await Scheduling.getAvailability(req.user.uid);
  return res.json({ success: true, data: { availability, ...availability } });
}));

router.patch('/me/availability', requireAuth, asyncHandler(async (req, res) => {
  const availability = await Scheduling.setAvailability(req.user.uid, req.body || {});
  return res.json({ success: true, message: 'Availability schedule updated', data: { availability, ...availability } });
}));

router.patch('/:uid/availability', requireAuth, asyncHandler(async (req, res) => {
  const { uid } = req.params;
  if (req.user.uid !== uid && !isAdminUser(req.user)) throw new ApiError(403, 'You can only update your own availability');
  const value = Boolean(req.body.is_available ?? req.body.available);
  const ref = fb.db.collection('artisanProfiles').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Artisan profile not found');
  if (value && snap.data().suspended === true && !isAdminUser(req.user)) {
    throw new ApiError(409, 'Suspended artisans cannot set themselves available.', 'ARTISAN_SUSPENDED');
  }
  await ref.update({ is_available: value, available: value, updatedAt: now() });
  return res.json({ success: true, message: `Availability updated to ${value}`, data: { is_available: value, available: value } });
}));

/** Register payout bank account: name resolved via Paystack, never faked. */
router.post('/bank-account/otp', requireAuth, otpLimiter, asyncHandler(async (req, res) => {
  const { requestBankChangeOtp } = require('../services/bankStepUp');
  const data = await requestBankChangeOtp(req.user);
  return res.json({ success: true, message: 'Code sent to your phone', data });
}));

router.post('/bank-account', requireAuth, resolveLimiter, asyncHandler(async (req, res) => {
  const uid = req.user.uid;
  const bank = parseBankDetails(req.body.bank_details || req.body);
  if (!bank) throw new ApiError(400, 'Account number and bank are required');
  const privSnap = await fb.db.collection('privateArtisans').doc(uid).get();
  const { assertBankStepUp } = require('../services/bankStepUp');
  await assertBankStepUp({
    user: req.user,
    existing: privSnap.exists ? privSnap.data().bankDetails : null,
    accountNumber: bank.accountNumber, bankCode: bank.bankCode,
    otpCode: req.body.otp_code || req.body.otpCode
      || req.body.bank_details?.otp_code || req.body.bankDetails?.otpCode,
  });
  if (!PaystackService.hasKey()) {
    throw new ApiError(503, 'Bank verification is not configured on this server (PAYSTACK_SECRET_KEY missing).', 'PAYSTACK_NOT_CONFIGURED');
  }
  const prepared = await prepareBank(bank);
  await fb.db.collection('privateArtisans').doc(uid).set({ uid, bankDetails: prepared, updatedAt: now() }, { merge: true });
  await require('../services/adminAudit').auditBankChange({
    uid,
    before: privSnap.exists ? privSnap.data().bankDetails : null,
    after: prepared,
    source: 'artisan_bank_account',
  });
  return res.json({
    success: true, message: 'Bank account registered successfully',
    data: { account_name: prepared.accountName, bank_name: prepared.bankName || null, account_number_last4: prepared.accountNumber.slice(-4), bank_verified: true },
  });
}));

/** Public work photo by index (marketing image; ID docs stay private). */
router.get('/:uid/work-photos/:index', optionalAuth, asyncHandler(async (req, res) => {
  const snap = await assertPublicArtisan(req, req.params.uid).catch(() => { throw new ApiError(404, 'Artisan not found', 'ARTISAN_NOT_FOUND'); });
  const photos = snap.data().portfolioPhotos || snap.data().work_photos || snap.data().workPhotos || [];
  return serveUpload(res, photos[Number(req.params.index)], ['artisan-photos']);
}));

function ownerOnly(req, uid) {
  if (req.user.uid !== uid && !isAdminUser(req.user)) throw new ApiError(403, 'You can only upload for your own profile.');
}

router.post('/:uid/photo', requireAuth, uploadImage('artisan-photos'), asyncHandler(async (req, res) => {
  const { uid } = req.params;
  try {
    ownerOnly(req, uid);
    const ref = fb.db.collection('artisanProfiles').doc(uid);
    const snap = await ref.get();
    if (!snap.exists) throw new ApiError(404, 'Artisan profile not found. Register first.');
    require('../services/jobPhotos').stripImageMetadata(
      require('path').join(require('../middleware/upload').UPLOAD_ROOT, 'artisan-photos', require('path').basename(req.uploadPath)));
    const photos = [...(snap.data().work_photos || snap.data().workPhotos || []), req.uploadPath].slice(-10);
    await Promise.all([
      ref.update({ work_photos: photos, workPhotos: photos, updatedAt: now() }),
      fb.db.collection('uploads').add({ path: req.uploadPath, uid, kind: 'artisan-photo', createdAt: now() }),
    ]);
    return res.status(201).json({ success: true, data: { path: req.uploadPath, work_photos: photos } });
  } catch (err) {
    removeUpload(req.uploadPath);
    throw err;
  }
}));

router.post('/:uid/id-document', requireAuth, uploadDocument('id-documents'), asyncHandler(async (req, res) => {
  const { uid } = req.params;
  try {
    ownerOnly(req, uid);
    const profileSnap = await fb.db.collection('artisanProfiles').doc(uid).get();
    if (!profileSnap.exists) throw new ApiError(404, 'Artisan profile not found. Register first.');
    await Promise.all([
      fb.db.collection('privateArtisans').doc(uid).set({
        uid, idDocumentPath: req.uploadPath, id_document_path: req.uploadPath,
        idUploadedAt: now(), id_uploaded_at: now(), updatedAt: now(),
      }, { merge: true }),
      fb.db.collection('uploads').add({ path: req.uploadPath, uid, kind: 'id-document', createdAt: now() }),
    ]);
    return res.status(201).json({ success: true, data: { id_uploaded: true } });
  } catch (err) {
    removeUpload(req.uploadPath);
    throw err;
  }
}));

/* ---- Account extras: review response, pause, trade change, avatar ---- */

router.post('/me/reviews/:reviewId/response', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const data = await AccountExtras.respondToReview(req.user.uid, req.params.reviewId, req.body || {});
  return res.json({ success: true, message: 'Response posted. You can edit it for 7 days.', data });
}));

router.post('/me/pause', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const data = await AccountExtras.setPaused(req.user.uid, { paused: true, reason: req.body?.reason });
  return res.json({ success: true, message: data.note, data });
}));

router.post('/me/resume', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const data = await AccountExtras.setPaused(req.user.uid, { paused: false });
  return res.json({ success: true, message: data.note, data });
}));

router.get('/me/pause', requireAuth, asyncHandler(async (req, res) => {
  return res.json({ success: true, data: await AccountExtras.pauseState(req.user.uid) });
}));

router.post('/me/trade-change-request', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const request = await AccountExtras.requestTradeChange(req.user.uid, req.body || {});
  return res.status(201).json({
    success: true,
    message: 'Trade change requested. Artiva will review it; your current trade stays until approved.',
    data: { request },
  });
}));

router.get('/me/trade-change-requests', requireAuth, asyncHandler(async (req, res) => {
  return res.json({ success: true, data: await AccountExtras.myTradeRequests(req.user.uid) });
}));

/** Public-by-consent profile photo, served through this controlled route. */
router.get('/:uid/avatar', optionalAuth, asyncHandler(async (req, res) => {
  const avatarPath = await AccountExtras.avatarPathFor(req.params.uid);
  if (!avatarPath) throw new ApiError(404, 'No profile photo', 'AVATAR_NOT_FOUND');
  return serveUpload(res, avatarPath, ['avatars']);
}));

router.post('/me/avatar', requireAuth, uploadImage('avatars'), asyncHandler(async (req, res) => {
  try {
    const data = await AccountExtras.storeAvatar(req.user.uid, req.uploadPath);
    return res.status(201).json({ success: true, message: 'Profile photo updated.', data });
  } catch (err) {
    removeUpload(req.uploadPath);
    throw err;
  }
}));

router.delete('/me/avatar', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const data = await AccountExtras.deleteAvatar(req.user.uid);
  return res.json({ success: true, message: 'Profile photo removed.', data });
}));

/* ---- Qualifications: private document, admin review, title public
 * only after approval. The document is never served publicly. ---- */

router.post('/me/qualifications', requireAuth, uploadDocument('qualifications'), asyncHandler(async (req, res) => {
  try {
    const qualification = await Batch8.addQualification(req.user.uid, req.uploadPath, req.body || {});
    return res.status(201).json({
      success: true,
      message: 'Qualification uploaded for Artiva review. The document stays private; only the title shows after approval.',
      data: { qualification },
    });
  } catch (err) {
    removeUpload(req.uploadPath);
    throw err;
  }
}));

router.get('/me/qualifications', requireAuth, asyncHandler(async (req, res) => {
  const qualifications = await Batch8.myQualifications(req.user.uid);
  return res.json({ success: true, count: qualifications.length, data: { qualifications } });
}));

router.delete('/me/qualifications/:id', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const data = await Batch8.deleteQualification(req.user.uid, req.params.id);
  return res.json({ success: true, message: 'Qualification removed', data });
}));

module.exports = router;
