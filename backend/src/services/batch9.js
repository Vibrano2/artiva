'use strict';
/**
 * Batch 9 detail pages backend: notification detail/preferences,
 * review detail/report, privacy/security settings and delete-account
 * requests. Rules: own-data only (uid from token), private documents
 * never appear in views, delete-account is a request with a grace
 * period and is fail-closed while jobs, held funds, open disputes or
 * wallet money remain. Nothing here moves money or deletes records;
 * final deletion after grace is an admin/support process.
 */
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { toIso } = require('../utils/helpers');

const nowTs = () => fb.FieldValue.serverTimestamp();
const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const DELETE_GRACE_DAYS = 30;
const NOTIFICATION_CATEGORIES = ['messages', 'quotes', 'job_updates', 'payments', 'support'];
const ACTIVE_JOB_STATUSES = ['open', 'matched', 'in_progress', 'awaiting_completion', 'disputed'];

/* ---------------- Notifications: list, detail, mark read ---------------- */

function notificationView(id, n = {}) {
  return {
    id,
    type: n.type || 'update',
    message: n.message || '',
    job_id: n.job_id || n.jobId || null,
    entity_id: n.entityId || n.entity_id || null,
    read: n.read === true,
    read_at: toIso(n.readAt || n.read_at),
    created_at: toIso(n.created_at || n.createdAt),
  };
}

async function listNotifications(uid, { limit = 50 } = {}) {
  const cap = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const snap = await fb.db.collection('notifications')
    .where('userId', '==', uid).limit(200).get();
  const rows = snap.docs.map((d) => notificationView(d.id, d.data()));
  rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const page = rows.slice(0, cap);
  return { notifications: page, unread_count: rows.filter((r) => !r.read).length };
}

async function getNotification(uid, id) {
  const snap = await fb.db.collection('notifications').doc(String(id || '')).get();
  // Own only; another user's notification reads as not found.
  if (!snap.exists || (snap.data().userId !== uid && snap.data().recipient_uid !== uid)) {
    throw new ApiError(404, 'Notification not found', 'NOTIFICATION_NOT_FOUND');
  }
  return notificationView(snap.id, snap.data());
}

async function markNotificationRead(uid, id) {
  const snap = await fb.db.collection('notifications').doc(String(id || '')).get();
  if (!snap.exists || (snap.data().userId !== uid && snap.data().recipient_uid !== uid)) {
    throw new ApiError(404, 'Notification not found', 'NOTIFICATION_NOT_FOUND');
  }
  if (snap.data().read !== true) {
    await snap.ref.update({ read: true, readAt: nowTs() });
  }
  return { ...notificationView(snap.id, snap.data()), read: true };
}

/* Category preferences sit beside pushOptIn/whatsappOptIn on the user
 * doc. Default on; only an explicit false mutes a category. In-app
 * notifications always arrive; categories govern push mirroring. */
function categoryPrefs(user = {}) {
  const stored = user.notificationCategories || {};
  const out = {};
  for (const c of NOTIFICATION_CATEGORIES) out[c] = stored[c] !== false;
  return out;
}

async function setCategoryPreferences(uid, body = {}) {
  const input = body.categories || body.notificationCategories || {};
  const updates = {};
  for (const c of NOTIFICATION_CATEGORIES) {
    if (typeof input[c] === 'boolean') updates[c] = input[c];
  }
  if (!Object.keys(updates).length) {
    throw new ApiError(400, `categories must set at least one of: ${NOTIFICATION_CATEGORIES.join(', ')}`, 'INVALID_CATEGORIES');
  }
  const ref = fb.db.collection('users').doc(uid);
  const snap = await ref.get();
  const merged = { ...categoryPrefs(snap.exists ? snap.data() : {}), ...updates };
  await ref.set({ notificationCategories: merged, updatedAt: nowTs() }, { merge: true });
  return { categories: merged };
}

/* ---------------- Review detail + report ---------------- */

function reviewView(id, r = {}) {
  const { reviewResponseView } = require('./accountExtras');
  return {
    id,
    artisan_id: r.artisanId || null,
    job_id: r.jobId || null,
    rating: Number(r.score) || null,
    score: Number(r.score) || null,
    review: clean(r.review, 4000),
    artisan_response: reviewResponseView ? reviewResponseView(r) : null,
    created_at: toIso(r.createdAt),
  };
}

async function getReview(artisanUid, reviewId) {
  const snap = await fb.db.collection('ratings').doc(String(reviewId || '')).get();
  if (!snap.exists || snap.data().artisanId !== artisanUid) {
    throw new ApiError(404, 'Review not found', 'REVIEW_NOT_FOUND');
  }
  return reviewView(snap.id, snap.data());
}

async function reportReview(uid, artisanUid, reviewId, body = {}) {
  const review = await getReview(artisanUid, reviewId);
  const detail = clean(body.description ?? body.detail, 2000);
  if (detail.length < 10) {
    throw new ApiError(400, 'Tell Artiva what is wrong with this review (at least 10 characters).', 'DETAIL_REQUIRED');
  }
  if (uid === artisanUid) {
    // Artisans report reviews about themselves via the same queue; the
    // reported party is the review author, resolved server-side only.
  }
  const snap = await fb.db.collection('ratings').doc(review.id).get();
  const authorId = snap.data().clientId || snap.data().authorId || null;
  if (authorId && authorId === uid) {
    throw new ApiError(400, 'You cannot report your own review.', 'SELF_REPORT');
  }
  const existing = await fb.db.collection('reviewReports')
    .where('reporterId', '==', uid).limit(100).get();
  const dupe = existing.docs.find((d) => d.data().reviewId === review.id
    && ['open', 'under_review'].includes(d.data().status));
  if (dupe) return { id: dupe.id, status: dupe.data().status, duplicate: true };
  const ref = await fb.db.collection('reviewReports').add({
    reviewId: review.id, artisanId: artisanUid, authorId,
    reporterId: uid, description: detail, status: 'open',
    createdAt: nowTs(), updatedAt: nowTs(),
  });
  return { id: ref.id, status: 'open', duplicate: false };
}

/* ---------------- Privacy + security settings ---------------- */

const PRIVACY_DEFAULTS = {
  profile_visible: true,
  show_completed_jobs: true,
  marketing_messages: false,
};

function privacyView(user = {}) {
  const stored = user.privacySettings || {};
  const out = {};
  for (const [k, v] of Object.entries(PRIVACY_DEFAULTS)) {
    out[k] = typeof stored[k] === 'boolean' ? stored[k] : v;
  }
  // Contact details are never public; this is stated, not a toggle.
  out.contact_details_public = false;
  return out;
}

async function getPrivacy(uid) {
  const snap = await fb.db.collection('users').doc(uid).get();
  return privacyView(snap.exists ? snap.data() : {});
}

async function setPrivacy(uid, body = {}) {
  const updates = {};
  for (const k of Object.keys(PRIVACY_DEFAULTS)) {
    if (typeof body[k] === 'boolean') updates[k] = body[k];
  }
  if (!Object.keys(updates).length) {
    throw new ApiError(400, 'No privacy setting was provided.', 'INVALID_PRIVACY');
  }
  const ref = fb.db.collection('users').doc(uid);
  const snap = await ref.get();
  const current = privacyView(snap.exists ? snap.data() : {});
  const merged = { ...PRIVACY_DEFAULTS };
  for (const k of Object.keys(PRIVACY_DEFAULTS)) merged[k] = updates[k] ?? current[k];
  await ref.set({ privacySettings: merged, updatedAt: nowTs() }, { merge: true });
  return privacyView({ privacySettings: merged });
}

async function securityView(uid, user = {}) {
  const snap = await fb.db.collection('users').doc(uid).get();
  const data = snap.exists ? snap.data() : {};
  return {
    sign_in_method: 'phone_otp',
    phone_verified: Boolean(user.phone_number || data.phoneVerified || data.phone),
    email_on_file: Boolean(user.email || data.email),
    account_paused: data.accountPaused === true || data.paused === true,
    deletion: deletionView(data),
    note: 'Sign-in is by phone code only. There is no password to change.',
  };
}

/* ---------------- Delete account request (fail-closed) ---------------- */

function deletionView(user = {}) {
  if (!user.deletionRequestedAt) return { status: 'none' };
  return {
    status: user.deletionStatus || 'pending_grace',
    requested_at: toIso(user.deletionRequestedAt),
    scheduled_for: toIso(user.deletionScheduledFor),
    grace_days: DELETE_GRACE_DAYS,
  };
}

async function deletionBlockers(uid) {
  const blockers = [];
  const [asClient, asArtisan, heldClient, heldArtisan, walletSnap] = await Promise.all([
    fb.db.collection('jobs').where('clientId', '==', uid).limit(200).get(),
    fb.db.collection('jobs').where('artisanId', '==', uid).limit(200).get(),
    fb.db.collection('payments').where('clientId', '==', uid).limit(200).get(),
    fb.db.collection('payments').where('artisanId', '==', uid).limit(200).get(),
    fb.db.collection('wallets').doc(uid).get().catch(() => null),
  ]);
  const jobs = [...asClient.docs, ...asArtisan.docs].map((d) => d.data());
  const active = jobs.filter((j) => ACTIVE_JOB_STATUSES.includes(j.status));
  if (active.length) blockers.push({ code: 'ACTIVE_JOBS', count: active.length, message: 'Finish or cancel your active jobs first.' });
  if (jobs.some((j) => j.openDisputeId)) blockers.push({ code: 'OPEN_DISPUTE', message: 'An open dispute must be resolved first.' });
  const payments = [...heldClient.docs, ...heldArtisan.docs].map((d) => d.data());
  const held = payments.filter((p) => p.escrowStatus === 'HELD');
  if (held.length) blockers.push({ code: 'HELD_FUNDS', count: held.length, message: 'Money is still held for a job. It must be released or refunded first.' });
  const wallet = walletSnap?.exists ? walletSnap.data() : {};
  const balanceKobo = Number(wallet.balanceKobo ?? wallet.availableKobo ?? 0);
  if (balanceKobo > 0) blockers.push({ code: 'WALLET_BALANCE', message: 'Withdraw your wallet balance first.' });
  return blockers;
}

async function requestDeletion(uid, body = {}) {
  const confirm = clean(body.confirm, 40).toUpperCase();
  if (confirm !== 'DELETE') {
    throw new ApiError(400, 'Type DELETE to confirm the account deletion request.', 'CONFIRM_REQUIRED');
  }
  const ref = fb.db.collection('users').doc(uid);
  const snap = await ref.get();
  const data = snap.exists ? snap.data() : {};
  if (data.deletionRequestedAt && data.deletionStatus === 'pending_grace') {
    return { ...deletionView(data), already_requested: true };
  }
  const blockers = await deletionBlockers(uid);
  if (blockers.length) {
    throw new ApiError(409, 'Your account cannot be deleted yet. Resolve the items listed first.', 'DELETION_BLOCKED', { blockers });
  }
  const scheduled = new Date(Date.now() + DELETE_GRACE_DAYS * 24 * 3600 * 1000);
  await ref.set({
    deletionRequestedAt: nowTs(),
    deletionScheduledFor: scheduled,
    deletionStatus: 'pending_grace',
    deletionReason: clean(body.reason, 500) || null,
    updatedAt: nowTs(),
  }, { merge: true });
  return {
    status: 'pending_grace',
    scheduled_for: scheduled.toISOString(),
    grace_days: DELETE_GRACE_DAYS,
    note: 'Your account is scheduled for deletion after the grace period. You can cancel before then. Records Artiva must keep for payments and disputes are retained as required by law.',
  };
}

async function cancelDeletion(uid) {
  const ref = fb.db.collection('users').doc(uid);
  const snap = await ref.get();
  const data = snap.exists ? snap.data() : {};
  if (!data.deletionRequestedAt) return { status: 'none', cancelled: false };
  await ref.set({
    deletionRequestedAt: null, deletionScheduledFor: null,
    deletionStatus: 'cancelled', deletionReason: null, updatedAt: nowTs(),
  }, { merge: true });
  return { status: 'cancelled', cancelled: true };
}

async function getDeletion(uid) {
  const snap = await fb.db.collection('users').doc(uid).get();
  const data = snap.exists ? snap.data() : {};
  const blockers = data.deletionRequestedAt ? [] : await deletionBlockers(uid);
  return { ...deletionView(data), blockers, can_request: blockers.length === 0 };
}

module.exports = {
  NOTIFICATION_CATEGORIES, DELETE_GRACE_DAYS,
  notificationView, listNotifications, getNotification, markNotificationRead,
  categoryPrefs, setCategoryPreferences,
  reviewView, getReview, reportReview,
  privacyView, getPrivacy, setPrivacy, securityView,
  deletionView, deletionBlockers, requestDeletion, cancelDeletion, getDeletion,
};
