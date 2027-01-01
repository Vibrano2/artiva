'use strict';
/**
 * Artisan own fixed-price services (docs/ARTISAN_SERVICES.md).
 *
 * Separate from the admin catalogue (catalogueServices): an artisan owns
 * their listings in artisanServices/{id}. Moderation decision: a service
 * starts as draft (pending artisan) or pending_review (verified artisan
 * submitting), and only becomes public after admin approval. Editing an
 * approved service's price/scope sends it back to pending_review, so the
 * public listing never silently changes terms. Deactivation is instant.
 *
 * Booking creates a job directly matched to the owning artisan at the
 * frozen price (snapshot on the job), then normal escrow checkout applies:
 * client pays price + ₦500 fee + guarantee levy when active; commission
 * 10% (7% Pro) is snapshotted by escrow at payment time as for every job.
 * No payment is taken at booking.
 */
const crypto = require('crypto');
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { jobView, publicArtisan, toIso, round2, notify, analytics } = require('../utils/helpers');
const { normalizeTrade } = require('./matching');
const Scheduling = require('./scheduling');
const Safety = require('./safety');
const ArtivaPro = require('./artivaPro');
const { GuaranteeService } = require('./guarantee');
const { sanitizeAttribution } = require('../utils/attribution');
const Batch8 = require('./batch8');

const nowTs = () => fb.FieldValue.serverTimestamp();
const PLATFORM_FEE_KOBO = 50_000;
const MIN_PRICE_KOBO = 50_000; // ₦500
const MAX_PRICE_KOBO = 10_000_000_000; // ₦100,000,000, same cap as jobs
const MAX_SERVICES_PER_ARTISAN = 20;
const STATUSES = ['draft', 'pending_review', 'approved', 'rejected', 'deactivated'];

const isDemo = (p) => Boolean(p && (p.isDemo === true || p.is_demo === true));
const isVerified = (p) => Boolean(p && !isDemo(p) && (p.isVerified || p.verified || p.is_verified));
const isPaused = (p) => Boolean(p && (p.accountPaused === true || p.account_paused === true));
const nairaOf = (kobo) => round2(Number(kobo || 0) / 100);

function slugify(value) {
  return String(value || '').toLowerCase().normalize('NFKD')
    .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 80);
}

function cleanList(raw, field, { maxItems = 30, maxLen = 300 } = {}) {
  if (raw === undefined || raw === null) return [];
  const list = Array.isArray(raw) ? raw : String(raw).split('\n');
  const cleaned = list.map((v) => String(v || '').trim().slice(0, maxLen)).filter(Boolean);
  if (cleaned.length > maxItems) throw new ApiError(400, `${field} can list at most ${maxItems} items`);
  return cleaned;
}

function parseKobo(body, koboField, nairaField, label) {
  const hasKobo = body[koboField] !== undefined && body[koboField] !== null && body[koboField] !== '';
  const hasNaira = body[nairaField] !== undefined && body[nairaField] !== null && body[nairaField] !== '';
  if (!hasKobo && !hasNaira) return null;
  let kobo = null;
  if (hasKobo) {
    kobo = Number(body[koboField]);
    if (!Number.isInteger(kobo)) throw new ApiError(400, `${koboField} must be a whole number of kobo`, 'INVALID_AMOUNT');
  }
  if (hasNaira) {
    const naira = Number(body[nairaField]);
    if (!Number.isFinite(naira)) throw new ApiError(400, `${nairaField} must be a number (naira)`, 'INVALID_AMOUNT');
    const fromNaira = Math.round(round2(naira) * 100);
    if (hasKobo && Math.abs(fromNaira - kobo) > 1) {
      throw new ApiError(400, `${nairaField} and ${koboField} do not match`, 'INVALID_AMOUNT');
    }
    if (!hasKobo) kobo = fromNaira;
  }
  if (Math.abs(kobo) > MAX_PRICE_KOBO) throw new ApiError(400, `${label} exceeds the maximum supported price`, 'INVALID_AMOUNT');
  return kobo;
}

function parseAddOns(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new ApiError(400, 'add_ons must be an array');
  if (raw.length > 20) throw new ApiError(400, 'add_ons can list at most 20 options');
  const seen = new Set();
  return raw.map((entry, index) => {
    const item = entry || {};
    const label = String(item.label || item.name || '').trim().slice(0, 120);
    if (!label) throw new ApiError(400, `add_ons[${index}].label is required`);
    const id = slugify(item.id || label);
    if (!id || seen.has(id)) throw new ApiError(400, `Duplicate or unusable add-on id: ${id || label}`);
    seen.add(id);
    const priceDeltaKobo = parseKobo(item, 'price_delta_kobo', 'price_delta', `add_ons[${index}] price delta`)
      ?? parseKobo(item, 'priceDeltaKobo', 'priceDelta', `add_ons[${index}] price delta`);
    if (priceDeltaKobo === null) {
      throw new ApiError(400, `add_ons[${index}].price_delta_kobo (or price_delta naira) is required`, 'INVALID_AMOUNT');
    }
    if (priceDeltaKobo < 0) throw new ApiError(400, `add_ons[${index}] price delta cannot be negative`, 'INVALID_AMOUNT');
    let durationDeltaMinutes = item.duration_delta_minutes ?? item.durationDeltaMinutes ?? null;
    if (durationDeltaMinutes !== null && durationDeltaMinutes !== '') {
      durationDeltaMinutes = Number(durationDeltaMinutes);
      if (!Number.isInteger(durationDeltaMinutes) || durationDeltaMinutes < -720 || durationDeltaMinutes > 720) {
        throw new ApiError(400, `add_ons[${index}].duration_delta_minutes must be a whole number between -720 and 720`);
      }
    } else durationDeltaMinutes = null;
    return {
      id, label,
      description: String(item.description || '').trim().slice(0, 500),
      priceDeltaKobo, durationDeltaMinutes,
      allowQuantity: item.allow_quantity !== false && item.allowQuantity !== false,
    };
  });
}

/** Parse create/update fields. Trade is forced to the artisan's own trade. */
function parseFields(body = {}, existing = null, profile = {}) {
  const pick = (camel, snake) => (body[camel] !== undefined ? body[camel] : body[snake]);
  const title = body.title !== undefined ? String(body.title || '').trim().slice(0, 140) : (existing?.title || '');
  if (!title) throw new ApiError(400, 'title is required');
  const trade = String(profile.trade || existing?.trade || '').trim();
  if (!trade) throw new ApiError(400, 'Your artisan profile has no trade yet.');
  const requestedTrade = body.trade !== undefined ? String(body.trade || '').trim() : '';
  if (requestedTrade && normalizeTrade(requestedTrade) !== normalizeTrade(trade)) {
    throw new ApiError(400, `Services must be in your registered trade (${trade}). Request a trade change first if it is wrong.`, 'TRADE_MISMATCH');
  }
  const category = body.category !== undefined
    ? String(body.category || '').trim().slice(0, 80) : (existing?.category || trade);
  const description = body.description !== undefined
    ? String(body.description || '').trim().slice(0, 3000) : (existing?.description || '');
  const inclusions = body.inclusions !== undefined ? cleanList(body.inclusions, 'inclusions') : (existing?.inclusions || []);
  const exclusions = body.exclusions !== undefined ? cleanList(body.exclusions, 'exclusions') : (existing?.exclusions || []);
  let basePriceKobo = parseKobo(body, 'base_price_kobo', 'base_price', 'base price')
    ?? parseKobo(body, 'basePriceKobo', 'basePrice', 'base price');
  if (basePriceKobo === null) basePriceKobo = existing?.basePriceKobo ?? null;
  if (basePriceKobo === null) throw new ApiError(400, 'base_price_kobo (or base_price naira) is required', 'INVALID_AMOUNT');
  if (basePriceKobo < MIN_PRICE_KOBO) {
    throw new ApiError(400, `Base price must be at least ₦${(MIN_PRICE_KOBO / 100).toLocaleString('en-NG')}`, 'INVALID_AMOUNT');
  }
  let durationMinutes = pick('durationMinutes', 'duration_minutes');
  if (durationMinutes === undefined) durationMinutes = existing?.durationMinutes ?? 120;
  durationMinutes = Number(durationMinutes);
  if (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 1440) {
    throw new ApiError(400, 'duration_minutes must be a whole number between 15 and 1440');
  }
  const citiesRaw = pick('citiesServed', 'cities_served') ?? pick('cities', 'cities');
  const citiesServed = citiesRaw !== undefined
    ? cleanList(citiesRaw, 'cities_served', { maxItems: 30, maxLen: 80 }) : (existing?.citiesServed || []);
  if (!citiesServed.length) {
    throw new ApiError(400, 'cities_served is required: list the cities you serve. Location is never assigned automatically.', 'CITY_REQUIRED');
  }
  const areasRaw = pick('areasServed', 'areas_served') ?? pick('areas', 'areas');
  const areasServed = areasRaw !== undefined
    ? cleanList(areasRaw, 'areas_served', { maxItems: 50, maxLen: 80 }) : (existing?.areasServed || []);
  const addOnsRaw = pick('addOns', 'add_ons');
  const addOns = addOnsRaw !== undefined ? parseAddOns(addOnsRaw) : (existing?.addOns || []);
  return {
    title, trade, category: category || trade, description, inclusions, exclusions,
    basePriceKobo, durationMinutes, citiesServed, areasServed, addOns,
  };
}

function serviceView(id, s = {}, { owner = false, admin = false, artisan = null } = {}) {
  return {
    id, service_id: id,
    artisan_id: s.artisanId || null,
    title: s.title || '', trade: s.trade || '', category: s.category || s.trade || '',
    description: s.description || '',
    inclusions: Array.isArray(s.inclusions) ? s.inclusions : [],
    exclusions: Array.isArray(s.exclusions) ? s.exclusions : [],
    base_price_kobo: Number(s.basePriceKobo || 0),
    base_price: nairaOf(s.basePriceKobo),
    duration_minutes: Number(s.durationMinutes || 120),
    cities_served: Array.isArray(s.citiesServed) ? s.citiesServed : [],
    areas_served: Array.isArray(s.areasServed) ? s.areasServed : [],
    add_ons: (Array.isArray(s.addOns) ? s.addOns : []).map((a) => ({
      id: a.id, label: a.label, description: a.description || '',
      price_delta_kobo: Number(a.priceDeltaKobo || 0), price_delta: nairaOf(a.priceDeltaKobo),
      duration_delta_minutes: a.durationDeltaMinutes ?? null,
      allow_quantity: a.allowQuantity !== false,
    })),
    media: Batch8.serviceMediaView(id, s.media, { owner, admin }),
    status: s.status || 'draft',
    active: s.status === 'approved',
    is_demo: false, is_example: false,
    ...(artisan ? { artisan } : {}),
    ...((owner || admin) ? {
      rejection_reason: s.rejectionReason || null,
      submitted_at: toIso(s.submittedAt), reviewed_at: toIso(s.reviewedAt),
      created_at: toIso(s.createdAt), updated_at: toIso(s.updatedAt),
    } : {}),
    ...(admin ? { reviewed_by: s.reviewedBy || null } : {}),
  };
}

async function loadProfile(uid) {
  const snap = await fb.db.collection('artisanProfiles').doc(uid).get();
  if (!snap.exists) throw new ApiError(404, 'Artisan profile not found. Register as an artisan first.', 'ARTISAN_NOT_FOUND');
  return snap.data();
}

async function loadService(id) {
  const clean = String(id || '').trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(clean)) throw new ApiError(404, 'Service not found', 'SERVICE_NOT_FOUND');
  const ref = fb.db.collection('artisanServices').doc(clean);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Service not found', 'SERVICE_NOT_FOUND');
  return { ref, id: clean, service: snap.data() };
}

function assertCanPublish(profile) {
  if (isDemo(profile)) throw new ApiError(403, 'Demo listings cannot publish services as real.', 'DEMO_NOT_ALLOWED');
  if (profile.suspended === true) throw new ApiError(403, 'Your account is suspended. Contact Artiva support.', 'ACCOUNT_SUSPENDED');
  if (!isVerified(profile)) {
    throw new ApiError(403, 'Only verified artisans can submit a service for approval. You can save a draft meanwhile.', 'ARTISAN_NOT_VERIFIED');
  }
}

async function createService(uid, body = {}) {
  const profile = await loadProfile(uid);
  if (isDemo(profile)) throw new ApiError(403, 'Demo listings cannot create services as real.', 'DEMO_NOT_ALLOWED');
  if (profile.suspended === true) throw new ApiError(403, 'Your account is suspended. Contact Artiva support.', 'ACCOUNT_SUSPENDED');
  const mine = await fb.db.collection('artisanServices').where('artisanId', '==', uid).limit(MAX_SERVICES_PER_ARTISAN + 1).get();
  if (mine.size >= MAX_SERVICES_PER_ARTISAN) {
    throw new ApiError(409, `You can have at most ${MAX_SERVICES_PER_ARTISAN} services. Deactivate one first.`, 'SERVICE_LIMIT');
  }
  const fields = parseFields(body, null, profile);
  const submit = body.submit === true || body.status === 'pending_review';
  if (submit) assertCanPublish(profile);
  const id = `${slugify(fields.title) || 'service'}-${crypto.randomBytes(6).toString('hex')}`;
  const mediaIds = Batch8.parseMediaIds(body) || [];
  const media = mediaIds.length ? await Batch8.claimServiceMedia(uid, id, mediaIds, []) : [];
  const doc = {
    ...fields, media, artisanId: uid,
    status: submit ? 'pending_review' : 'draft',
    rejectionReason: null, reviewedBy: null, reviewedAt: null,
    submittedAt: submit ? nowTs() : null,
    createdAt: nowTs(), updatedAt: nowTs(),
  };
  try {
    await fb.db.collection('artisanServices').doc(id).set(doc);
  } catch (err) {
    await Batch8.releaseServiceMedia(media).catch(() => {});
    throw err;
  }
  Logger.info(`Artisan service created: ${id} by ${uid} (${doc.status})`);
  return serviceView(id, { ...doc, createdAt: new Date(), updatedAt: new Date() }, { owner: true });
}

async function listMine(uid) {
  await loadProfile(uid);
  const snap = await fb.db.collection('artisanServices').where('artisanId', '==', uid).limit(100).get();
  const services = snap.docs.map((d) => serviceView(d.id, d.data(), { owner: true }));
  services.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  return { services, total: services.length };
}

async function updateService(uid, id, body = {}) {
  const profile = await loadProfile(uid);
  const { ref, service } = await loadService(id);
  if (service.artisanId !== uid) throw new ApiError(403, 'You can only edit your own services.', 'PERMISSION_DENIED');
  const fields = parseFields(body, service, profile);
  const submit = body.submit === true || body.status === 'pending_review';
  if (submit) assertCanPublish(profile);
  // Any edit to an approved/rejected listing goes back through review when
  // submitted, or to draft when saved without submitting. It never stays
  // public with changed terms.
  const status = submit ? 'pending_review' : 'draft';
  const mediaIds = Batch8.parseMediaIds(body);
  const media = mediaIds === null
    ? (Array.isArray(service.media) ? service.media : [])
    : await Batch8.claimServiceMedia(uid, id, mediaIds, service.media || []);
  const update = {
    ...fields, media, status, updatedAt: nowTs(),
    ...(submit ? { submittedAt: nowTs(), rejectionReason: null } : {}),
  };
  await ref.update(update);
  if (mediaIds !== null) {
    await Batch8.releaseServiceMedia(service.media || [], new Set(media.map((m) => m.id))).catch(() => {});
  }
  const { service: updated } = await loadService(id);
  return serviceView(id, updated, { owner: true });
}

async function submitService(uid, id) {
  const profile = await loadProfile(uid);
  assertCanPublish(profile);
  const { ref, service } = await loadService(id);
  if (service.artisanId !== uid) throw new ApiError(403, 'You can only submit your own services.', 'PERMISSION_DENIED');
  if (!['draft', 'rejected', 'deactivated'].includes(service.status)) {
    throw new ApiError(409, `This service is ${service.status} and cannot be submitted again.`, 'SERVICE_STATE');
  }
  await ref.update({ status: 'pending_review', submittedAt: nowTs(), rejectionReason: null, updatedAt: nowTs() });
  const { service: updated } = await loadService(id);
  return serviceView(id, updated, { owner: true });
}

async function deactivateService(uid, id) {
  const { ref, service } = await loadService(id);
  if (service.artisanId !== uid) throw new ApiError(403, 'You can only deactivate your own services.', 'PERMISSION_DENIED');
  if (service.status === 'deactivated') return serviceView(id, service, { owner: true }); // idempotent
  await ref.update({ status: 'deactivated', updatedAt: nowTs() });
  const { service: updated } = await loadService(id);
  return serviceView(id, updated, { owner: true });
}

async function artisanPublic(uid) {
  const snap = await fb.db.collection('artisanProfiles').doc(uid).get();
  return snap.exists ? { profile: snap.data(), view: publicArtisan(uid, snap.data()) } : { profile: null, view: null };
}

function isPubliclyBookable(service, profile) {
  return service.status === 'approved' && profile && isVerified(profile)
    && profile.suspended !== true && !isPaused(profile);
}

async function listPublic({ trade, city, search, limit, offset } = {}) {
  const snap = await fb.db.collection('artisanServices').where('status', '==', 'approved').limit(500).get();
  let rows = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  if (trade) rows = rows.filter((r) => normalizeTrade(r.data.trade) === normalizeTrade(trade));
  if (city) {
    const wanted = String(city).trim().toLowerCase();
    rows = rows.filter((r) => (r.data.citiesServed || []).some((c) => String(c).toLowerCase() === wanted));
  }
  if (search) {
    const q = String(search).trim().toLowerCase();
    rows = rows.filter((r) => [r.data.title, r.data.description, r.data.trade, r.data.category]
      .some((v) => String(v || '').toLowerCase().includes(q)));
  }
  const artisanIds = [...new Set(rows.map((r) => r.data.artisanId).filter(Boolean))];
  const profiles = new Map();
  await Promise.all(artisanIds.map(async (uid) => {
    const { profile, view } = await artisanPublic(uid);
    profiles.set(uid, { profile, view });
  }));
  rows = rows.filter((r) => isPubliclyBookable(r.data, profiles.get(r.data.artisanId)?.profile));
  const total = rows.length;
  const off = Math.max(Number(offset) || 0, 0);
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 100);
  return {
    services: rows.slice(off, off + lim).map((r) => serviceView(r.id, r.data, {
      artisan: profiles.get(r.data.artisanId)?.view || null,
    })),
    total,
  };
}

async function getService(id, viewerUid = null, { admin = false } = {}) {
  const { service } = await loadService(id);
  const owner = viewerUid && service.artisanId === viewerUid;
  const { profile, view } = await artisanPublic(service.artisanId);
  if (!owner && !admin && !isPubliclyBookable(service, profile)) {
    throw new ApiError(404, 'Service not found', 'SERVICE_NOT_FOUND');
  }
  return serviceView(id, service, { owner: Boolean(owner), admin, artisan: view });
}

/* ---------------- Admin moderation ---------------- */

async function adminQueue({ status } = {}) {
  const wanted = status && STATUSES.includes(status) ? status : 'pending_review';
  const snap = await fb.db.collection('artisanServices').where('status', '==', wanted).limit(200).get();
  const rows = [];
  for (const doc of snap.docs) {
    const { view } = await artisanPublic(doc.data().artisanId);
    rows.push(serviceView(doc.id, doc.data(), { admin: true, artisan: view }));
  }
  rows.sort((a, b) => String(a.submitted_at || a.created_at || '').localeCompare(String(b.submitted_at || b.created_at || '')));
  return { services: rows, total: rows.length, status: wanted };
}

async function adminReview(id, adminUid, { approve, reason } = {}) {
  const { ref, service } = await loadService(id);
  if (service.status !== 'pending_review') {
    throw new ApiError(409, `This service is ${service.status}, not awaiting review.`, 'SERVICE_STATE');
  }
  const cleanReason = String(reason || '').trim().slice(0, 1000);
  if (!approve && !cleanReason) throw new ApiError(400, 'A rejection reason is required so the artisan knows what to fix.');
  if (approve) {
    const profile = await loadProfile(service.artisanId);
    assertCanPublish(profile); // verification may have changed since submit
  }
  await ref.update({
    status: approve ? 'approved' : 'rejected',
    rejectionReason: approve ? null : cleanReason,
    reviewedBy: adminUid || null, reviewedAt: nowTs(), updatedAt: nowTs(),
  });
  await fb.db.collection('adminAuditLog').add({
    actorUid: adminUid || null, action: approve ? 'artisan_service_approved' : 'artisan_service_rejected',
    serviceId: id, artisanId: service.artisanId, reason: cleanReason || null, createdAt: nowTs(),
  }).catch(() => {});
  await notify(service.artisanId, {
    type: approve ? 'artisan_service_approved' : 'artisan_service_rejected',
    message: approve
      ? `Your service "${service.title}" was approved and is now public.`
      : `Your service "${service.title}" was not approved: ${cleanReason}`,
    trade: service.trade,
  }).catch(() => {});
  const { service: updated } = await loadService(id);
  return serviceView(id, updated, { admin: true });
}

/* ---------------- Booking ---------------- */

function parseSelectedAddOns(service, raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 20) throw new ApiError(400, 'selected_add_ons must be an array (max 20)');
  const byId = new Map((service.addOns || []).map((a) => [a.id, a]));
  const merged = new Map();
  for (const entry of raw) {
    const item = typeof entry === 'string' ? { id: entry } : (entry || {});
    const addOn = byId.get(slugify(item.id || item.add_on_id || ''));
    if (!addOn) throw new ApiError(400, `Unknown add-on for this service: ${item.id || '(missing id)'}`);
    const quantity = item.quantity === undefined ? 1 : Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      throw new ApiError(400, `quantity for add-on "${addOn.label}" must be a whole number between 1 and 20`);
    }
    if (addOn.allowQuantity === false && quantity !== 1) {
      throw new ApiError(400, `Add-on "${addOn.label}" can only be selected once`);
    }
    const prev = merged.get(addOn.id);
    const totalQty = (prev?.quantity || 0) + quantity;
    if (totalQty > 20 || (addOn.allowQuantity === false && totalQty > 1)) {
      throw new ApiError(400, `Quantity for add-on "${addOn.label}" is too high`);
    }
    merged.set(addOn.id, { addOn, quantity: totalQty });
  }
  return [...merged.values()].map(({ addOn, quantity }) => ({
    id: addOn.id, label: addOn.label, quantity,
    priceDeltaKobo: Number(addOn.priceDeltaKobo || 0),
    lineTotalKobo: Number(addOn.priceDeltaKobo || 0) * quantity,
    durationDeltaMinutes: addOn.durationDeltaMinutes ?? null,
  }));
}

async function bookService(id, uid, body = {}, nowDate = new Date()) {
  await Safety.assertNotSuspended(uid);
  const { service } = await loadService(id);
  const artisanId = service.artisanId;
  if (artisanId === uid) throw new ApiError(403, 'You cannot book your own service.', 'OWN_SERVICE');
  const { profile, view: artisanView } = await artisanPublic(artisanId);
  if (!isPubliclyBookable(service, profile)) {
    throw new ApiError(404, 'This service is not available for booking.', 'SERVICE_NOT_AVAILABLE');
  }
  if (await Safety.isBlockedPair(uid, artisanId)) {
    throw new ApiError(403, 'You cannot book this artisan because one of you has blocked the other.', 'BLOCKED');
  }
  if ((profile.is_available ?? profile.available) !== true) {
    throw new ApiError(409, 'This artisan is not available right now. Try again later or post an open job.', 'ARTISAN_UNAVAILABLE');
  }
  const selectedAddOns = parseSelectedAddOns(service, body.selected_add_ons ?? body.selectedAddOns);
  const addOnsTotalKobo = selectedAddOns.reduce((sum, a) => sum + a.lineTotalKobo, 0);
  const totalPriceKobo = Number(service.basePriceKobo) + addOnsTotalKobo;
  if (totalPriceKobo < MIN_PRICE_KOBO || totalPriceKobo > MAX_PRICE_KOBO) {
    throw new ApiError(400, 'The selected options bring the total outside the supported job value.', 'INVALID_AMOUNT');
  }
  const location = body.location_details ?? body.location ?? null;
  const locationText = !location ? '' : (typeof location === 'string' ? location
    : [location.address, location.area, location.city].filter(Boolean).join(' '));
  if (!String(locationText).trim()) throw new ApiError(400, 'location (address/area) is required so the artisan can find you');
  const city = String(body.city || (location && typeof location === 'object' ? location.city : '') || '').trim().slice(0, 80);
  const cities = Array.isArray(service.citiesServed) ? service.citiesServed : [];
  if (!city) throw new ApiError(400, `Please include your city, this service is offered in: ${cities.join(', ')}.`, 'CITY_REQUIRED', { cities_served: cities });
  if (!cities.some((c) => String(c).toLowerCase() === city.toLowerCase())) {
    throw new ApiError(400, `This service is not offered in ${city} yet. Offered in: ${cities.join(', ')}.`, 'CITY_NOT_SERVED', { cities_served: cities });
  }
  const durationMinutes = Math.min(1440, Math.max(15,
    Number(service.durationMinutes || 120)
    + selectedAddOns.reduce((sum, a) => sum + (Number(a.durationDeltaMinutes) || 0) * a.quantity, 0)));
  const schedule = Scheduling.parseSchedule({ ...body, duration_minutes: durationMinutes }, { now: nowDate });
  if (schedule.scheduledFor) {
    await Scheduling.assertArtisanSlot(artisanId, schedule.scheduledFor, durationMinutes);
  }
  const notes = String(body.notes ?? body.description ?? '').trim().slice(0, 2000);
  const photos = (Array.isArray(body.photos) ? body.photos : [])
    .filter((p) => typeof p === 'string' && p.startsWith('https://')).slice(0, 10);
  const price = nairaOf(totalPriceKobo);
  const levy = GuaranteeService.snapshotFor(totalPriceKobo);
  const commissionPercent = ArtivaPro.profileProEntitled(profile) ? 7 : 10;
  const snapshot = {
    serviceId: id, artisanId, title: service.title, trade: service.trade,
    category: service.category || service.trade,
    basePriceKobo: Number(service.basePriceKobo), addOns: selectedAddOns,
    addOnsTotalKobo, totalPriceKobo, totalPrice: price, durationMinutes,
    inclusions: service.inclusions || [], exclusions: service.exclusions || [],
    media: Batch8.serviceMediaView(id, service.media),
    citiesServed: cities, bookedAt: nowDate.toISOString(),
    commissionPercent,
  };
  const newJob = {
    clientId: uid, client_id: uid, artisanId, artisan_id: artisanId,
    trade: service.trade, trade_needed: service.trade, title: service.title,
    description: notes
      ? `${service.title} (artisan fixed-price service booking). Client notes: ${notes}`
      : `${service.title} (artisan fixed-price service booking).`,
    location, location_details: location,
    urgency: schedule.scheduledFor ? 'Scheduled' : 'Today',
    scheduledFor: schedule.scheduledFor, scheduled_for: schedule.scheduledFor,
    scheduledLocal: schedule.scheduledLocal, durationMinutes,
    budget: price, job_value: price, locked_job_value: price, photos,
    status: 'matched', mode: 'artisan_service',
    artisanServiceId: id, artisanServiceSnapshot: snapshot, artisanServiceCity: city,
    catalogueStatus: null, quoteStatus: null, quoteDeadline: null, quote_deadline: null,
    quoteInviteLimit: null, quoteExtended: false, acceptedQuoteId: null,
    escrowStatus: 'unfunded', escrow_status: 'unfunded',
    tracking_state: 'awaiting_departure', artisanAcceptedAt: nowTs(),
    source: 'artisan_service', attribution: sanitizeAttribution(body),
    createdAt: nowTs(), updatedAt: nowTs(),
  };
  const docRef = await fb.db.collection('jobs').add(newJob);
  await fb.db.collection('matches').doc(`${docRef.id}_${artisanId}`).set({
    matchId: `${docRef.id}_${artisanId}`, jobId: docRef.id, clientId: uid, artisanId,
    status: 'accepted', score: null, artisanServiceId: id, agreedPrice: price,
    createdAt: nowTs(), updatedAt: nowTs(),
  }, { merge: true });
  await analytics('artisan_service_booked', uid, { jobId: docRef.id, serviceId: id, totalPriceKobo });
  await notify(artisanId, {
    type: 'artisan_service_booked',
    message: `New booking for your service "${service.title}" at ₦${price.toLocaleString('en-NG')}. The client pays through Artiva escrow to confirm.`,
    jobId: docRef.id, amount: price, trade: service.trade,
  }).catch(() => {});
  Logger.info(`Artisan service booking ${docRef.id}: ${id} ₦${price} artisan ${artisanId}`);
  return {
    job: jobView(docRef.id, newJob),
    artisan: artisanView,
    price_breakdown: {
      base_price_kobo: snapshot.basePriceKobo,
      add_ons_kobo: addOnsTotalKobo,
      total_price_kobo: totalPriceKobo,
      platform_fee_kobo: PLATFORM_FEE_KOBO,
      guarantee_levy_kobo: levy.guaranteeLevyKobo,
      guarantee_levy_percent: levy.guaranteeLevyPercent,
      total_with_fee_kobo: totalPriceKobo + PLATFORM_FEE_KOBO + levy.guaranteeLevyKobo,
      commission_percent: commissionPercent,
    },
  };
}

async function serviceMediaEntry(id, index, viewerUid = null, { admin = false, signed = false } = {}) {
  const { service } = await loadService(id);
  const owner = viewerUid && service.artisanId === viewerUid;
  if (!signed && !owner && !admin) {
    const { profile } = await artisanPublic(service.artisanId);
    if (!isPubliclyBookable(service, profile)) {
      throw new ApiError(404, 'Service not found', 'SERVICE_NOT_FOUND');
    }
  }
  const entry = (Array.isArray(service.media) ? service.media : [])[Number(index)];
  if (!entry || !/^uploads\/service-media\//.test(String(entry.path || ''))) {
    throw new ApiError(404, 'Service photo not found', 'MEDIA_NOT_FOUND');
  }
  return entry.path;
}

module.exports = {
  serviceMediaEntry,
  STATUSES, MAX_SERVICES_PER_ARTISAN, PLATFORM_FEE_KOBO,
  parseFields, serviceView, createService, listMine, updateService,
  submitService, deactivateService, listPublic, getService,
  adminQueue, adminReview, bookService, isPaused, isVerified, isDemo,
};
