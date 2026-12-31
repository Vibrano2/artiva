'use strict';
/**
 * Account extras (docs/ARTISAN_SERVICES.md): review responses, pause /
 * resume, trade-change requests, avatar storage, verification flags.
 * All server-enforced and IDOR-safe: every write is scoped to the caller.
 */
const fs = require('fs');
const path = require('path');
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { toIso, notify } = require('../utils/helpers');
const { normalizeTrade } = require('./matching');
const { UPLOAD_ROOT, removeUpload } = require('../middleware/upload');
const { stripImageMetadata } = require('./jobPhotos');

const nowTs = () => fb.FieldValue.serverTimestamp();
const REVIEW_EDIT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const AVATAR_PATH_RE = /^uploads\/avatars\/[a-f0-9]{16,}\.(?:jpg|png|webp)$/;

const isDemo = (p) => Boolean(p && (p.isDemo === true || p.is_demo === true));
const isPausedDoc = (d) => Boolean(d && (d.accountPaused === true || d.account_paused === true));

/** Contact details are blocked, not silently kept, in public text. */
function assertNoContactDetails(text) {
  const t = String(text || '');
  if (/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.test(t)
    || /(?:https?:\/\/|www\.)\S+/i.test(t)
    || /(?:\+?234|0)[\s-]?\d{3}[\s-]?\d{3}[\s-]?\d{4}\b/.test(t)
    || /\b\d{11}\b/.test(t)) {
    throw new ApiError(400, 'Remove phone numbers, email addresses and links. Keep contact inside Artiva chat.', 'CONTACT_DETAILS_BLOCKED');
  }
}

function scrubContact(text) {
  return String(text || '')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[hidden]')
    .replace(/(?:https?:\/\/|www\.)\S+/gi, '[hidden]')
    .replace(/(?:\+?234|0)[\s-]?\d{3}[\s-]?\d{3}[\s-]?\d{4}\b/g, '[hidden]')
    .replace(/\b\d{11}\b/g, '[hidden]')
    .trim();
}

/* ---------------- Review response ---------------- */

function reviewResponseView(rating = {}) {
  if (!rating.artisanResponse) return null;
  return {
    text: scrubContact(rating.artisanResponse).slice(0, 1000),
    responded_at: toIso(rating.artisanRespondedAt),
    edited_at: toIso(rating.artisanResponseEditedAt),
  };
}

/**
 * Artisan responds once to a review of their own work; the response may be
 * edited for 7 days after first posting, then it is locked. The client is
 * notified in-app. Reporting a response uses the existing safety report
 * endpoint (target the artisan, category explains it is about the reply).
 */
async function respondToReview(uid, reviewId, body = {}, nowDate = new Date()) {
  const text = String(body.text ?? body.response ?? '').trim().slice(0, 1000);
  if (!text) throw new ApiError(400, 'text is required');
  assertNoContactDetails(text);
  const cleanId = String(reviewId || '').trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(cleanId)) throw new ApiError(404, 'Review not found', 'REVIEW_NOT_FOUND');
  const ref = fb.db.collection('ratings').doc(cleanId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Review not found', 'REVIEW_NOT_FOUND');
  const rating = snap.data();
  if (rating.artisanId !== uid) {
    throw new ApiError(403, 'You can only respond to reviews of your own work.', 'PERMISSION_DENIED');
  }
  const firstAt = rating.artisanRespondedAt?.toDate
    ? rating.artisanRespondedAt.toDate()
    : (rating.artisanRespondedAt ? new Date(rating.artisanRespondedAt) : null);
  const editing = Boolean(rating.artisanResponse);
  if (editing && firstAt && nowDate.getTime() - firstAt.getTime() > REVIEW_EDIT_WINDOW_MS) {
    throw new ApiError(409, 'The 7-day edit window for this response has closed.', 'REVIEW_RESPONSE_LOCKED');
  }
  await ref.update({
    artisanResponse: text,
    ...(editing
      ? { artisanResponseEditedAt: nowTs() }
      : { artisanRespondedAt: nowTs(), artisanResponseEditedAt: null }),
  });
  if (!editing && rating.clientId) {
    await notify(rating.clientId, {
      type: 'review_response',
      message: 'The artisan responded to your review.',
      jobId: rating.jobId || null,
    }).catch(() => {});
  }
  Logger.info(`Review response ${editing ? 'edited' : 'posted'}: review ${cleanId} by ${uid}`);
  return {
    review_id: cleanId,
    response: {
      text, responded_at: editing ? toIso(firstAt) : nowDate.toISOString(),
      edited_at: editing ? nowDate.toISOString() : null,
    },
    edit_window_closes_at: new Date((firstAt || nowDate).getTime() + REVIEW_EDIT_WINDOW_MS).toISOString(),
  };
}

/* ---------------- Pause / resume ---------------- */

/**
 * Pause is distinct from availability: a paused artisan is excluded from
 * matching, quote invites, catalogue invites, direct hire and their own
 * service bookings, and hidden from public lists. Existing jobs, chat and
 * wallet are unaffected. A paused client cannot post/book new jobs
 * (enforced at job creation + booking via assertNotPausedClient callers
 * and Safety.assertNotSuspended extension point below).
 */
async function setPaused(uid, { paused, reason } = {}) {
  if (typeof paused !== 'boolean') throw new ApiError(400, 'paused must be true or false');
  const cleanReason = String(reason || '').trim().slice(0, 500) || null;
  const [userSnap, profileSnap] = await Promise.all([
    fb.db.collection('users').doc(uid).get(),
    fb.db.collection('artisanProfiles').doc(uid).get(),
  ]);
  if (!userSnap.exists && !profileSnap.exists) throw new ApiError(404, 'Account not found', 'ACCOUNT_NOT_FOUND');
  const stamp = {
    accountPaused: paused, account_paused: paused,
    accountPausedAt: paused ? nowTs() : null,
    accountPauseReason: paused ? cleanReason : null, // private, never in public views
    updatedAt: nowTs(),
  };
  const writes = [fb.db.collection('users').doc(uid).set({ uid, ...stamp }, { merge: true })];
  if (profileSnap.exists) writes.push(fb.db.collection('artisanProfiles').doc(uid).update(stamp));
  await Promise.all(writes);
  await fb.db.collection('accountAuditLog').add({
    uid, action: paused ? 'account_paused' : 'account_resumed',
    role: profileSnap.exists ? 'artisan' : 'client', createdAt: nowTs(),
  }).catch(() => {});
  Logger.info(`Account ${paused ? 'paused' : 'resumed'}: ${uid}`);
  return {
    paused,
    role: profileSnap.exists ? 'artisan' : 'client',
    note: paused
      ? 'Paused: you will not receive new jobs, quotes or bookings. Existing jobs continue.'
      : 'Resumed: you can receive new jobs again (availability still applies).',
  };
}

async function pauseState(uid) {
  const [userSnap, profileSnap] = await Promise.all([
    fb.db.collection('users').doc(uid).get(),
    fb.db.collection('artisanProfiles').doc(uid).get(),
  ]);
  const doc = profileSnap.exists ? profileSnap.data() : (userSnap.exists ? userSnap.data() : {});
  return { paused: isPausedDoc(doc), paused_at: toIso(doc.accountPausedAt) };
}

/** Throw when the caller has paused their own account (client writes). */
async function assertNotPaused(uid) {
  const snap = await fb.db.collection('users').doc(uid).get();
  if (snap.exists && isPausedDoc(snap.data())) {
    throw new ApiError(409, 'Your account is paused. Resume it in Settings before posting or booking.', 'ACCOUNT_PAUSED');
  }
}

/* ---------------- Trade change request ---------------- */

function tradeRequestView(id, r = {}, { admin = false } = {}) {
  return {
    id, request_id: id,
    current_trade: r.currentTrade || '', requested_trade: r.requestedTrade || '',
    reason: r.reason || '', status: r.status || 'pending',
    rejection_reason: r.rejectionReason || null,
    created_at: toIso(r.createdAt), reviewed_at: toIso(r.reviewedAt),
    ...(admin ? { artisan_id: r.artisanId || null, reviewed_by: r.reviewedBy || null } : {}),
  };
}

async function requestTradeChange(uid, body = {}) {
  const profileSnap = await fb.db.collection('artisanProfiles').doc(uid).get();
  if (!profileSnap.exists) throw new ApiError(404, 'Artisan profile not found. Register first.', 'ARTISAN_NOT_FOUND');
  const profile = profileSnap.data();
  if (isDemo(profile)) throw new ApiError(403, 'Demo listings cannot request a trade change.', 'DEMO_NOT_ALLOWED');
  const requestedTrade = String(body.requested_trade ?? body.requestedTrade ?? body.trade ?? '').trim().slice(0, 80);
  if (!requestedTrade) throw new ApiError(400, 'requested_trade is required');
  if (normalizeTrade(requestedTrade) === normalizeTrade(profile.trade)) {
    throw new ApiError(400, 'That is already your registered trade.', 'TRADE_UNCHANGED');
  }
  const reason = String(body.reason || '').trim().slice(0, 1000);
  const existing = await fb.db.collection('tradeChangeRequests')
    .where('artisanId', '==', uid).limit(20).get();
  if (existing.docs.some((d) => d.data().status === 'pending')) {
    throw new ApiError(409, 'You already have a trade change request awaiting review.', 'TRADE_REQUEST_PENDING');
  }
  const ref = await fb.db.collection('tradeChangeRequests').add({
    artisanId: uid, currentTrade: profile.trade || '', requestedTrade, reason,
    status: 'pending', rejectionReason: null, reviewedBy: null, reviewedAt: null,
    createdAt: nowTs(), updatedAt: nowTs(),
  });
  Logger.info(`Trade change requested: ${uid} ${profile.trade} -> ${requestedTrade}`);
  return tradeRequestView(ref.id, {
    currentTrade: profile.trade, requestedTrade, reason, status: 'pending', createdAt: new Date(),
  });
}

async function myTradeRequests(uid) {
  const snap = await fb.db.collection('tradeChangeRequests').where('artisanId', '==', uid).limit(20).get();
  const requests = snap.docs.map((d) => tradeRequestView(d.id, d.data()));
  requests.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return { requests, pending: requests.find((r) => r.status === 'pending') || null };
}

async function adminTradeQueue() {
  const snap = await fb.db.collection('tradeChangeRequests').where('status', '==', 'pending').limit(200).get();
  const requests = snap.docs.map((d) => tradeRequestView(d.id, d.data(), { admin: true }));
  requests.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  return { requests, total: requests.length };
}

async function adminReviewTradeRequest(id, adminUid, { approve, reason } = {}) {
  const cleanId = String(id || '').trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(cleanId)) throw new ApiError(404, 'Request not found', 'REQUEST_NOT_FOUND');
  const ref = fb.db.collection('tradeChangeRequests').doc(cleanId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Request not found', 'REQUEST_NOT_FOUND');
  const request = snap.data();
  if (request.status !== 'pending') throw new ApiError(409, `This request is ${request.status}, not awaiting review.`, 'REQUEST_STATE');
  const cleanReason = String(reason || '').trim().slice(0, 1000);
  if (!approve && !cleanReason) throw new ApiError(400, 'A rejection reason is required.');
  await fb.db.runTransaction(async (tx) => {
    const fresh = (await tx.get(ref)).data();
    if (fresh.status !== 'pending') throw new ApiError(409, 'This request was already reviewed.', 'REQUEST_STATE');
    tx.update(ref, {
      status: approve ? 'approved' : 'rejected',
      rejectionReason: approve ? null : cleanReason,
      reviewedBy: adminUid || null, reviewedAt: nowTs(), updatedAt: nowTs(),
    });
    if (approve) {
      tx.update(fb.db.collection('artisanProfiles').doc(request.artisanId), {
        trade: request.requestedTrade, updatedAt: nowTs(),
      });
    }
  });
  await fb.db.collection('adminAuditLog').add({
    actorUid: adminUid || null,
    action: approve ? 'trade_change_approved' : 'trade_change_rejected',
    requestId: cleanId, artisanId: request.artisanId,
    fromTrade: request.currentTrade, toTrade: request.requestedTrade,
    reason: cleanReason || null, createdAt: nowTs(),
  }).catch(() => {});
  await notify(request.artisanId, {
    type: approve ? 'trade_change_approved' : 'trade_change_rejected',
    message: approve
      ? `Your trade was changed to ${request.requestedTrade}. Existing approved services in the old trade stay as they are; edit or deactivate them if needed.`
      : `Your trade change to ${request.requestedTrade} was not approved: ${cleanReason}`,
  }).catch(() => {});
  const updated = (await ref.get()).data();
  return tradeRequestView(cleanId, updated, { admin: true });
}

/* ---------------- Avatar ---------------- */

/**
 * Avatar is a public-by-consent profile photo: stored privately under
 * uploads/avatars/, served only through GET /api/artisans/:uid/avatar or
 * /api/auth/me/avatar style controlled routes, path never exposed.
 * Replacing deletes the old file. EXIF/GPS stripped like job photos.
 */
async function storeAvatar(uid, uploadPath) {
  if (!AVATAR_PATH_RE.test(String(uploadPath || ''))) {
    throw new ApiError(400, 'Invalid avatar upload.', 'INVALID_AVATAR');
  }
  const abs = path.join(UPLOAD_ROOT, 'avatars', path.basename(uploadPath));
  stripImageMetadata(abs);
  const [userSnap, profileSnap] = await Promise.all([
    fb.db.collection('users').doc(uid).get(),
    fb.db.collection('artisanProfiles').doc(uid).get(),
  ]);
  const oldPaths = [
    userSnap.exists ? userSnap.data().avatarPath : null,
    profileSnap.exists ? profileSnap.data().avatarPath : null,
  ].filter((p) => p && p !== uploadPath && AVATAR_PATH_RE.test(String(p)));
  const stamp = { avatarPath: uploadPath, avatarUpdatedAt: nowTs(), updatedAt: nowTs() };
  const writes = [
    fb.db.collection('users').doc(uid).set({ uid, ...stamp }, { merge: true }),
    fb.db.collection('uploads').add({ path: uploadPath, uid, kind: 'avatar', createdAt: nowTs() }),
  ];
  if (profileSnap.exists) writes.push(fb.db.collection('artisanProfiles').doc(uid).update(stamp));
  await Promise.all(writes);
  [...new Set(oldPaths)].forEach((p) => removeUpload(p));
  return { avatar_url: `/api/artisans/${uid}/avatar` };
}

async function avatarPathFor(uid) {
  const [profileSnap, userSnap] = await Promise.all([
    fb.db.collection('artisanProfiles').doc(uid).get(),
    fb.db.collection('users').doc(uid).get(),
  ]);
  const fromProfile = profileSnap.exists ? profileSnap.data().avatarPath : null;
  const fromUser = userSnap.exists ? userSnap.data().avatarPath : null;
  const candidate = fromProfile || fromUser;
  return candidate && AVATAR_PATH_RE.test(String(candidate)) ? candidate : null;
}

async function deleteAvatar(uid) {
  const current = await avatarPathFor(uid);
  const stamp = { avatarPath: null, avatarUpdatedAt: nowTs(), updatedAt: nowTs() };
  const profileSnap = await fb.db.collection('artisanProfiles').doc(uid).get();
  const writes = [fb.db.collection('users').doc(uid).set({ uid, ...stamp }, { merge: true })];
  if (profileSnap.exists) writes.push(fb.db.collection('artisanProfiles').doc(uid).update(stamp));
  await Promise.all(writes);
  if (current) removeUpload(current);
  return { avatar_url: null, deleted: Boolean(current) };
}

/* ---------------- Verification flags ---------------- */

/**
 * Own verification fields: id_uploaded + uploaded_at only. The document
 * path/URL is never returned to the artisan or any non-admin.
 */
async function verificationFields(uid, profile = null) {
  const [privSnap, profileSnap] = await Promise.all([
    fb.db.collection('privateArtisans').doc(uid).get(),
    profile ? Promise.resolve(null) : fb.db.collection('artisanProfiles').doc(uid).get(),
  ]);
  const priv = privSnap.exists ? privSnap.data() : {};
  const prof = profile || (profileSnap && profileSnap.exists ? profileSnap.data() : {});
  const uploaded = Boolean(priv.idDocumentPath || priv.id_document_path);
  return {
    id_uploaded: uploaded,
    id_uploaded_at: uploaded ? toIso(priv.idUploadedAt || priv.id_uploaded_at) : null,
    verification_status: isDemo(prof) ? 'demo'
      : (prof.verificationStatus || prof.verification_status
        || ((prof.isVerified || prof.verified) ? 'approved' : 'pending')),
    is_verified: !isDemo(prof) && Boolean(prof.isVerified || prof.verified || prof.is_verified),
  };
}

module.exports = {
  REVIEW_EDIT_WINDOW_MS, AVATAR_PATH_RE,
  assertNoContactDetails, scrubContact, reviewResponseView, respondToReview,
  setPaused, pauseState, assertNotPaused, isPausedDoc,
  requestTradeChange, myTradeRequests, adminTradeQueue, adminReviewTradeRequest,
  storeAvatar, avatarPathFor, deleteAvatar, verificationFields,
};
