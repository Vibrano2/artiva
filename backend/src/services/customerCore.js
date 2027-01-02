const crypto = require('crypto');
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { jobView, publicArtisan, isListableArtisan, notify, requirePositiveAmount, toIso } = require('../utils/helpers');

/**
 * Customer core (Batch 7): profile setup, saved addresses, preferences,
 * recently viewed artisans, request edits, additional-work variations,
 * completion PIN and report-incomplete.
 *
 * Money rules: an approved variation is never a silent overwrite. The
 * accepted quote snapshot stays on the job; a variation approved before
 * payment adds to the locked total as its own recorded line, and a
 * variation on a job whose escrow is already held cannot be approved
 * until a separate top-up payment exists (fail closed, 409). Nothing
 * here charges a card or moves escrow except the completion-PIN confirm
 * route, which delegates to EscrowService after PIN verification.
 */

const now = () => fb.FieldValue.serverTimestamp();
const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const MAX_ADDRESSES = 10;
const MAX_RECENT = 20;
const PREFERRED_TIMES = ['flexible', 'morning', 'afternoon', 'evening'];
const INCOMPLETE_REASONS = ['not_started', 'partly_done', 'poor_quality', 'artisan_left', 'other'];
const PIN_TTL_MS = 24 * 60 * 60 * 1000;
const PIN_MAX_ATTEMPTS = 5;

async function loadJob(id) {
  const ref = fb.db.collection('jobs').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
  return { ref, job: snap.data() };
}

/* ---------------- Profile setup ---------------- */

/** Names only. Phone is the sign-in identity and role is server-derived;
 * neither can be changed here, whatever the body claims. */
async function updateProfile(uid, body = {}) {
  const first = clean(body.first_name ?? body.firstName, 60);
  const last = clean(body.last_name ?? body.lastName, 60);
  if (!first) throw new ApiError(400, 'first_name is required', 'FIRST_NAME_REQUIRED');
  await fb.db.collection('users').doc(uid).set(
    { first_name: first, last_name: last, updatedAt: now() }, { merge: true },
  );
  return { first_name: first, last_name: last };
}

/* ---------------- Saved addresses ---------------- */

function addressView(id, a = {}) {
  return {
    id, label: a.label || 'Home', address: a.address || '', area: a.area || '',
    city: a.city || '', access_notes: a.accessNotes || '',
    is_default: a.isDefault === true,
    created_at: toIso(a.createdAt), updated_at: toIso(a.updatedAt),
  };
}

function parseAddress(body = {}, existing = null) {
  const pick = (key, alt, max) => (body[key] !== undefined || body[alt] !== undefined
    ? clean(body[key] ?? body[alt], max)
    : (existing ? clean(existing[key === 'access_notes' ? 'accessNotes' : key], max) : ''));
  const out = {
    label: pick('label', 'label', 40) || 'Home',
    address: pick('address', 'address', 200),
    area: pick('area', 'area', 80),
    city: pick('city', 'city', 80),
    accessNotes: pick('access_notes', 'accessNotes', 300),
  };
  if (!out.address) throw new ApiError(400, 'address is required', 'ADDRESS_REQUIRED');
  if (!out.city) throw new ApiError(400, 'city is required', 'ADDRESS_CITY_REQUIRED');
  if (!out.area) throw new ApiError(400, 'area is required', 'ADDRESS_AREA_REQUIRED');
  return out;
}

async function listAddresses(uid) {
  const snap = await fb.db.collection('customerAddresses').where('uid', '==', uid).limit(50).get();
  const rows = snap.docs.map((d) => addressView(d.id, d.data()));
  rows.sort((a, b) => Number(b.is_default) - Number(a.is_default)
    || String(a.created_at || '').localeCompare(String(b.created_at || '')));
  return rows;
}

async function clearOtherDefaults(uid, keepId) {
  const snap = await fb.db.collection('customerAddresses').where('uid', '==', uid).limit(50).get();
  await Promise.all(snap.docs
    .filter((d) => d.id !== keepId && d.data().isDefault === true)
    .map((d) => d.ref.update({ isDefault: false, updatedAt: now() })));
}

async function createAddress(uid, body = {}) {
  const fields = parseAddress(body);
  const existing = await listAddresses(uid);
  if (existing.length >= MAX_ADDRESSES) {
    throw new ApiError(409, `You can save up to ${MAX_ADDRESSES} addresses. Delete one first.`, 'ADDRESS_LIMIT');
  }
  const isDefault = body.is_default === true || body.isDefault === true || existing.length === 0;
  const ref = fb.db.collection('customerAddresses').doc(`addr_${crypto.randomBytes(8).toString('hex')}`);
  const data = { uid, ...fields, isDefault, createdAt: now(), updatedAt: now() };
  await ref.set(data);
  if (isDefault) await clearOtherDefaults(uid, ref.id);
  return addressView(ref.id, { ...data, createdAt: new Date(), updatedAt: new Date() });
}

async function ownAddress(uid, id) {
  const ref = fb.db.collection('customerAddresses').doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().uid !== uid) {
    throw new ApiError(404, 'Address not found', 'ADDRESS_NOT_FOUND');
  }
  return { ref, data: snap.data() };
}

async function updateAddress(uid, id, body = {}) {
  const { ref, data } = await ownAddress(uid, id);
  const fields = parseAddress(body, data);
  const isDefault = body.is_default === true || body.isDefault === true ? true : data.isDefault === true;
  await ref.update({ ...fields, isDefault, updatedAt: now() });
  if (isDefault) await clearOtherDefaults(uid, id);
  return addressView(id, { ...data, ...fields, isDefault, updatedAt: new Date() });
}

async function deleteAddress(uid, id) {
  const { ref, data } = await ownAddress(uid, id);
  await ref.delete();
  if (data.isDefault === true) {
    const rest = await listAddresses(uid);
    if (rest.length) {
      await fb.db.collection('customerAddresses').doc(rest[0].id)
        .update({ isDefault: true, updatedAt: now() });
    }
  }
  return { deleted: true, id };
}

/* ---------------- Preferences ---------------- */

function preferencesView(p = {}) {
  return {
    preferred_trades: Array.isArray(p.preferredTrades) ? p.preferredTrades : [],
    preferred_time: PREFERRED_TIMES.includes(p.preferredTime) ? p.preferredTime : 'flexible',
    access_notes: p.accessNotes || '',
  };
}

async function getPreferences(uid) {
  const snap = await fb.db.collection('users').doc(uid).get();
  return preferencesView(snap.exists ? snap.data().customerPreferences || {} : {});
}

async function setPreferences(uid, body = {}) {
  const current = await getPreferences(uid);
  const next = { ...current };
  const trades = body.preferred_trades ?? body.preferredTrades;
  if (trades !== undefined) {
    if (!Array.isArray(trades)) throw new ApiError(400, 'preferred_trades must be a list', 'INVALID_PREFERENCES');
    next.preferred_trades = [...new Set(trades.map((x) => clean(x, 60)).filter(Boolean))].slice(0, 10);
  }
  const time = body.preferred_time ?? body.preferredTime;
  if (time !== undefined) {
    if (!PREFERRED_TIMES.includes(time)) {
      throw new ApiError(400, `preferred_time must be one of: ${PREFERRED_TIMES.join(', ')}`, 'INVALID_PREFERENCES');
    }
    next.preferred_time = time;
  }
  const notes = body.access_notes ?? body.accessNotes;
  if (notes !== undefined) next.access_notes = clean(notes, 300);
  await fb.db.collection('users').doc(uid).set({
    customerPreferences: {
      preferredTrades: next.preferred_trades,
      preferredTime: next.preferred_time,
      accessNotes: next.access_notes,
      updatedAt: now(),
    },
    updatedAt: now(),
  }, { merge: true });
  return next;
}

/* ---------------- Recently viewed ---------------- */

async function recordRecentlyViewed(uid, artisanId) {
  const id = clean(artisanId, 128);
  if (!id) throw new ApiError(400, 'artisan_id is required', 'ARTISAN_ID_REQUIRED');
  if (id === uid) throw new ApiError(400, 'You cannot add yourself to recently viewed.', 'SELF_VIEW');
  const snap = await fb.db.collection('artisanProfiles').doc(id).get();
  if (!snap.exists || !isListableArtisan(snap.data())) {
    throw new ApiError(404, 'Artisan profile not found', 'ARTISAN_NOT_FOUND');
  }
  await fb.db.collection('recentlyViewed').doc(`${uid}_${id}`)
    .set({ uid, artisanId: id, viewedAt: now() }, { merge: true });
  return { artisan_id: id, recorded: true };
}

async function listRecentlyViewed(uid) {
  const snap = await fb.db.collection('recentlyViewed').where('uid', '==', uid).limit(100).get();
  const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  rows.sort((a, b) => String(toIso(b.viewedAt) || '').localeCompare(String(toIso(a.viewedAt) || '')));
  const out = [];
  for (const row of rows.slice(0, MAX_RECENT)) {
    const profileSnap = await fb.db.collection('artisanProfiles').doc(row.artisanId).get();
    if (!profileSnap.exists || !isListableArtisan(profileSnap.data())) continue;
    out.push({ ...publicArtisan(row.artisanId, profileSnap.data()), viewed_at: toIso(row.viewedAt) });
  }
  return out;
}

async function clearRecentlyViewed(uid) {
  const snap = await fb.db.collection('recentlyViewed').where('uid', '==', uid).limit(200).get();
  await Promise.all(snap.docs.map((d) => d.ref.delete()));
  return { cleared: snap.docs.length };
}

/* ---------------- Request edit ---------------- */

/**
 * Owner edits a request before money moves. Budget can only change while
 * the job is open with no accepted quote and no active quotes priced
 * against the old budget; after matching, title/description/location can
 * change and the artisan is notified. Every edit is recorded in
 * editHistory: nothing is silently overwritten.
 */
async function editJob(jobId, uid, body = {}) {
  const { ref, job } = await loadJob(jobId);
  if (job.clientId !== uid) throw new ApiError(403, 'Only the client who posted this job can edit it.', 'PERMISSION_DENIED');
  if (!['open', 'matched'].includes(job.status)) {
    throw new ApiError(409, `Job is ${job.status}; it can no longer be edited.`, 'JOB_NOT_EDITABLE');
  }
  if ((job.escrowStatus || 'unfunded') !== 'unfunded') {
    throw new ApiError(409, 'Payment has started for this job; the request can no longer be edited.', 'JOB_LOCKED');
  }
  if (job.openDisputeId) throw new ApiError(409, 'This job is frozen by an open dispute.', 'DISPUTE_FROZEN');

  const update = {};
  const changed = [];
  if (body.title !== undefined) {
    const title = clean(body.title, 100);
    if (!title) throw new ApiError(400, 'title cannot be empty');
    if (title !== job.title) { update.title = title; changed.push('title'); }
  }
  if (body.description !== undefined) {
    const description = clean(body.description, 5000);
    if (!description) throw new ApiError(400, 'description cannot be empty');
    if (description !== job.description) { update.description = description; changed.push('description'); }
  }
  const rawLocation = body.location_details ?? body.location;
  if (rawLocation !== undefined) {
    if (!rawLocation || typeof rawLocation !== 'object' || Array.isArray(rawLocation)) {
      throw new ApiError(400, 'location must include city and area', 'LOCATION_REQUIRED');
    }
    const location = {
      address: clean(rawLocation.address, 200),
      area: clean(rawLocation.area, 80),
      city: clean(rawLocation.city, 80),
    };
    if (!location.city || !location.area) {
      throw new ApiError(400, 'location must include city and area', 'LOCATION_REQUIRED');
    }
    const before = job.location_details || job.location || {};
    if (JSON.stringify(location) !== JSON.stringify({
      address: before.address || '', area: before.area || '', city: before.city || '',
    })) {
      update.location = location; update.location_details = location; changed.push('location');
    }
  }
  if (body.budget !== undefined || body.job_value !== undefined) {
    const budget = requirePositiveAmount(body.budget ?? body.job_value, 'budget');
    if (budget > 100_000_000) throw new ApiError(400, 'budget exceeds the maximum supported job value');
    const current = Number(job.locked_job_value ?? job.budget ?? job.job_value);
    if (budget !== current) {
      if (job.status !== 'open' || job.acceptedQuoteId) {
        throw new ApiError(409, 'The agreed price is locked once an artisan is matched. Agree any change as additional work instead.', 'PRICE_LOCKED');
      }
      const quotesSnap = await fb.db.collection('quotes').where('jobId', '==', jobId).get();
      if (quotesSnap.docs.some((d) => d.data().status === 'active')) {
        throw new ApiError(409, 'Artisans have already quoted against this budget. Close the quote round before changing it.', 'BUDGET_HAS_QUOTES');
      }
      update.budget = budget; update.job_value = budget; changed.push('budget');
    }
  }
  if (!changed.length) return { job: jobView(jobId, job), changed: [] };

  const entry = { fields: changed, by: uid, at: new Date().toISOString() };
  await fb.db.runTransaction(async (tx) => {
    const freshSnap = await tx.get(ref);
    const fresh = freshSnap.data();
    if (fresh.clientId !== uid) throw new ApiError(403, 'Only the client who posted this job can edit it.', 'PERMISSION_DENIED');
    if (!['open', 'matched'].includes(fresh.status) || (fresh.escrowStatus || 'unfunded') !== 'unfunded') {
      throw new ApiError(409, 'Payment has started for this job; the request can no longer be edited.', 'JOB_LOCKED');
    }
    tx.update(ref, {
      ...update,
      editHistory: [...(Array.isArray(fresh.editHistory) ? fresh.editHistory : []), entry].slice(-20),
      lastEditedAt: now(), updatedAt: now(),
    });
  });
  if (job.artisanId) {
    await notify(job.artisanId, {
      type: 'job_edited',
      message: `The client updated the ${job.trade} job request (${changed.join(', ')}). Open the app to see the change.`,
      jobId, trade: job.trade,
    }).catch(() => {});
  }
  const after = (await ref.get()).data();
  return { job: jobView(jobId, after), changed };
}

/* ---------------- Additional work (variations) ---------------- */

function variationView(id, v = {}) {
  return {
    id, variation_id: id, job_id: v.jobId,
    title: v.title || '', description: v.description || '',
    amount_kobo: Number(v.amountKobo || 0),
    amount: Number(v.amountKobo || 0) / 100,
    status: v.status || 'pending',
    payment_status: v.paymentStatus || 'awaiting_approval',
    proposed_by: v.artisanId || null,
    response_note: v.responseNote || '',
    created_at: toIso(v.createdAt), responded_at: toIso(v.respondedAt),
  };
}

async function listVariations(jobId, uid) {
  const { job } = await loadJob(jobId);
  if (job.clientId !== uid && job.artisanId !== uid) {
    throw new ApiError(403, 'You are not a participant in this job.', 'PERMISSION_DENIED');
  }
  const snap = await fb.db.collection('jobVariations').where('jobId', '==', jobId).limit(100).get();
  const rows = snap.docs.map((d) => variationView(d.id, d.data()));
  rows.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  return rows;
}

async function proposeVariation(jobId, uid, body = {}) {
  const { job } = await loadJob(jobId);
  if (job.artisanId !== uid) {
    throw new ApiError(403, 'Only the assigned artisan can propose additional work.', 'PERMISSION_DENIED');
  }
  if (!['matched', 'in_progress'].includes(job.status)) {
    throw new ApiError(409, `Job is ${job.status}; additional work cannot be proposed.`, 'JOB_NOT_ACTIVE');
  }
  if (job.openDisputeId) throw new ApiError(409, 'This job is frozen by an open dispute.', 'DISPUTE_FROZEN');
  const title = clean(body.title, 120);
  const description = clean(body.description, 2000);
  if (!title) throw new ApiError(400, 'title is required', 'VARIATION_TITLE_REQUIRED');
  if (!description) throw new ApiError(400, 'description is required', 'VARIATION_DESCRIPTION_REQUIRED');
  const amount = requirePositiveAmount(body.amount, 'amount');
  if (amount > 100_000_000) throw new ApiError(400, 'amount exceeds the maximum supported job value');
  const held = !['unfunded', 'pending'].includes(job.escrowStatus || 'unfunded');
  const ref = fb.db.collection('jobVariations').doc(`var_${crypto.randomBytes(8).toString('hex')}`);
  const data = {
    jobId, clientId: job.clientId, artisanId: uid, title, description,
    amountKobo: Math.round(amount * 100), status: 'pending',
    paymentStatus: held ? 'awaiting_topup' : 'included_in_checkout_after_approval',
    createdAt: now(), updatedAt: now(),
  };
  await ref.set(data);
  await notify(job.clientId, {
    type: 'variation_proposed',
    message: `Additional work proposed for your ${job.trade} job: ${title}, ₦${amount.toLocaleString('en-NG')}. Approve or decline in the app. Nothing is charged unless you approve.`,
    jobId, trade: job.trade, amount,
  }).catch(() => {});
  return variationView(ref.id, { ...data, createdAt: new Date() });
}

async function respondVariation(jobId, variationId, uid, body = {}) {
  const { ref: jobRef, job } = await loadJob(jobId);
  if (job.clientId !== uid) {
    throw new ApiError(403, 'Only the client can approve or decline additional work.', 'PERMISSION_DENIED');
  }
  const ref = fb.db.collection('jobVariations').doc(variationId);
  const snap = await ref.get();
  if (!snap.exists || snap.data().jobId !== jobId) {
    throw new ApiError(404, 'Additional work request not found', 'VARIATION_NOT_FOUND');
  }
  const variation = snap.data();
  if (variation.status !== 'pending') {
    throw new ApiError(409, `This additional work request is already ${variation.status}.`, 'VARIATION_CLOSED');
  }
  const accept = body.accept === true;
  const note = clean(body.note, 500);
  if (!accept) {
    await ref.update({ status: 'rejected', paymentStatus: 'not_charged', responseNote: note, respondedAt: now(), updatedAt: now() });
    await notify(variation.artisanId, {
      type: 'variation_declined',
      message: `The client declined the additional work (${variation.title}) on the ${job.trade} job. The agreed price is unchanged.`,
      jobId, trade: job.trade,
    }).catch(() => {});
    return variationView(variationId, { ...variation, status: 'rejected', paymentStatus: 'not_charged', responseNote: note, respondedAt: new Date() });
  }
  // Fail closed once escrow is held: approving must never silently raise
  // the held amount or promise the artisan money the client has not paid.
  if (!['unfunded', 'pending'].includes(job.escrowStatus || 'unfunded')) {
    throw new ApiError(
      409,
      'Payment for this job is already held in escrow, so additional work needs a separate top-up payment before it can be approved. It has not been approved or charged.',
      'VARIATION_TOPUP_REQUIRED',
    );
  }
  if (job.openDisputeId) throw new ApiError(409, 'This job is frozen by an open dispute.', 'DISPUTE_FROZEN');
  await fb.db.runTransaction(async (tx) => {
    const [freshJobSnap, freshVarSnap] = await Promise.all([tx.get(jobRef), tx.get(ref)]);
    const freshJob = freshJobSnap.data(); const freshVar = freshVarSnap.data();
    if (freshVar.status !== 'pending') throw new ApiError(409, 'This additional work request is already closed.', 'VARIATION_CLOSED');
    if (!['unfunded', 'pending'].includes(freshJob.escrowStatus || 'unfunded')) {
      throw new ApiError(409, 'Payment for this job is already held in escrow, so additional work needs a separate top-up payment before it can be approved.', 'VARIATION_TOPUP_REQUIRED');
    }
    const currentKobo = Math.round(Number(freshJob.locked_job_value ?? freshJob.budget ?? freshJob.job_value) * 100);
    const nextKobo = currentKobo + Number(freshVar.amountKobo || 0);
    if (nextKobo > 100_000_000 * 100) throw new ApiError(400, 'amount exceeds the maximum supported job value');
    const next = nextKobo / 100;
    tx.update(jobRef, {
      budget: next, job_value: next, locked_job_value: next,
      ...(freshJob.orgId ? { budgetKobo: nextKobo } : {}),
      approvedVariationsKobo: Number(freshJob.approvedVariationsKobo || 0) + Number(freshVar.amountKobo || 0),
      variationHistory: [...(Array.isArray(freshJob.variationHistory) ? freshJob.variationHistory : []),
        { variation_id: variationId, amount_kobo: Number(freshVar.amountKobo || 0), approved_by: uid, at: new Date().toISOString() }].slice(-20),
      updatedAt: now(),
    });
    tx.update(ref, { status: 'approved', paymentStatus: 'included_in_checkout', responseNote: note, respondedAt: now(), updatedAt: now() });
  });
  await notify(variation.artisanId, {
    type: 'variation_approved',
    message: `The client approved the additional work (${variation.title}) on the ${job.trade} job. It is added to the amount to be held in escrow at checkout.`,
    jobId, trade: job.trade,
  }).catch(() => {});
  const after = (await ref.get()).data();
  return variationView(variationId, after);
}

/* ---------------- Completion PIN + report incomplete ---------------- */

const pinHash = (jobId, pin) => crypto.createHash('sha256').update(`${jobId}:${pin}`).digest('hex');

async function generateCompletionPin(jobId, uid) {
  const { ref, job } = await loadJob(jobId);
  if (job.clientId !== uid) {
    throw new ApiError(403, 'Only the client who booked this job can create a completion PIN.', 'PERMISSION_DENIED');
  }
  if (!['matched', 'in_progress'].includes(job.status)) {
    throw new ApiError(409, `Job is ${job.status}; a completion PIN is not needed.`, 'JOB_NOT_ACTIVE');
  }
  if (!['HELD', 'DISBURSED_PARTIAL'].includes(job.escrowStatus || '')) {
    throw new ApiError(409, 'Payment must be held in escrow before a completion PIN can be used.', 'ESCROW_NOT_HELD');
  }
  if (job.openDisputeId) throw new ApiError(409, 'This job is frozen by an open dispute.', 'DISPUTE_FROZEN');
  const pin = String(crypto.randomInt(100000, 1000000));
  const expiresAt = new Date(Date.now() + PIN_TTL_MS);
  await ref.update({
    completionPinHash: pinHash(jobId, pin),
    completionPinExpiresAt: expiresAt,
    completionPinAttempts: 0,
    completionPinCreatedAt: now(),
    updatedAt: now(),
  });
  // Plaintext goes only to the client, only in this response. It is never
  // stored, logged or included in jobView.
  return { pin, expires_at: expiresAt.toISOString() };
}

/** Verify and consume the PIN. The route then releases escrow through
 * EscrowService with viaCompletionPin, which re-checks this confirmation. */
async function confirmCompletionPin(jobId, uid, body = {}) {
  const { ref, job } = await loadJob(jobId);
  if (job.artisanId !== uid) throw new ApiError(403, 'Only the assigned artisan can confirm with the completion PIN.', 'PERMISSION_DENIED');
  if (!['matched', 'in_progress'].includes(job.status)) throw new ApiError(409, `Job is ${job.status}; completion cannot be confirmed.`, 'JOB_NOT_ACTIVE');
  const pin = clean(body.pin, 12);
  const outcome = await fb.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const fresh = snap.exists ? snap.data() : {};
    if (!fresh.completionPinHash) return { error: ['PIN_NOT_ACTIVE', 409, 'No completion PIN is active for this job. Ask the client to create one when the work is done.'] };
    const expires = fresh.completionPinExpiresAt?.toDate ? fresh.completionPinExpiresAt.toDate() : new Date(fresh.completionPinExpiresAt || 0);
    if (expires.getTime() < Date.now()) { tx.update(ref, { completionPinHash: null, updatedAt: now() }); return { error: ['PIN_EXPIRED', 409, 'This completion PIN has expired. Ask the client to create a new one.'] }; }
    const attempts = Number(fresh.completionPinAttempts || 0);
    if (attempts >= PIN_MAX_ATTEMPTS) return { error: ['PIN_LOCKED', 429, 'Too many wrong PIN attempts. Ask the client to create a new PIN.'] };
    const given = Buffer.from(pinHash(jobId, pin));
    const stored = Buffer.from(String(fresh.completionPinHash));
    const ok = /^\d{6}$/.test(pin) && given.length === stored.length && crypto.timingSafeEqual(given, stored);
    if (!ok) {
      const next = attempts + 1;
      tx.update(ref, { completionPinAttempts: next, ...(next >= PIN_MAX_ATTEMPTS ? { completionPinHash: null } : {}), updatedAt: now() });
      return { error: ['PIN_INCORRECT', 400, 'That PIN is not correct. Check it with the client and try again.'] };
    }
    tx.update(ref, { completionPinHash: null, completionPinAttempts: 0, completionPinConfirmedAt: now(), completionPinConfirmedBy: uid, updatedAt: now() });
    return { confirmed: true, client_id: fresh.clientId || job.clientId };
  });
  if (outcome.error) throw new ApiError(outcome.error[1], outcome.error[2], outcome.error[0]);
  return outcome;
}

async function reportIncomplete(jobId, uid, body = {}) {
  const { ref, job } = await loadJob(jobId);
  if (job.clientId !== uid) {
    throw new ApiError(403, 'Only the client who booked this job can report it incomplete.', 'PERMISSION_DENIED');
  }
  if (!['matched', 'in_progress'].includes(job.status)) {
    throw new ApiError(409, `Job is ${job.status}; it cannot be reported incomplete.`, 'JOB_NOT_ACTIVE');
  }
  const reason = clean(body.reason, 40).toLowerCase();
  if (!INCOMPLETE_REASONS.includes(reason)) {
    throw new ApiError(400, `reason must be one of: ${INCOMPLETE_REASONS.join(', ')}`, 'INVALID_REASON');
  }
  const detail = clean(body.detail ?? body.description, 1000);
  const report = { reason, detail, reportedBy: uid, status: 'open', at: new Date().toISOString() };
  await ref.update({
    incompleteReport: report,
    progressStatus: 'incomplete_reported', progress_status: 'incomplete_reported',
    updatedAt: now(),
  });
  if (job.artisanId) {
    await notify(job.artisanId, {
      type: 'job_incomplete_reported',
      message: `The client reported the ${job.trade} job incomplete (${reason.replace(/_/g, ' ')}). Payment stays held in escrow. Message the client in the app to agree the next step.`,
      jobId, trade: job.trade,
    }).catch(() => {});
  }
  return { incomplete_report: report, escrow_status: job.escrowStatus || 'unfunded' };
}

module.exports = {
  updateProfile,
  listAddresses, createAddress, updateAddress, deleteAddress,
  getPreferences, setPreferences, preferencesView,
  recordRecentlyViewed, listRecentlyViewed, clearRecentlyViewed,
  editJob,
  listVariations, proposeVariation, respondVariation, variationView,
  generateCompletionPin, confirmCompletionPin, reportIncomplete,
  INCOMPLETE_REASONS, PREFERRED_TIMES,
};
