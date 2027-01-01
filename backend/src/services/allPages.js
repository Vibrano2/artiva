'use strict';
/**
 * All-pages backend (docs/ALL_PAGES_BACKEND.md): discovery, loyalty,
 * AI assistant / quotation draft / recommendation explanation, featured
 * eligibility, subscription plans/manage, business (org) team calendar,
 * assignment, availability, locations and services, personal calendar
 * holidays/block ranges, wallet statement, payment history/details and
 * matching explanation.
 *
 * Honesty rules, enforced here:
 * - Nothing is fabricated: nearby uses only real stored coordinates and
 *   a caller-supplied position; popularity/featured/loyalty derive from
 *   real completed jobs, ratings and qualified referrals; demo artisans
 *   never count as featured/popular/loyalty-earning.
 * - AI endpoints fail closed (503) when no provider is configured and
 *   no BYOK key is supplied. They never label rule-based output as AI.
 *   The recommendation explanation is deterministic and says so.
 * - Loyalty points have no cash value and no redemption is promised
 *   until a redemption programme exists.
 * - Money is never moved here. Assignment/reassignment is blocked once
 *   escrow is held or a quote is accepted, so the payee cannot change
 *   under a funded job.
 */
const crypto = require('crypto');
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const {
  publicArtisan, isListableArtisan, isDemoArtisan, jobView, toIso, notify,
} = require('../utils/helpers');
const CustomerCore = require('./customerCore');
const Catalogue = require('./catalogue');
const ArtivaPro = require('./artivaPro');
const Organizations = require('./organizations');
const Scheduling = require('./scheduling');
const AiJobHelper = require('./aiJobHelper');
const { MatchingService, normalizeTrade } = require('./matching');

const nowTs = () => fb.FieldValue.serverTimestamp();
const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const DAY_MS = 24 * 60 * 60 * 1000;

function cleanId(raw, field) {
  const id = clean(raw, 128);
  if (!id || /[\s/\\]/.test(id)) {
    throw new ApiError(400, `${field} is required and must be a valid id.`, 'INVALID_ID');
  }
  return id;
}
function clampLimit(raw, fallback = 10, max = 50) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.floor(n), 1), max);
}
function envInt(name, fallback, min, max) {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}
function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value.toDate === 'function') return value.toDate();
  if (typeof value._seconds === 'number') return new Date(value._seconds * 1000);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}
const slugify = (v) => clean(v, 120).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/* ============================ Discovery ============================ */

function coordsOf(profile = {}) {
  const candidates = [
    profile.coordinates, profile.coords, profile.geo,
    profile.location_details, profile.location, profile,
  ];
  for (const c of candidates) {
    if (!c || typeof c !== 'object') continue;
    const lat = Number(c.lat ?? c.latitude);
    const lng = Number(c.lng ?? c.lon ?? c.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lng)
      && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
      && !(lat === 0 && lng === 0)) {
      return { lat, lng };
    }
  }
  return null;
}
function haversineKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}
function parseQueryCoords(query = {}) {
  const hasLat = query.lat !== undefined && query.lat !== '';
  const hasLng = (query.lng ?? query.lon ?? query.longitude) !== undefined
    && (query.lng ?? query.lon ?? query.longitude) !== '';
  if (!hasLat && !hasLng) return null;
  const lat = Number(query.lat ?? query.latitude);
  const lng = Number(query.lng ?? query.lon ?? query.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)
    || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new ApiError(400, 'lat and lng must be valid coordinates.', 'INVALID_COORDINATES');
  }
  return { lat, lng };
}

async function loadArtisans() {
  const snap = await fb.db.collection('artisanProfiles').limit(1000).get();
  return snap.docs
    .map((d) => ({ id: d.id, profile: d.data() }))
    .filter(({ profile }) => isListableArtisan(profile));
}
const ratingOf = (p) => Number(p.reputation_score ?? p.reputationScore ?? 0) || 0;
const completedOf = (p) => Number(p.completed_jobs ?? p.completedJobs ?? 0) || 0;
const availableOf = (p) => (p.is_available ?? p.available) === true;
const verifiedOf = (p) => !isDemoArtisan(p)
  && Boolean(p.is_verified ?? p.isVerified ?? p.verified);

function featuredThresholds() {
  return {
    min_completed_jobs: envInt('FEATURED_MIN_COMPLETED_JOBS', 5, 0, 10000),
    min_rating: (() => {
      const n = Number(process.env.FEATURED_MIN_RATING);
      return Number.isFinite(n) && n >= 0 && n <= 5 ? n : 4.0;
    })(),
  };
}

/** Real featured criteria. Demo/unverified/paused artisans never qualify. */
function featuredEligibility(id, profile) {
  const t = featuredThresholds();
  const location = profile.location_details || profile.location || {};
  const criteria = [
    { key: 'verified', met: verifiedOf(profile), label: 'Identity verified by Artiva' },
    { key: 'available', met: availableOf(profile), label: 'Currently available for work' },
    {
      key: 'completed_jobs',
      met: !isDemoArtisan(profile) && completedOf(profile) >= t.min_completed_jobs,
      label: `At least ${t.min_completed_jobs} completed jobs on Artiva`,
      current: isDemoArtisan(profile) ? 0 : completedOf(profile),
      required: t.min_completed_jobs,
    },
    {
      key: 'rating',
      met: !isDemoArtisan(profile) && ratingOf(profile) >= t.min_rating,
      label: `Average rating of at least ${t.min_rating}`,
      current: isDemoArtisan(profile) ? 0 : ratingOf(profile),
      required: t.min_rating,
    },
    {
      key: 'profile_complete',
      met: Boolean(clean(profile.trade, 80)
        && (typeof location === 'string' ? clean(location, 80) : clean(location.city || location.area, 80))
        && (clean(profile.tagline, 300)
          || (Array.isArray(profile.services) && profile.services.length)
          || (Array.isArray(profile.skills) && profile.skills.length))),
      label: 'Trade, service area and services/tagline on the profile',
    },
  ];
  return {
    artisan_id: id,
    eligible: criteria.every((c) => c.met),
    is_demo: isDemoArtisan(profile),
    criteria,
    missing: criteria.filter((c) => !c.met).map((c) => c.key),
    thresholds: t,
  };
}

function artisanCard(row, extra = {}) {
  return { ...publicArtisan(row.id, row.profile), ...extra };
}

async function discovery(uid, query = {}) {
  const limit = clampLimit(query.limit, 10, 30);
  const city = clean(query.city, 80).toLowerCase();
  const trade = clean(query.trade || query.category, 80);
  const q = clean(query.q || query.search, 120).toLowerCase();
  const origin = parseQueryCoords(query);
  const radiusKm = Math.min(Math.max(Number(query.radius_km) || 25, 1), 100);

  const [allArtisans, catalogue] = await Promise.all([
    loadArtisans(),
    Catalogue.listServices({ limit: 100 }).catch(() => ({ services: [], total: 0 })),
  ]);
  let artisans = allArtisans.filter(({ id }) => id !== uid);
  if (city) {
    artisans = artisans.filter(({ profile }) => {
      const loc = profile.location_details || profile.location || {};
      const text = typeof loc === 'string' ? loc : `${loc.city || ''} ${loc.area || ''}`;
      return text.toLowerCase().includes(city);
    });
  }
  if (trade) {
    artisans = artisans.filter(({ profile }) => normalizeTrade(profile.trade) === normalizeTrade(trade)
      || String(profile.trade || '').toLowerCase() === trade.toLowerCase());
  }

  /* Categories + subcategories from the real catalogue, falling back to
   * real artisan trades/skills when the catalogue is empty. */
  const catMap = new Map();
  const addCategory = (category, subcategory, serviceCount) => {
    const name = clean(category, 80);
    if (!name) return;
    const key = name.toLowerCase();
    if (!catMap.has(key)) catMap.set(key, { name, slug: slugify(name), service_count: 0, subs: new Map() });
    const entry = catMap.get(key);
    entry.service_count += serviceCount;
    const sub = clean(subcategory, 80);
    if (sub && sub.toLowerCase() !== key) {
      const sKey = sub.toLowerCase();
      const existing = entry.subs.get(sKey) || { name: sub, slug: slugify(sub), service_count: 0 };
      existing.service_count += serviceCount;
      entry.subs.set(sKey, existing);
    }
  };
  for (const s of catalogue.services) addCategory(s.category || s.trade, s.trade, 1);
  if (!catMap.size) {
    for (const { profile } of allArtisans) {
      const skills = Array.isArray(profile.services) ? profile.services
        : (Array.isArray(profile.skills) ? profile.skills : []);
      if (!skills.length) addCategory(profile.trade, null, 0);
      for (const skill of skills.slice(0, 10)) addCategory(profile.trade, skill, 0);
    }
  }
  const categories = [...catMap.values()]
    .map(({ subs, ...rest }) => ({
      ...rest,
      artisan_count: allArtisans.filter(({ profile }) => normalizeTrade(profile.trade) === normalizeTrade(rest.name)
        || String(profile.trade || '').toLowerCase() === rest.name.toLowerCase()).length,
      subcategories: [...subs.values()].sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => b.service_count - a.service_count || a.name.localeCompare(b.name));

  /* Featured + popular: real records only, demo excluded. */
  const real = artisans.filter(({ profile }) => !isDemoArtisan(profile));
  const featured = real
    .filter(({ id, profile }) => featuredEligibility(id, profile).eligible)
    .sort((a, b) => (ratingOf(b.profile) - ratingOf(a.profile))
      || (completedOf(b.profile) - completedOf(a.profile)))
    .slice(0, limit)
    .map((row) => artisanCard(row, {
      featured_reasons: [
        `${completedOf(row.profile)} completed jobs`,
        `Rated ${ratingOf(row.profile)}`,
        ...(ArtivaPro.profileProEntitled(row.profile) ? ['Artiva Pro member'] : []),
      ],
    }));
  const popular = real
    .filter(({ profile }) => completedOf(profile) > 0)
    .sort((a, b) => (completedOf(b.profile) - completedOf(a.profile))
      || (ratingOf(b.profile) - ratingOf(a.profile)))
    .slice(0, limit)
    .map((row) => artisanCard(row));

  /* Nearby: only artisans with real stored coordinates, only when the
   * caller supplied a position. Exact artisan coordinates never leave
   * the server; only a rounded distance is returned. */
  let nearby = [];
  let nearbyStatus = 'location_required';
  if (origin) {
    nearby = artisans
      .map((row) => {
        const coords = coordsOf(row.profile);
        if (!coords) return null;
        const distance = haversineKm(origin, coords);
        return distance <= radiusKm ? { row, distance } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, limit)
      .map(({ row, distance }) => artisanCard(row, {
        distance_km: Math.round(distance * 10) / 10,
      }));
    nearbyStatus = nearby.length ? 'ok' : 'none_within_radius';
  }

  /* Recommended + recently viewed + suggestions need the signed-in user. */
  let recentlyViewed = [];
  let recommended = [];
  const suggestionSet = new Map();
  const addSuggestion = (label, type) => {
    const text = clean(label, 120);
    if (text) suggestionSet.set(text.toLowerCase(), { label: text, type });
  };
  for (const c of categories) {
    addSuggestion(c.name, 'category');
    for (const s of c.subcategories) addSuggestion(s.name, 'subcategory');
  }
  for (const s of catalogue.services) addSuggestion(s.title, 'service');

  if (uid) {
    const [recent, prefs, favoritesSnap, myJobsSnap] = await Promise.all([
      CustomerCore.listRecentlyViewed(uid).catch(() => []),
      CustomerCore.getPreferences(uid).catch(() => ({ preferred_trades: [] })),
      fb.db.collection('favorites').where('clientId', '==', uid).limit(100).get()
        .catch(() => ({ docs: [] })),
      fb.db.collection('jobs').where('clientId', '==', uid).limit(200).get()
        .catch(() => ({ docs: [] })),
    ]);
    recentlyViewed = recent.slice(0, limit);
    const wantedTrades = new Map(); // normalized trade -> reason
    for (const t of prefs.preferred_trades || []) wantedTrades.set(normalizeTrade(t), 'Matches your preferred trades');
    for (const job of myJobsSnap.docs.map((d) => d.data())) {
      if (job.trade) wantedTrades.set(normalizeTrade(job.trade), 'You have booked this trade before');
    }
    const favoriteIds = new Set(favoritesSnap.docs.map((d) => d.data().artisanId));
    const recentIds = new Set(recent.map((r) => r.id));
    for (const row of allArtisans) {
      if (favoriteIds.has(row.id) || recentIds.has(row.id)) {
        wantedTrades.set(normalizeTrade(row.profile.trade), 'Similar to artisans you saved or viewed');
      }
    }
    for (const t of wantedTrades.keys()) addSuggestion(t, 'trade');
    recommended = artisans
      .filter(({ id, profile }) => wantedTrades.has(normalizeTrade(profile.trade))
        && !recentIds.has(id))
      .sort((a, b) => (Number(favoriteIds.has(b.id)) - Number(favoriteIds.has(a.id)))
        || (ratingOf(b.profile) - ratingOf(a.profile))
        || (completedOf(b.profile) - completedOf(a.profile)))
      .slice(0, limit)
      .map((row) => artisanCard(row, {
        recommendation_reason: favoriteIds.has(row.id)
          ? 'You saved this artisan'
          : wantedTrades.get(normalizeTrade(row.profile.trade)),
      }));
  }

  let suggestions = [...suggestionSet.values()];
  if (q) suggestions = suggestions.filter((s) => s.label.toLowerCase().includes(q));
  suggestions = suggestions.slice(0, 20);

  return {
    categories,
    subcategories: categories.flatMap((c) => c.subcategories.map((s) => ({ ...s, category: c.name }))),
    featured,
    recommended,
    nearby,
    nearby_status: nearbyStatus,
    ...(origin ? { radius_km: radiusKm } : {}),
    popular,
    recently_viewed: recentlyViewed,
    suggestions,
    services: catalogue.services.slice(0, limit),
    note: 'Featured and popular artisans are ranked from real completed jobs and ratings. '
      + 'Nearby only includes artisans with a stored location, and only when you share yours.',
  };
}

async function recordRecentlyViewed(uid, body = {}) {
  return CustomerCore.recordRecentlyViewed(uid, body.artisan_id ?? body.artisanId);
}

/* ============================ Loyalty ============================ */

function loyaltyRules() {
  return {
    points_per_completed_job: envInt('LOYALTY_POINTS_PER_COMPLETED_JOB', 10, 0, 10000),
    points_per_qualified_referral: envInt('LOYALTY_POINTS_PER_QUALIFIED_REFERRAL', 25, 0, 10000),
  };
}
const LOYALTY_TIERS = [
  { key: 'member', label: 'Member', min_points: 0 },
  { key: 'silver', label: 'Silver', min_points: 100 },
  { key: 'gold', label: 'Gold', min_points: 300 },
  { key: 'platinum', label: 'Platinum', min_points: 750 },
];

/**
 * Points are DERIVED on every read from real records (completed jobs
 * with released/split escrow, qualified referrals). There is no stored
 * balance to drift or be edited, demo jobs never earn, and points have
 * no cash value: redemption is not open and nothing is promised.
 */
async function loyalty(uid) {
  const rules = loyaltyRules();
  const [asClient, asArtisan, referralsSnap] = await Promise.all([
    fb.db.collection('jobs').where('clientId', '==', uid).limit(1000).get(),
    fb.db.collection('jobs').where('artisanId', '==', uid).limit(1000).get(),
    fb.db.collection('users').where('referredByUid', '==', uid).limit(1000).get(),
  ]);
  const seen = new Set();
  const history = [];
  const addJob = (doc, role) => {
    const job = doc.data();
    if (seen.has(doc.id)) return;
    if (job.status !== 'completed') return;
    if (!['RELEASED', 'SPLIT_SETTLED'].includes(job.escrowStatus || '')) return;
    if (job.demoArtisan === true) return;
    seen.add(doc.id);
    history.push({
      id: `job_${doc.id}`,
      type: 'completed_job',
      role,
      points: rules.points_per_completed_job,
      job_id: doc.id,
      trade: job.trade || null,
      title: job.title || null,
      earned_at: toIso(job.completedAt || job.updatedAt || job.createdAt),
    });
  };
  asClient.docs.forEach((d) => addJob(d, 'client'));
  asArtisan.docs.forEach((d) => addJob(d, 'artisan'));
  for (const doc of referralsSnap.docs) {
    const user = doc.data();
    if (!user.referralQualifiedAt) continue;
    history.push({
      id: `referral_${doc.id}`,
      type: 'qualified_referral',
      role: 'referrer',
      points: rules.points_per_qualified_referral,
      job_id: user.referralQualifyingJobId || null,
      trade: null,
      title: 'Someone you referred completed their first paid job',
      earned_at: toIso(user.referralQualifiedAt),
    });
  }
  history.sort((a, b) => String(b.earned_at || '').localeCompare(String(a.earned_at || '')));
  const points = history.reduce((sum, h) => sum + h.points, 0);
  const tier = [...LOYALTY_TIERS].reverse().find((t) => points >= t.min_points) || LOYALTY_TIERS[0];
  const next = LOYALTY_TIERS.find((t) => t.min_points > points) || null;
  return {
    points,
    tier: tier.key,
    tier_label: tier.label,
    tiers: LOYALTY_TIERS,
    next_tier: next ? { ...next, points_needed: next.min_points - points } : null,
    rules: {
      ...rules,
      description: `${rules.points_per_completed_job} points per completed paid job, `
        + `${rules.points_per_qualified_referral} points per qualified referral.`,
    },
    counts: {
      completed_jobs: history.filter((h) => h.type === 'completed_job').length,
      qualified_referrals: history.filter((h) => h.type === 'qualified_referral').length,
    },
    rewards_history: history.slice(0, 200),
    rewards_available: [],
    redemption_enabled: false,
    cash_value_kobo: 0,
    note: 'Points recognise completed jobs and referrals. They have no cash value, '
      + 'cannot be withdrawn, and cannot be redeemed yet. Artiva will announce any '
      + 'rewards programme before redemption opens; nothing is promised today.',
  };
}

/* ============================ AI ============================ */

/**
 * Fail closed: without a configured provider (server env) or a BYOK key
 * for this request, AI endpoints return 503. Rule-based output is never
 * dressed up as AI. With a provider, drafts still require human review
 * and nothing is posted or sent.
 */
function assertAiProvider(byok) {
  const status = AiJobHelper.helperStatus();
  if (!status.ai_configured && !byok?.apiKey) {
    throw new ApiError(
      503,
      'The AI assistant is not available yet: no AI provider is configured on this server.',
      'AI_NOT_CONFIGURED',
      { ai_configured: false, byok_allowed: status.byok_allowed },
    );
  }
  return status;
}

async function aiAssistant(uid, body = {}, { byok = null, ip = null } = {}) {
  assertAiProvider(byok);
  const message = clean(body.message ?? body.description ?? body.prompt, 4000);
  if (message.length < 10) {
    throw new ApiError(400, 'Describe what you need help with (at least 10 characters).', 'MESSAGE_TOO_SHORT');
  }
  const result = await AiJobHelper.createDraft({
    uid, ip, description: message,
    city: clean(body.city, 80) || null,
    languageHint: body.language,
    byok,
  });
  if (!result.ai?.used) {
    // Provider configured but failed/invalid: fail closed rather than
    // presenting the keyword fallback as an AI answer.
    throw new ApiError(
      502,
      'The AI provider could not produce a usable answer. Please try again shortly.',
      'AI_PROVIDER_FAILED',
      { fallback_reason: result.ai?.fallback_reason || null },
    );
  }
  return {
    answer_draft: result.draft,
    price_guidance: result.price_guidance,
    source: 'ai',
    source_label: result.source_label,
    ai: result.ai,
    language: result.language,
    warnings: result.warnings,
    requires_confirmation: true,
    never_auto_posts: true,
    note: 'AI draft only. Edit and confirm it yourself; nothing has been posted or sent.',
  };
}

function parseLineItems(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 30) {
    throw new ApiError(400, 'line_items must be a list of at most 30 items.', 'INVALID_LINE_ITEMS');
  }
  return raw.map((item, i) => {
    const label = clean(item?.label ?? item?.description ?? item?.title, 200);
    if (!label) throw new ApiError(400, `line_items[${i}] needs a label.`, 'INVALID_LINE_ITEMS');
    const quantity = item?.quantity === undefined ? 1 : Number(item.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 10000) {
      throw new ApiError(400, `line_items[${i}].quantity must be a positive number.`, 'INVALID_LINE_ITEMS');
    }
    let unitKobo = null;
    if (item?.unit_price_kobo !== undefined && item?.unit_price_kobo !== null) {
      unitKobo = Number(item.unit_price_kobo);
      if (!Number.isInteger(unitKobo) || unitKobo < 0 || unitKobo > 10_000_000_000) {
        throw new ApiError(400, `line_items[${i}].unit_price_kobo must be a non-negative integer.`, 'INVALID_LINE_ITEMS');
      }
    } else if (item?.unit_price !== undefined && item?.unit_price !== null) {
      const naira = Number(item.unit_price);
      if (!Number.isFinite(naira) || naira < 0 || naira > 100_000_000) {
        throw new ApiError(400, `line_items[${i}].unit_price must be a non-negative amount.`, 'INVALID_LINE_ITEMS');
      }
      unitKobo = Math.round(naira * 100);
    }
    return {
      label,
      quantity,
      unit_price_kobo: unitKobo,
      unit_price: unitKobo === null ? null : unitKobo / 100,
      line_total_kobo: unitKobo === null ? null : Math.round(unitKobo * quantity),
    };
  });
}

/**
 * Quotation draft for the ASSIGNED/INVITED artisan only. The provider
 * drafts wording; prices come only from artisan-supplied line items
 * (totals computed deterministically) plus real price guidance. The
 * draft is never sent: artisan review is required and sending stays on
 * the existing quote endpoints.
 */
async function aiQuotationDraft(uid, body = {}, { byok = null, ip = null } = {}) {
  assertAiProvider(byok);
  const jobId = cleanId(body.job_id ?? body.jobId, 'job_id');
  const jobSnap = await fb.db.collection('jobs').doc(jobId).get();
  if (!jobSnap.exists) throw new ApiError(404, 'Job not found.', 'JOB_NOT_FOUND');
  const job = jobSnap.data();
  let invited = job.artisanId === uid;
  if (!invited) {
    const [inviteSnap, quoteSnap] = await Promise.all([
      fb.db.collection('quoteInvites').doc(`${jobId}_${uid}`).get().catch(() => null),
      fb.db.collection('quotes').doc(`${jobId}_${uid}`).get().catch(() => null),
    ]);
    invited = Boolean(inviteSnap?.exists || quoteSnap?.exists);
  }
  if (!invited) {
    throw new ApiError(403, 'Only an artisan invited to or assigned to this job can draft a quotation for it.', 'PERMISSION_DENIED');
  }
  if (['completed', 'cancelled', 'refunded'].includes(job.status)) {
    throw new ApiError(409, `Job is ${job.status}; a quotation draft is no longer needed.`, 'JOB_CLOSED');
  }
  const lineItems = parseLineItems(body.line_items ?? body.lineItems);
  const notes = clean(body.notes ?? body.description, 2000);
  const description = [
    `Quotation for ${job.trade || 'the job'}: ${job.title || ''}. ${job.description || ''}`,
    notes ? `Artisan notes: ${notes}` : '',
    lineItems.length ? `Work items: ${lineItems.map((i) => i.label).join('; ')}` : '',
  ].filter(Boolean).join('\n').slice(0, 4000);
  const result = await AiJobHelper.createDraft({
    uid, ip, description,
    city: clean(body.city, 80) || null,
    languageHint: body.language,
    byok,
  });
  if (!result.ai?.used) {
    throw new ApiError(
      502,
      'The AI provider could not produce a usable quotation draft. Please try again shortly.',
      'AI_PROVIDER_FAILED',
      { fallback_reason: result.ai?.fallback_reason || null },
    );
  }
  const priced = lineItems.filter((i) => i.line_total_kobo !== null);
  const totalKobo = priced.length === lineItems.length && lineItems.length
    ? priced.reduce((sum, i) => sum + i.line_total_kobo, 0)
    : null;
  return {
    job_id: jobId,
    status: 'draft_requires_artisan_review',
    artisan_review_required: true,
    sent: false,
    draft: {
      title: result.draft.title,
      description: result.draft.description,
      clarifying_questions: result.draft.clarifying_questions || [],
      line_items: lineItems,
      total_kobo: totalKobo,
      total: totalKobo === null ? null : totalKobo / 100,
      currency: 'NGN',
      price_note: totalKobo === null
        ? 'No total: add a unit price for every line item. Artiva does not invent prices.'
        : 'Total is the sum of your line items only.',
    },
    price_guidance: result.price_guidance,
    source: 'ai',
    source_label: result.source_label,
    ai: result.ai,
    warnings: result.warnings,
    note: 'Draft only. Review every line and price, then send your quotation through the normal quote flow. Nothing has been sent to the client.',
  };
}

/* ---------- Deterministic recommendation / matching explanation ---------- */

function factorExplanation(row, job) {
  const p = row.profile;
  const score = MatchingService.calculatePriorityScore({
    avgRating: ratingOf(p),
    completedJobs: completedOf(p),
    responseSpeedMinutes: p.avgResponseMinutes ?? null,
    isVerified: verifiedOf(p),
    trustTier: isDemoArtisan(p) ? null : (p.trustTier || null),
    isPro: ArtivaPro.profileProEntitled(p),
  });
  const factors = [
    {
      key: 'trade_match',
      label: 'Trade match',
      value: normalizeTrade(p.trade) === normalizeTrade(job?.trade || job?.trade_needed),
      detail: `Artisan trade: ${p.trade || 'not set'}${job ? `; job trade: ${job.trade || job.trade_needed || 'not set'}` : ''}.`,
    },
    {
      key: 'rating', label: 'Average rating', value: ratingOf(p),
      detail: ratingOf(p) > 0 ? `Rated ${ratingOf(p)} from completed Artiva jobs.` : 'No rating yet on Artiva.',
    },
    {
      key: 'completed_jobs', label: 'Completed jobs', value: completedOf(p),
      detail: `${completedOf(p)} completed jobs recorded on Artiva.`,
    },
    {
      key: 'verified', label: 'Verified', value: verifiedOf(p),
      detail: verifiedOf(p) ? 'Identity verified by Artiva.' : 'Not shown as verified.',
    },
    {
      key: 'available', label: 'Available', value: availableOf(p),
      detail: availableOf(p) ? 'Currently marked available.' : 'Not currently marked available.',
    },
    {
      key: 'response_speed', label: 'Response speed',
      value: p.avgResponseMinutes ?? null,
      detail: p.avgResponseMinutes != null
        ? `Average first response about ${Math.round(Number(p.avgResponseMinutes))} minutes.`
        : 'No response-time history yet, so a neutral value is used.',
    },
    {
      key: 'trust_tier', label: 'Trust tier', value: p.trustTier || null,
      detail: p.trustTier ? `Trust tier: ${p.trustTier}.` : 'No trust tier yet.',
    },
    {
      key: 'artiva_pro', label: 'Artiva Pro', value: ArtivaPro.profileProEntitled(p),
      detail: ArtivaPro.profileProEntitled(p)
        ? 'Artiva Pro member (small ranking boost, never overrides eligibility).'
        : 'Not an Artiva Pro member.',
    },
  ];
  return { score, factors };
}

async function loadJobForViewer(jobId, uid) {
  const snap = await fb.db.collection('jobs').doc(jobId).get();
  if (!snap.exists) throw new ApiError(404, 'Job not found.', 'JOB_NOT_FOUND');
  const job = snap.data();
  const participant = job.clientId === uid || job.artisanId === uid;
  const orgMember = participant ? false
    : await Organizations.isOrgMemberOfJob(job, uid).catch(() => false);
  if (!participant && !orgMember) {
    throw new ApiError(404, 'Job not found.', 'JOB_NOT_FOUND');
  }
  return job;
}

/**
 * Deterministic explanation from real matching factors. No AI is used
 * and the response says so; the score is the same documented priority
 * score matching uses (rating/completed/response/verified/trust/Pro).
 */
async function recommendationExplanation(uid, body = {}) {
  const jobId = body.job_id ?? body.jobId ? cleanId(body.job_id ?? body.jobId, 'job_id') : null;
  const artisanId = body.artisan_id ?? body.artisanId
    ? cleanId(body.artisan_id ?? body.artisanId, 'artisan_id') : null;
  if (!jobId && !artisanId) {
    throw new ApiError(400, 'job_id or artisan_id is required.', 'EXPLANATION_TARGET_REQUIRED');
  }
  let job = null;
  if (jobId) job = await loadJobForViewer(jobId, uid);
  const targetId = artisanId || job?.artisanId || null;
  if (!targetId) {
    throw new ApiError(409, 'No artisan is assigned to this job yet, so there is no recommendation to explain. Pass artisan_id to explain a candidate.', 'NO_ARTISAN_ASSIGNED');
  }
  const profileSnap = await fb.db.collection('artisanProfiles').doc(targetId).get();
  if (!profileSnap.exists || !isListableArtisan(profileSnap.data())) {
    throw new ApiError(404, 'Artisan profile not found.', 'ARTISAN_NOT_FOUND');
  }
  const row = { id: targetId, profile: profileSnap.data() };
  const { score, factors } = factorExplanation(row, job);
  const reasons = factors
    .filter((f) => ['trade_match', 'verified', 'available'].includes(f.key) ? f.value === true
      : f.key === 'rating' ? f.value >= 4
        : f.key === 'completed_jobs' ? f.value > 0 : false)
    .map((f) => f.detail);
  return {
    job_id: jobId,
    artisan: artisanCard(row),
    score,
    score_scale: '0 to 1 priority score used to order eligible artisans',
    factors,
    reasons,
    source: 'deterministic',
    ai_used: false,
    note: 'This explanation is computed from real profile and job records, not generated by AI. '
      + 'Eligibility (verified, available, trade, schedule, blocks) is checked before ranking.',
  };
}

async function matchingExplanation(uid, jobIdRaw) {
  const jobId = cleanId(jobIdRaw, 'job_id');
  const job = await loadJobForViewer(jobId, uid);
  const wanted = normalizeTrade(job.trade || job.trade_needed);
  const artisans = await loadArtisans();
  const candidates = artisans
    .filter(({ profile }) => normalizeTrade(profile.trade) === wanted && availableOf(profile))
    .map((row) => ({ row, ...factorExplanation(row, job) }))
    .sort((a, b) => b.score - a.score);
  const assigned = job.artisanId
    ? await recommendationExplanation(uid, { job_id: jobId }).catch(() => null)
    : null;
  return {
    job_id: jobId,
    trade: job.trade || job.trade_needed || null,
    status: job.status || null,
    assigned_artisan_id: job.artisanId || null,
    assigned_explanation: assigned,
    eligible_candidate_count: candidates.length,
    top_candidates: candidates.slice(0, 10).map(({ row, score, factors }) => ({
      artisan: artisanCard(row),
      score,
      factors,
    })),
    ranking_factors: [
      'Average rating (40%)', 'Completed jobs, capped at 50 (30%)',
      'Response speed (20%)', 'Verified status (10%)',
      'Trust tier boost', 'Artiva Pro boost',
    ],
    source: 'deterministic',
    ai_used: false,
    note: 'Candidates shown are verified/demo-labelled, available and trade-matched. '
      + 'Schedule conflicts and blocked pairs are also excluded when a job is matched. '
      + 'This explanation is computed from real records, not generated by AI.',
  };
}

/* ===================== Featured + subscriptions ===================== */

async function featuredInfo(uid) {
  const artisans = await loadArtisans();
  const featured = artisans
    .filter(({ id, profile }) => featuredEligibility(id, profile).eligible)
    .sort((a, b) => (ratingOf(b.profile) - ratingOf(a.profile))
      || (completedOf(b.profile) - completedOf(a.profile)))
    .slice(0, 20)
    .map((row) => artisanCard(row));
  let mine = null;
  if (uid) {
    const snap = await fb.db.collection('artisanProfiles').doc(uid).get();
    if (snap.exists) {
      mine = {
        ...featuredEligibility(uid, snap.data()),
        currently_featured: featured.some((f) => f.id === uid),
      };
    } else {
      mine = {
        artisan_id: uid, eligible: false, currently_featured: false,
        missing: ['artisan_profile'],
        criteria: [{ key: 'artisan_profile', met: false, label: 'Registered artisan profile' }],
      };
    }
  }
  return {
    featured,
    thresholds: featuredThresholds(),
    how_it_works: 'Featured placement is earned from real Artiva records: verification, '
      + 'availability, completed jobs, rating and a complete profile. It cannot be bought, '
      + 'and meeting the criteria does not guarantee a position when more artisans qualify.',
    purchasable: false,
    eligibility: mine,
    auth_required_for_eligibility: !uid,
  };
}

function subscriptionPlans() {
  const config = ArtivaPro.configState();
  return {
    plans: [
      {
        id: 'free', name: 'Free',
        price_kobo: 0, price_naira: 0, currency: 'NGN',
        commission_percent: config.free_commission_percent,
        benefits: ['Artisan profile and matching', 'Standard catalogue invitations'],
      },
      {
        id: 'pro', name: 'Artiva Pro',
        // Null when the owner has not set a price: never invented.
        price_kobo: config.price_kobo, price_naira: config.price_naira, currency: 'NGN',
        period_days: config.period_days,
        grace_days: config.grace_days,
        commission_percent: config.pro_commission_percent,
        auto_renew: config.auto_renew,
        subscribe_enabled: config.subscribe_enabled,
        unavailable_reason: config.unavailable_reason,
        benefits: [
          `Lower commission (${config.pro_commission_percent}% instead of ${config.free_commission_percent}%)`,
          'Ranking boost among eligible artisans',
          `${config.extra_invites} extra catalogue invitations`,
          'Profile analytics and Pro chip',
        ],
      },
    ],
    config,
  };
}

async function subscriptions(uid) {
  const state = await ArtivaPro.getState(uid);
  return {
    ...subscriptionPlans(),
    current: state.subscription,
    manage: {
      can_cancel: Boolean(state.subscription?.entitled
        && !state.subscription?.cancel_at_period_end),
      cancel_endpoint: '/api/all-pages/subscriptions/cancel',
      checkout_endpoint: '/api/pro/checkout',
      verify_endpoint: '/api/pro/verify/:reference',
      note: state.subscribe_enabled
        ? 'Subscribe or renew through checkout; cancellation keeps benefits until the period end.'
        : 'Subscriptions are not open yet. No price is shown until Artiva sets one and payments are configured.',
    },
  };
}

async function cancelSubscription(uid, body = {}) {
  const result = await ArtivaPro.cancelSubscription(uid, { reason: clean(body.reason, 500) || null });
  return {
    ...result,
    message: result.already_cancelled
      ? 'Artiva Pro is already set to end at the period end.'
      : 'Artiva Pro will end at the period end. Benefits continue until then.',
  };
}

/* ===================== Business (organisation) ===================== */

async function requireOrg(orgIdRaw, uid, permission = null) {
  const orgId = cleanId(orgIdRaw, 'org_id');
  const { org, member } = await Organizations.requireMember(orgId, uid);
  if (permission && !Organizations.permissionsFor(member.role)[permission]) {
    throw new ApiError(
      403,
      `Your ${member.role} role cannot do that in this organisation.`,
      'ORG_PERMISSION_DENIED',
    );
  }
  return { orgId, org, member };
}

async function orgMembers(orgId) {
  const snap = await fb.db.collection('orgMembers').where('orgId', '==', orgId).limit(500).get();
  return snap.docs.map((d) => d.data()).filter((m) => m.status === 'active');
}
async function orgJobs(orgId) {
  const snap = await fb.db.collection('jobs').where('orgId', '==', orgId).limit(1000).get();
  return snap.docs.map((d) => ({ id: d.id, job: d.data() }));
}

function parseRange(query = {}, { defaultDays = 14 } = {}) {
  const fromRaw = query.from || query.start || query.date_from;
  const toRaw = query.to || query.end || query.date_to;
  let from = fromRaw ? new Date(fromRaw) : new Date();
  let to = toRaw ? new Date(toRaw) : new Date(from.getTime() + defaultDays * DAY_MS);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw new ApiError(400, 'from and to must be valid dates.', 'INVALID_DATE_RANGE');
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(fromRaw || ''))) from = Scheduling.localToUtc(fromRaw, '00:00');
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(toRaw || ''))) {
    to = new Date(Scheduling.localToUtc(toRaw, '00:00').getTime() + DAY_MS - 1);
  }
  if (to < from) throw new ApiError(400, 'to must be after from.', 'INVALID_DATE_RANGE');
  if (to.getTime() - from.getTime() > 92 * DAY_MS) {
    throw new ApiError(400, 'Date range cannot exceed 92 days.', 'INVALID_DATE_RANGE');
  }
  return { from, to };
}

async function memberAvailabilityView(orgId, memberUid) {
  const snap = await fb.db.collection('orgMemberAvailability')
    .doc(`${orgId}_${memberUid}`).get();
  if (snap.exists) {
    const d = snap.data();
    return {
      member_uid: memberUid, configured: true, source: 'organisation',
      weekly: d.weekly || {}, blocked_dates: d.blockedDates || [],
      updated_at: toIso(d.updatedAt),
    };
  }
  const artisan = await Scheduling.getAvailability(memberUid).catch(() => null);
  if (artisan?.configured || artisan?.blockedDates?.length) {
    return {
      member_uid: memberUid, configured: artisan.configured, source: 'artisan_profile',
      weekly: artisan.weekly, blocked_dates: artisan.blockedDates,
      updated_at: null,
    };
  }
  return {
    member_uid: memberUid, configured: false, source: 'none',
    weekly: {}, blocked_dates: [], updated_at: null,
  };
}

async function getOrgAvailability(orgIdRaw, uid, query = {}) {
  const { orgId } = await requireOrg(orgIdRaw, uid, 'view');
  const members = await orgMembers(orgId);
  const wanted = query.member_uid || query.memberUid;
  const targets = wanted
    ? members.filter((m) => m.uid === cleanId(wanted, 'member_uid'))
    : members;
  if (wanted && !targets.length) {
    throw new ApiError(404, 'Team member not found in this organisation.', 'ORG_MEMBER_NOT_FOUND');
  }
  const availability = await Promise.all(targets.map((m) => memberAvailabilityView(orgId, m.uid)));
  return { org_id: orgId, availability };
}

async function setOrgAvailability(orgIdRaw, uid, body = {}) {
  const { orgId, member } = await requireOrg(orgIdRaw, uid, 'view');
  const targetUid = cleanId(body.member_uid ?? body.memberUid ?? uid, 'member_uid');
  if (targetUid !== uid && !Organizations.permissionsFor(member.role).manage_team) {
    throw new ApiError(403, 'Only an organisation owner or admin can set another member\'s availability.', 'ORG_PERMISSION_DENIED');
  }
  const members = await orgMembers(orgId);
  if (!members.some((m) => m.uid === targetUid)) {
    throw new ApiError(404, 'Team member not found in this organisation.', 'ORG_MEMBER_NOT_FOUND');
  }
  const availability = Scheduling.normalizeAvailability(body);
  await fb.db.collection('orgMemberAvailability').doc(`${orgId}_${targetUid}`).set({
    orgId, uid: targetUid, weekly: availability.weekly,
    blockedDates: availability.blockedDates,
    updatedBy: uid, updatedAt: nowTs(),
  }, { merge: true });
  return {
    org_id: orgId,
    availability: await memberAvailabilityView(orgId, targetUid),
    note: 'Organisation availability guides team scheduling. It does not change the artisan\'s public Artiva availability.',
  };
}

async function teamCalendar(orgIdRaw, uid, query = {}) {
  const { orgId, member } = await requireOrg(orgIdRaw, uid, 'view');
  const { from, to } = parseRange(query);
  const [members, jobs] = await Promise.all([orgMembers(orgId), orgJobs(orgId)]);
  const events = jobs
    .map(({ id, job }) => {
      const start = toDate(job.scheduledFor || job.scheduled_for);
      if (!start || start < from || start > to) return null;
      const duration = Number(job.durationMinutes) || 120;
      return {
        id, job_id: id, title: job.title || '', trade: job.trade || '',
        status: job.status || null,
        artisan_id: job.artisanId || null,
        property_id: job.propertyId || null,
        location_id: job.orgLocationId || null,
        starts_at: start.toISOString(),
        ends_at: new Date(start.getTime() + duration * 60_000).toISOString(),
        duration_minutes: duration,
        scheduled_local: job.scheduledLocal || null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const unscheduled = jobs
    .filter(({ job }) => !toDate(job.scheduledFor || job.scheduled_for)
      && ['open', 'matched', 'in_progress'].includes(job.status))
    .map(({ id, job }) => jobView(id, job));
  const availability = await Promise.all(members.map((m) => memberAvailabilityView(orgId, m.uid)));
  const team = await Promise.all(members.map(async (m) => {
    const userSnap = await fb.db.collection('users').doc(m.uid).get();
    const user = userSnap.exists ? userSnap.data() : {};
    return {
      uid: m.uid, role: m.role,
      name: user.name || [user.first_name, user.last_name].filter(Boolean).join(' ') || null,
      assigned_event_count: events.filter((e) => e.artisan_id === m.uid).length,
    };
  }));
  return {
    org_id: orgId,
    my_role: member.role,
    from: from.toISOString(), to: to.toISOString(),
    timezone: 'Africa/Lagos',
    team,
    events,
    unscheduled_jobs: unscheduled,
    availability,
  };
}

/**
 * Assign/reassign an organisation job to a team artisan. Blocked once
 * escrow is held or a quote is accepted: the payee must never change
 * under a funded/agreed job. The assignee must be an active org member
 * with a listable artisan profile, unblocked with the client, and free
 * for the scheduled slot.
 */
async function assignOrgJob(orgIdRaw, uid, body = {}, { reassign = false } = {}) {
  const { orgId } = await requireOrg(orgIdRaw, uid, 'manage_team');
  const jobId = cleanId(body.job_id ?? body.jobId, 'job_id');
  const assigneeUid = cleanId(
    body.artisan_id ?? body.artisanId ?? body.member_uid ?? body.memberUid ?? body.assignee_uid,
    'artisan_id',
  );
  const reason = clean(body.reason, 500);
  if (reassign && !reason) {
    throw new ApiError(400, 'A reason is required to reassign a job and is recorded on the job.', 'REASON_REQUIRED');
  }
  const members = await orgMembers(orgId);
  if (!members.some((m) => m.uid === assigneeUid)) {
    throw new ApiError(404, 'Assignee is not an active member of this organisation.', 'ORG_MEMBER_NOT_FOUND');
  }
  const profileSnap = await fb.db.collection('artisanProfiles').doc(assigneeUid).get();
  if (!profileSnap.exists || !isListableArtisan(profileSnap.data())) {
    throw new ApiError(409, 'Assignee does not have a verified, listable artisan profile.', 'ASSIGNEE_NOT_ELIGIBLE');
  }
  if (!availableOf(profileSnap.data())) {
    throw new ApiError(409, 'Assignee is not currently marked available.', 'ASSIGNEE_UNAVAILABLE');
  }
  const jobRef = fb.db.collection('jobs').doc(jobId);
  const jobSnap = await jobRef.get();
  if (!jobSnap.exists || jobSnap.data().orgId !== orgId) {
    throw new ApiError(404, 'Job not found in this organisation.', 'JOB_NOT_FOUND');
  }
  const job = jobSnap.data();
  if (reassign && !job.artisanId) {
    throw new ApiError(409, 'This job has no assignee yet. Use assign instead.', 'JOB_NOT_ASSIGNED');
  }
  if (!reassign && job.artisanId && job.artisanId !== assigneeUid) {
    throw new ApiError(409, 'This job is already assigned. Use reassign with a reason.', 'JOB_ALREADY_ASSIGNED');
  }
  if (job.artisanId === assigneeUid) {
    return { job: jobView(jobId, job), already_assigned: true };
  }
  if (!['open', 'matched', 'in_progress'].includes(job.status)) {
    throw new ApiError(409, `Job is ${job.status}; it cannot be assigned.`, 'JOB_NOT_ASSIGNABLE');
  }
  if (job.openDisputeId) throw new ApiError(409, 'This job is frozen by an open dispute.', 'DISPUTE_FROZEN');
  if (!['unfunded', 'pending'].includes(job.escrowStatus || 'unfunded')) {
    throw new ApiError(
      409,
      'Payment for this job is already held in escrow, so the artisan cannot be changed. Contact Artiva support if the artisan cannot complete the job.',
      'ASSIGNMENT_LOCKED_BY_ESCROW',
    );
  }
  if (job.acceptedQuoteId) {
    throw new ApiError(409, 'A quote has already been accepted for this job, so the artisan cannot be changed.', 'ASSIGNMENT_LOCKED_BY_QUOTE');
  }
  if (job.clientId === assigneeUid) {
    throw new ApiError(400, 'The client cannot be assigned to their own job.', 'SELF_ASSIGNMENT');
  }
  const blocked = await require('./safety').isBlockedPair(job.clientId, assigneeUid).catch(() => false);
  if (blocked) throw new ApiError(409, 'This artisan and client have blocked each other.', 'BLOCKED_PAIR');
  const scheduledFor = toDate(job.scheduledFor || job.scheduled_for);
  if (scheduledFor) {
    const slot = await Scheduling.checkArtisanSlot(
      assigneeUid, scheduledFor, Number(job.durationMinutes) || 120, { excludeJobId: jobId },
    );
    if (!slot.ok) throw new ApiError(409, slot.message, 'ASSIGNEE_UNAVAILABLE', { reason: slot.reason });
  }
  const previousArtisanId = job.artisanId || null;
  await fb.db.runTransaction(async (tx) => {
    const freshSnap = await tx.get(jobRef);
    const fresh = freshSnap.data();
    if (fresh.orgId !== orgId) throw new ApiError(404, 'Job not found in this organisation.', 'JOB_NOT_FOUND');
    if (!['unfunded', 'pending'].includes(fresh.escrowStatus || 'unfunded') || fresh.acceptedQuoteId) {
      throw new ApiError(409, 'Payment or an accepted quote now locks this job\'s artisan.', 'ASSIGNMENT_LOCKED');
    }
    tx.update(jobRef, {
      artisanId: assigneeUid,
      status: fresh.status === 'open' ? 'matched' : fresh.status,
      assignmentHistory: [...(Array.isArray(fresh.assignmentHistory) ? fresh.assignmentHistory : []),
        {
          from_artisan_id: previousArtisanId, to_artisan_id: assigneeUid,
          by: uid, reason: reason || null, at: new Date().toISOString(),
        }].slice(-20),
      updatedAt: nowTs(),
    });
  });
  await notify(assigneeUid, {
    type: 'org_job_assigned',
    message: `Your organisation assigned you a ${job.trade || ''} job: ${job.title || 'open the app for details'}.`,
    jobId, trade: job.trade,
  }).catch(() => {});
  if (previousArtisanId && previousArtisanId !== assigneeUid) {
    await notify(previousArtisanId, {
      type: 'org_job_reassigned',
      message: `An organisation job (${job.title || job.trade || 'job'}) was reassigned to another team member.`,
      jobId, trade: job.trade,
    }).catch(() => {});
  }
  const after = (await jobRef.get()).data();
  return {
    job: jobView(jobId, after),
    previous_artisan_id: previousArtisanId,
    artisan_id: assigneeUid,
    already_assigned: false,
  };
}

/* ---------- Business locations + services CRUD ---------- */

function parseOptionalCoords(body, existing = null) {
  const rawLat = body.lat ?? body.latitude;
  const rawLng = body.lng ?? body.lon ?? body.longitude;
  if (rawLat === undefined && rawLng === undefined) {
    return existing ? { lat: existing.lat ?? null, lng: existing.lng ?? null } : { lat: null, lng: null };
  }
  if (rawLat === null && rawLng === null) return { lat: null, lng: null };
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)
    || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new ApiError(400, 'lat and lng must be valid coordinates, provided together.', 'INVALID_COORDINATES');
  }
  return { lat, lng };
}

function locationView(id, l = {}) {
  return {
    id, location_id: id, org_id: l.orgId,
    name: l.name || '', address: l.address || '', area: l.area || '',
    city: l.city || '', state: l.state || '',
    phone: l.phone || null, email: l.email || null,
    lat: l.lat ?? null, lng: l.lng ?? null,
    opening_hours: l.openingHours || {},
    is_primary: l.isPrimary === true,
    status: l.status || 'active',
    created_by: l.createdBy || null,
    created_at: toIso(l.createdAt), updated_at: toIso(l.updatedAt),
  };
}
function parseLocationFields(body = {}, existing = null) {
  const pick = (snake, camel, max) => (body[snake] !== undefined || body[camel] !== undefined
    ? clean(body[snake] ?? body[camel], max)
    : (existing ? clean(existing[camel], max) : ''));
  const fields = {
    name: pick('name', 'name', 120),
    address: pick('address', 'address', 200),
    area: pick('area', 'area', 80),
    city: pick('city', 'city', 80),
    state: pick('state', 'state', 80),
    phone: pick('phone', 'phone', 32) || null,
    email: (pick('email', 'email', 254) || '').toLowerCase() || null,
  };
  if (!fields.name) throw new ApiError(400, 'name is required.', 'LOCATION_NAME_REQUIRED');
  if (!fields.city) throw new ApiError(400, 'city is required.', 'LOCATION_CITY_REQUIRED');
  if (fields.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) {
    throw new ApiError(400, 'A valid email address is required.', 'INVALID_EMAIL');
  }
  if (fields.phone && !/^\+?[\d\s()-]{7,20}$/.test(fields.phone)) {
    throw new ApiError(400, 'A valid phone number is required.', 'INVALID_PHONE');
  }
  let openingHours = existing?.openingHours || {};
  const rawHours = body.opening_hours ?? body.openingHours;
  if (rawHours !== undefined) {
    if (!rawHours || typeof rawHours !== 'object' || Array.isArray(rawHours)) {
      throw new ApiError(400, 'opening_hours must be an object keyed by day.', 'INVALID_OPENING_HOURS');
    }
    openingHours = {};
    for (const day of ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) {
      if (rawHours[day] !== undefined) openingHours[day] = clean(rawHours[day], 60);
    }
  }
  return { ...fields, ...parseOptionalCoords(body, existing), openingHours };
}

async function loadOrgChild(collection, orgId, id, label) {
  const ref = fb.db.collection(collection).doc(cleanId(id, `${label}_id`));
  const snap = await ref.get();
  if (!snap.exists || snap.data().orgId !== orgId) {
    throw new ApiError(404, `${label} not found in this organisation.`, 'ORG_CHILD_NOT_FOUND');
  }
  return { ref, data: snap.data() };
}
async function clearOtherPrimaryLocations(orgId, keepId) {
  const snap = await fb.db.collection('orgLocations').where('orgId', '==', orgId).limit(200).get();
  await Promise.all(snap.docs
    .filter((d) => d.id !== keepId && d.data().isPrimary === true)
    .map((d) => d.ref.update({ isPrimary: false, updatedAt: nowTs() })));
}

async function listOrgLocations(orgIdRaw, uid, query = {}) {
  const { orgId } = await requireOrg(orgIdRaw, uid, 'view');
  const snap = await fb.db.collection('orgLocations').where('orgId', '==', orgId).limit(200).get();
  let rows = snap.docs.map((d) => locationView(d.id, d.data()));
  if (query.include_archived !== 'true') rows = rows.filter((r) => r.status !== 'archived');
  rows.sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.name.localeCompare(b.name));
  return { org_id: orgId, locations: rows };
}
async function createOrgLocation(orgIdRaw, uid, body = {}) {
  const { orgId } = await requireOrg(orgIdRaw, uid, 'manage_properties');
  const fields = parseLocationFields(body);
  const existing = await listOrgLocations(orgId, uid, { include_archived: 'true' });
  if (existing.locations.filter((l) => l.status !== 'archived').length >= 50) {
    throw new ApiError(409, 'An organisation can have at most 50 active locations.', 'LOCATION_LIMIT');
  }
  const isPrimary = body.is_primary === true || body.isPrimary === true
    || existing.locations.every((l) => l.status === 'archived');
  const ref = fb.db.collection('orgLocations')
    .doc(`loc_${crypto.randomBytes(8).toString('hex')}`);
  const data = {
    orgId, ...fields, isPrimary, status: 'active',
    createdBy: uid, createdAt: nowTs(), updatedAt: nowTs(),
  };
  await ref.set(data);
  if (isPrimary) await clearOtherPrimaryLocations(orgId, ref.id);
  return locationView(ref.id, { ...data, createdAt: new Date(), updatedAt: new Date() });
}
async function getOrgLocation(orgIdRaw, uid, locationId) {
  const { orgId } = await requireOrg(orgIdRaw, uid, 'view');
  const { data } = await loadOrgChild('orgLocations', orgId, locationId, 'Location');
  return locationView(cleanId(locationId, 'location_id'), data);
}
async function updateOrgLocation(orgIdRaw, uid, locationId, body = {}) {
  const { orgId } = await requireOrg(orgIdRaw, uid, 'manage_properties');
  const { ref, data } = await loadOrgChild('orgLocations', orgId, locationId, 'Location');
  const fields = parseLocationFields(body, data);
  const isPrimary = body.is_primary === true || body.isPrimary === true
    ? true : data.isPrimary === true;
  const status = body.status === undefined ? (data.status || 'active') : clean(body.status, 20);
  if (!['active', 'archived'].includes(status)) {
    throw new ApiError(400, 'status must be active or archived.', 'INVALID_STATUS');
  }
  await ref.update({ ...fields, isPrimary, status, updatedAt: nowTs() });
  if (isPrimary) await clearOtherPrimaryLocations(orgId, ref.id);
  return locationView(ref.id, { ...data, ...fields, isPrimary, status, updatedAt: new Date() });
}
async function deleteOrgLocation(orgIdRaw, uid, locationId) {
  const { orgId } = await requireOrg(orgIdRaw, uid, 'manage_properties');
  const { ref, data } = await loadOrgChild('orgLocations', orgId, locationId, 'Location');
  // Soft archive: jobs/statements referencing the location keep history.
  await ref.update({ status: 'archived', isPrimary: false, updatedAt: nowTs() });
  if (data.isPrimary === true) {
    const rest = await listOrgLocations(orgId, uid);
    if (rest.locations.length) {
      await fb.db.collection('orgLocations').doc(rest.locations[0].id)
        .update({ isPrimary: true, updatedAt: nowTs() });
    }
  }
  return { ...locationView(ref.id, { ...data, status: 'archived', isPrimary: false }), archived: true };
}

function orgServiceView(id, s = {}) {
  return {
    id, service_id: id, org_id: s.orgId,
    name: s.name || '', title: s.name || '',
    description: s.description || '',
    trade: s.trade || '', category: s.category || s.trade || '',
    price_kobo: s.priceKobo ?? null,
    price: s.priceKobo == null ? null : s.priceKobo / 100,
    currency: 'NGN',
    price_note: s.priceKobo == null ? 'Price on quotation' : null,
    duration_minutes: s.durationMinutes ?? null,
    location_ids: Array.isArray(s.locationIds) ? s.locationIds : [],
    active: s.active !== false && s.status !== 'archived',
    status: s.status || 'active',
    created_by: s.createdBy || null,
    created_at: toIso(s.createdAt), updated_at: toIso(s.updatedAt),
  };
}
async function parseOrgServiceFields(orgId, body = {}, existing = null) {
  const pick = (snake, camel, max) => (body[snake] !== undefined || body[camel] !== undefined
    ? clean(body[snake] ?? body[camel], max)
    : (existing ? clean(existing[camel], max) : ''));
  const name = pick('name', 'name', 140) || pick('title', 'name', 140);
  if (!name) throw new ApiError(400, 'name is required.', 'SERVICE_NAME_REQUIRED');
  const trade = pick('trade', 'trade', 80);
  if (!trade) throw new ApiError(400, 'trade is required.', 'SERVICE_TRADE_REQUIRED');
  let priceKobo = existing?.priceKobo ?? null;
  if (body.price_kobo !== undefined || body.priceKobo !== undefined) {
    const raw = body.price_kobo ?? body.priceKobo;
    if (raw === null || raw === '') priceKobo = null;
    else {
      priceKobo = Number(raw);
      if (!Number.isInteger(priceKobo) || priceKobo < 0 || priceKobo > 10_000_000_000) {
        throw new ApiError(400, 'price_kobo must be a non-negative integer or null for price on quotation.', 'INVALID_PRICE');
      }
    }
  } else if (body.price !== undefined) {
    if (body.price === null || body.price === '') priceKobo = null;
    else {
      const naira = Number(body.price);
      if (!Number.isFinite(naira) || naira < 0 || naira > 100_000_000) {
        throw new ApiError(400, 'price must be a non-negative amount or null.', 'INVALID_PRICE');
      }
      priceKobo = Math.round(naira * 100);
    }
  }
  let durationMinutes = existing?.durationMinutes ?? null;
  const rawDuration = body.duration_minutes ?? body.durationMinutes;
  if (rawDuration !== undefined) {
    if (rawDuration === null || rawDuration === '') durationMinutes = null;
    else {
      durationMinutes = Number(rawDuration);
      if (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 1440) {
        throw new ApiError(400, 'duration_minutes must be a whole number between 15 and 1440.', 'INVALID_DURATION');
      }
    }
  }
  let locationIds = existing?.locationIds || [];
  const rawLocations = body.location_ids ?? body.locationIds;
  if (rawLocations !== undefined) {
    if (!Array.isArray(rawLocations) || rawLocations.length > 50) {
      throw new ApiError(400, 'location_ids must be a list of at most 50 ids.', 'INVALID_LOCATIONS');
    }
    locationIds = [...new Set(rawLocations.map((id) => cleanId(id, 'location_id')))];
    for (const id of locationIds) {
      // eslint-disable-next-line no-await-in-loop
      await loadOrgChild('orgLocations', orgId, id, 'Location');
    }
  }
  return {
    name,
    description: pick('description', 'description', 3000),
    trade,
    category: pick('category', 'category', 80) || trade,
    priceKobo, durationMinutes, locationIds,
  };
}
async function listOrgServices(orgIdRaw, uid, query = {}) {
  const { orgId } = await requireOrg(orgIdRaw, uid, 'view');
  const snap = await fb.db.collection('orgServices').where('orgId', '==', orgId).limit(500).get();
  let rows = snap.docs.map((d) => orgServiceView(d.id, d.data()));
  if (query.include_archived !== 'true') rows = rows.filter((r) => r.status !== 'archived');
  if (query.trade) rows = rows.filter((r) => normalizeTrade(r.trade) === normalizeTrade(query.trade));
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return { org_id: orgId, services: rows };
}
async function createOrgService(orgIdRaw, uid, body = {}) {
  const { orgId } = await requireOrg(orgIdRaw, uid, 'manage_properties');
  const fields = await parseOrgServiceFields(orgId, body);
  const ref = fb.db.collection('orgServices')
    .doc(`svc_${crypto.randomBytes(8).toString('hex')}`);
  const data = {
    orgId, ...fields, active: body.active !== false, status: 'active',
    createdBy: uid, createdAt: nowTs(), updatedAt: nowTs(),
  };
  await ref.set(data);
  return orgServiceView(ref.id, { ...data, createdAt: new Date(), updatedAt: new Date() });
}
async function getOrgService(orgIdRaw, uid, serviceId) {
  const { orgId } = await requireOrg(orgIdRaw, uid, 'view');
  const { data } = await loadOrgChild('orgServices', orgId, serviceId, 'Service');
  return orgServiceView(cleanId(serviceId, 'service_id'), data);
}
async function updateOrgService(orgIdRaw, uid, serviceId, body = {}) {
  const { orgId } = await requireOrg(orgIdRaw, uid, 'manage_properties');
  const { ref, data } = await loadOrgChild('orgServices', orgId, serviceId, 'Service');
  const fields = await parseOrgServiceFields(orgId, body, data);
  const active = body.active === undefined ? data.active !== false : body.active === true;
  const status = body.status === undefined ? (data.status || 'active') : clean(body.status, 20);
  if (!['active', 'archived'].includes(status)) {
    throw new ApiError(400, 'status must be active or archived.', 'INVALID_STATUS');
  }
  await ref.update({ ...fields, active, status, updatedAt: nowTs() });
  return orgServiceView(ref.id, { ...data, ...fields, active, status, updatedAt: new Date() });
}
async function deleteOrgService(orgIdRaw, uid, serviceId) {
  const { orgId } = await requireOrg(orgIdRaw, uid, 'manage_properties');
  const { ref, data } = await loadOrgChild('orgServices', orgId, serviceId, 'Service');
  await ref.update({ status: 'archived', active: false, updatedAt: nowTs() });
  return { ...orgServiceView(ref.id, { ...data, status: 'archived', active: false }), archived: true };
}

/* ===================== Personal calendar ===================== */

async function requireArtisanProfile(uid) {
  const snap = await fb.db.collection('artisanProfiles').doc(uid).get();
  if (!snap.exists) {
    throw new ApiError(403, 'The work calendar is for artisan accounts. Register as an artisan first.', 'NOT_AN_ARTISAN');
  }
  return snap.data();
}
function expandDates(startDate, endDate) {
  const dates = [];
  let cursor = startDate;
  while (cursor <= endDate) {
    dates.push(cursor);
    if (dates.length > 92) {
      throw new ApiError(400, 'A holiday or block range cannot exceed 92 days.', 'BLOCK_RANGE_TOO_LONG');
    }
    cursor = Scheduling.addDaysToDateStr(cursor, 1);
  }
  return dates;
}
function parseBlockFields(body = {}, existing = null, kind) {
  const title = body.title !== undefined || body.name !== undefined
    ? clean(body.title ?? body.name, 120)
    : (existing?.title || (kind === 'holiday' ? 'Holiday' : 'Unavailable'));
  if (!title) throw new ApiError(400, 'title is required.', 'TITLE_REQUIRED');
  const startRaw = body.start_date ?? body.startDate ?? body.date ?? existing?.startDate;
  const endRaw = body.end_date ?? body.endDate ?? body.date ?? existing?.endDate ?? startRaw;
  if (!startRaw) throw new ApiError(400, 'start_date (or date) is required as YYYY-MM-DD.', 'START_DATE_REQUIRED');
  const startDate = Scheduling.parseDateStr(startRaw, 'start_date').str;
  const endDate = Scheduling.parseDateStr(endRaw, 'end_date').str;
  if (endDate < startDate) throw new ApiError(400, 'end_date must be on or after start_date.', 'INVALID_DATE_RANGE');
  const today = Scheduling.lagosDateStr(new Date());
  if (endDate < today) {
    throw new ApiError(400, 'This range is entirely in the past and cannot block future work.', 'BLOCK_IN_PAST');
  }
  expandDates(startDate, endDate); // length validation
  const startTime = body.start_time ?? body.startTime ?? existing?.startTime ?? null;
  const endTime = body.end_time ?? body.endTime ?? existing?.endTime ?? null;
  if (startTime) Scheduling.parseTimeStr(startTime, 'start_time');
  if (endTime) Scheduling.parseTimeStr(endTime, 'end_time');
  if (startTime && endTime && endTime <= startTime) {
    throw new ApiError(400, 'end_time must be after start_time.', 'INVALID_TIME_RANGE');
  }
  return {
    title, startDate, endDate,
    startTime: startTime || null, endTime: endTime || null,
    recurring: body.recurring === undefined ? existing?.recurring === true : body.recurring === true,
    note: body.note !== undefined || body.reason !== undefined
      ? clean(body.note ?? body.reason, 500)
      : (existing?.note || ''),
  };
}
function blockView(id, b = {}) {
  return {
    id, kind: b.kind,
    title: b.title || '', note: b.note || '',
    start_date: b.startDate, end_date: b.endDate,
    date: b.startDate === b.endDate ? b.startDate : null,
    start_time: b.startTime || null, end_time: b.endTime || null,
    recurring: b.recurring === true,
    days: b.startDate && b.endDate ? expandDates(b.startDate, b.endDate).length : null,
    created_at: toIso(b.createdAt), updated_at: toIso(b.updatedAt),
  };
}
/**
 * Mirror blocked dates onto privateArtisans.calendarBlockDates, which
 * Scheduling.checkArtisanSlot honours, so a holiday/block actually stops
 * matching for those days. Recomputed from all remaining blocks.
 */
async function syncCalendarBlocks(uid) {
  const snap = await fb.db.collection('calendarBlocks').where('uid', '==', uid).limit(200).get();
  const dates = new Set();
  for (const doc of snap.docs) {
    const b = doc.data();
    if (!b.startDate || !b.endDate) continue;
    for (const d of expandDates(b.startDate, b.endDate)) dates.add(d);
  }
  const sorted = [...dates].sort().slice(0, 366);
  await fb.db.collection('privateArtisans').doc(uid).set({
    uid, calendarBlockDates: sorted, updatedAt: nowTs(),
  }, { merge: true });
  return sorted;
}
async function listCalendarBlocks(uid, kind, query = {}) {
  await requireArtisanProfile(uid);
  const snap = await fb.db.collection('calendarBlocks').where('uid', '==', uid).limit(200).get();
  let rows = snap.docs
    .filter((d) => d.data().kind === kind)
    .map((d) => blockView(d.id, d.data()));
  if (query.from) rows = rows.filter((r) => r.end_date >= clean(query.from, 10));
  if (query.to) rows = rows.filter((r) => r.start_date <= clean(query.to, 10));
  rows.sort((a, b) => a.start_date.localeCompare(b.start_date));
  return rows;
}
async function createCalendarBlock(uid, kind, body = {}) {
  await requireArtisanProfile(uid);
  const fields = parseBlockFields(body, null, kind);
  const existing = await listCalendarBlocks(uid, kind);
  if (existing.length >= 100) {
    throw new ApiError(409, `You can save at most 100 ${kind === 'holiday' ? 'holidays' : 'block ranges'}. Delete one first.`, 'BLOCK_LIMIT');
  }
  const ref = fb.db.collection('calendarBlocks')
    .doc(`blk_${crypto.randomBytes(8).toString('hex')}`);
  const data = { uid, kind, ...fields, createdAt: nowTs(), updatedAt: nowTs() };
  await ref.set(data);
  const blockedDates = await syncCalendarBlocks(uid);
  return { ...blockView(ref.id, { ...data, createdAt: new Date(), updatedAt: new Date() }), blocked_dates: blockedDates };
}
async function loadOwnBlock(uid, kind, id) {
  const ref = fb.db.collection('calendarBlocks').doc(cleanId(id, 'block_id'));
  const snap = await ref.get();
  if (!snap.exists || snap.data().uid !== uid || snap.data().kind !== kind) {
    throw new ApiError(404, kind === 'holiday' ? 'Holiday not found.' : 'Block range not found.', 'BLOCK_NOT_FOUND');
  }
  return { ref, data: snap.data() };
}
async function updateCalendarBlock(uid, kind, id, body = {}) {
  await requireArtisanProfile(uid);
  const { ref, data } = await loadOwnBlock(uid, kind, id);
  const fields = parseBlockFields(body, data, kind);
  await ref.update({ ...fields, updatedAt: nowTs() });
  const blockedDates = await syncCalendarBlocks(uid);
  return { ...blockView(ref.id, { ...data, ...fields, updatedAt: new Date() }), blocked_dates: blockedDates };
}
async function deleteCalendarBlock(uid, kind, id) {
  await requireArtisanProfile(uid);
  const { ref } = await loadOwnBlock(uid, kind, id);
  await ref.delete();
  const blockedDates = await syncCalendarBlocks(uid);
  return { deleted: true, id: ref.id, blocked_dates: blockedDates };
}
async function holidays(uid, query = {}) {
  return {
    holidays: await listCalendarBlocks(uid, 'holiday', query),
    note: 'These are holidays you added yourself. Artiva does not publish an official '
      + 'public-holiday list here, so no dates are invented. Days you add block matching.',
  };
}

/* ===================== Wallet statement ===================== */

async function walletStatement(uid, query = {}) {
  const { WalletService } = require('./wallet');
  const { from, to } = query.from || query.to
    ? parseRange(query, { defaultDays: 30 })
    : { from: null, to: null };
  const [wallet, snap] = await Promise.all([
    WalletService.getWallet(uid),
    fb.db.collection('walletLedger').where('uid', '==', uid).limit(1000).get(),
  ]);
  let entries = snap.docs.map((d) => {
    const e = d.data();
    const at = toDate(e.createdAt);
    return {
      id: d.id, type: e.type || null,
      amount_kobo: Number(e.amountKobo || 0),
      signed_kobo: Number(e.signedKobo || 0),
      amount_naira: Number(e.amountKobo || 0) / 100,
      source: e.source || null, reason: e.reason || null,
      ref_type: e.refType || null, ref_id: e.refId || null,
      expires_at: toIso(e.expiresAt),
      created_at: toIso(e.createdAt),
      _at: at ? at.getTime() : 0,
    };
  });
  if (from) entries = entries.filter((e) => e._at >= from.getTime() && e._at <= to.getTime());
  entries.sort((a, b) => a._at - b._at);
  let running = 0;
  const rows = entries.map(({ _at, ...row }) => {
    running += row.signed_kobo;
    return { ...row, running_signed_kobo: running };
  });
  const credits = rows.filter((r) => r.signed_kobo > 0).reduce((s, r) => s + r.signed_kobo, 0);
  const debits = rows.filter((r) => r.signed_kobo < 0).reduce((s, r) => s + r.signed_kobo, 0);
  return {
    currency: 'NGN',
    period: {
      from: from ? from.toISOString() : null,
      to: to ? to.toISOString() : null,
    },
    balances: {
      available_kobo: wallet.available_kobo,
      withdrawable_kobo: wallet.withdrawable_kobo,
      spend_only_kobo: wallet.spend_only_kobo,
      reserved_kobo: wallet.reserved_kobo,
      next_expiry_at: wallet.next_expiry_at,
    },
    totals: {
      credits_kobo: credits,
      debits_kobo: debits,
      net_kobo: credits + debits,
      entry_count: rows.length,
    },
    entries: rows.reverse(),
    truncated: snap.size >= 1000,
    note: 'Statement entries come from your Artiva wallet ledger. Running totals cover '
      + 'the entries shown; if truncated is true, narrow the date range.',
  };
}

/* ===================== Payments history / details ===================== */

function paymentView(id, p = {}, uid) {
  const jobValueKobo = p.grossTotalKobo != null
    ? Number(p.grossTotalKobo)
    : Math.round(Number(p.amount || 0) * 100);
  return {
    id, reference: p.reference || id,
    job_id: p.jobId || null,
    role: p.clientId === uid ? 'client' : (p.artisanId === uid ? 'artisan' : null),
    client_id: p.clientId || null,
    artisan_id: p.artisanId || null,
    status: p.status || null,
    escrow_status: p.escrowStatus || null,
    currency: p.currency || 'NGN',
    amount_kobo: jobValueKobo,
    amount: jobValueKobo / 100,
    job_value: p.jobValue != null ? Number(p.jobValue) : null,
    platform_fee: p.platformFee != null ? Number(p.platformFee) : null,
    commission: p.commission != null ? Number(p.commission) : null,
    artisan_labour: p.artisanLabor != null ? Number(p.artisanLabor) : null,
    guarantee_levy_kobo: p.guaranteeLevyKobo ?? null,
    promo_code: p.promoCode || null,
    promo_discount_kobo: p.promoDiscountKobo ?? null,
    wallet_applied_kobo: p.walletAppliedKobo ?? null,
    cash_due_kobo: p.cashDueKobo ?? null,
    cash_paid_kobo: p.cashPaidKobo ?? null,
    funding_source: p.fundingSource || null,
    created_at: toIso(p.createdAt),
    updated_at: toIso(p.updatedAt),
    paid_at: toIso(p.paidAt),
    released_at: toIso(p.releasedAt),
    refunded_at: toIso(p.refundedAt),
  };
}
async function paymentsHistory(uid, query = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = clampLimit(query.limit, 20, 50);
  const [asClient, asArtisan] = await Promise.all([
    fb.db.collection('payments').where('clientId', '==', uid).limit(500).get(),
    fb.db.collection('payments').where('artisanId', '==', uid).limit(500).get(),
  ]);
  const byId = new Map();
  for (const doc of [...asClient.docs, ...asArtisan.docs]) {
    if (doc.data().status === 'superseded') continue;
    byId.set(doc.id, paymentView(doc.id, doc.data(), uid));
  }
  let rows = [...byId.values()];
  if (query.status) rows = rows.filter((r) => r.status === clean(query.status, 40));
  if (query.escrow_status) rows = rows.filter((r) => r.escrow_status === clean(query.escrow_status, 40));
  if (query.role) rows = rows.filter((r) => r.role === clean(query.role, 20));
  rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const total = rows.length;
  return {
    payments: rows.slice((page - 1) * limit, page * limit),
    pagination: { page, limit, total, total_pages: Math.max(1, Math.ceil(total / limit)) },
    truncated: asClient.size >= 500 || asArtisan.size >= 500,
  };
}
async function paymentDetails(uid, referenceRaw) {
  const reference = cleanId(referenceRaw, 'reference');
  const snap = await fb.db.collection('payments').doc(reference).get();
  if (!snap.exists) throw new ApiError(404, 'Payment not found.', 'PAYMENT_NOT_FOUND');
  const payment = snap.data();
  const participant = payment.clientId === uid || payment.artisanId === uid;
  let job = null;
  if (payment.jobId) {
    const jobSnap = await fb.db.collection('jobs').doc(payment.jobId).get();
    if (jobSnap.exists) {
      job = jobSnap.data();
      if (!participant && !(await Organizations.isOrgMemberOfJob(job, uid).catch(() => false))) {
        throw new ApiError(404, 'Payment not found.', 'PAYMENT_NOT_FOUND');
      }
    }
  }
  if (!participant && !job) throw new ApiError(404, 'Payment not found.', 'PAYMENT_NOT_FOUND');
  return {
    payment: paymentView(reference, payment, uid),
    job: job ? jobView(payment.jobId, job) : null,
    timeline: [
      { event: 'created', at: toIso(payment.createdAt) },
      ...(payment.paidAt ? [{ event: 'paid_held_in_escrow', at: toIso(payment.paidAt) }] : []),
      ...(payment.releasedAt ? [{ event: 'released', at: toIso(payment.releasedAt) }] : []),
      ...(payment.refundedAt ? [{ event: 'refunded', at: toIso(payment.refundedAt) }] : []),
    ].filter((e) => e.at),
  };
}

async function legalInfo(){return {version:process.env.APP_LEGAL_VERSION||'2027-01-01',country:'Nigeria',terms_summary:'Artiva connects clients and artisans. Accepted quotations are the agreed record. Payment is confirmed by the backend before work is treated as paid. Held funds are released or refunded under the job, dispute and guarantee rules shown in the app.',privacy_summary:'Phone number is used for sign-in and job safety. Private documents, exact addresses, messages and financial records are never shown on public pages. WhatsApp alerts are artisan only.',escrow_wording:'Held-funds wording needs owner and legal confirmation before it is described as escrow in marketing.'};}
async function paymentMethodPreference(uid,body={}){const method=clean(body.method||body.preference,40);if(!['card','wallet','bank_transfer'].includes(method))throw new ApiError(400,'Choose card, wallet or bank transfer.','INVALID_METHOD');await fb.db.collection('users').doc(uid).set({preferredPaymentMethod:method,preferredPaymentMethodAt:nowTs()},{merge:true});return {method,stored_card:false,note:'Preference only. No card is stored by Artiva.'};}
async function accountSetup(uid,body=null){const ref=fb.db.collection('users').doc(uid);if(body){const patch={};if(body.country){if(clean(body.country,40)!=='Nigeria')throw new ApiError(400,'Artiva is available in Nigeria only for now.','MARKET_UNAVAILABLE');patch.country='Nigeria';}if(body.market)patch.market=clean(body.market,40);if(body.biometric_preference!=null)patch.biometricPreference=!!body.biometric_preference;if(Object.keys(patch).length)await ref.set({...patch,updatedAt:nowTs()},{merge:true});}const snap=await ref.get();const u=snap.exists?snap.data():{};return {country:u.country||'Nigeria',market:u.market||'Nigeria',biometric_preference:!!u.biometricPreference,profile_complete:!!(u.first_name||u.name),location_set:!!(u.city||u.location?.city),phone_verified:!!u.phoneVerified};}
async function artisanRejectInvite(uid,inviteIdRaw,body={}){const inviteId=cleanId(inviteIdRaw,'invitation');const reason=clean(body.reason,500);if(!reason)throw new ApiError(400,'Give a reason for declining.','REASON_REQUIRED');const ref=fb.db.collection('quoteInvites').doc(inviteId);const snap=await ref.get();if(!snap.exists||snap.data().artisanId!==uid)throw new ApiError(404,'Invitation not found.','INVITE_NOT_FOUND');if(!['invited','pending','open'].includes(String(snap.data().status||'invited')))throw new ApiError(409,'This invitation can no longer be declined.','INVITE_CLOSED');await ref.set({status:'declined',declineReason:reason,declinedAt:nowTs(),updatedAt:nowTs()},{merge:true});return {id:inviteId,status:'declined'};}
async function artisanSubmitJob(uid,jobIdRaw,body={}){const jobId=cleanId(jobIdRaw,'job');const ref=fb.db.collection('jobs').doc(jobId);const snap=await ref.get();if(!snap.exists)throw new ApiError(404,'Job not found.','JOB_NOT_FOUND');const job=snap.data();if(job.artisanId!==uid&&job.assignedArtisanId!==uid)throw new ApiError(403,'Only the assigned artisan can submit this job.','PERMISSION_DENIED');if(['completed','cancelled','refunded'].includes(job.status))throw new ApiError(409,'This job is closed.','JOB_CLOSED');await ref.set({progress_status:'work_done',progressStatus:'work_done',workDoneAt:nowTs(),completionNote:clean(body.note,1000)||null,updatedAt:nowTs()},{merge:true});return {id:jobId,status:job.status,progress_status:'work_done',awaiting_client_confirmation:true,payouts_paused:true};}

module.exports = {
  discovery, recordRecentlyViewed,
  loyalty, loyaltyRules, LOYALTY_TIERS,
  aiAssistant, aiQuotationDraft, recommendationExplanation,
  featuredInfo, featuredEligibility, featuredThresholds,
  subscriptionPlans, subscriptions, cancelSubscription,
  teamCalendar, assignOrgJob,
  getOrgAvailability, setOrgAvailability,
  listOrgLocations, createOrgLocation, getOrgLocation, updateOrgLocation, deleteOrgLocation,
  listOrgServices, createOrgService, getOrgService, updateOrgService, deleteOrgService,
  holidays,
  listHolidays: (uid, query) => listCalendarBlocks(uid, 'holiday', query),
  createHoliday: (uid, body) => createCalendarBlock(uid, 'holiday', body),
  updateHoliday: (uid, id, body) => updateCalendarBlock(uid, 'holiday', id, body),
  deleteHoliday: (uid, id) => deleteCalendarBlock(uid, 'holiday', id),
  listBlockRanges: (uid, query) => listCalendarBlocks(uid, 'block_range', query),
  createBlockRange: (uid, body) => createCalendarBlock(uid, 'block_range', body),
  updateBlockRange: (uid, id, body) => updateCalendarBlock(uid, 'block_range', id, body),
  deleteBlockRange: (uid, id) => deleteCalendarBlock(uid, 'block_range', id),
  walletStatement, paymentsHistory, paymentDetails, matchingExplanation, legalInfo, paymentMethodPreference, accountSetup, artisanRejectInvite, artisanSubmitJob,
  // exported for tests
  haversineKm, coordsOf, parseLineItems, expandDates, paymentView,
};
