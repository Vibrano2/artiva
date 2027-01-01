'use strict';
/**
 * Batch 8: refund requests, progress evidence, service media and
 * qualifications. Money rule: a refund request moves no money. Only an
 * admin finance approval executes, through EscrowService.refundPayment
 * with its held-state, dispute-freeze and idempotency checks. Private
 * files live under backend/uploads/<kind>/, are magic-byte checked by the
 * upload middleware, EXIF/GPS stripped here, and served only through
 * participant/owner/admin or short-lived signed-link routes. Stored
 * paths never appear in API views.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { notify, toIso, round2 } = require('../utils/helpers');
const { signFilePath } = require('../utils/fileLinks');
const { UPLOAD_ROOT, removeUpload } = require('../middleware/upload');
const { stripImageMetadata } = require('./jobPhotos');

const nowTs = () => fb.FieldValue.serverTimestamp();
const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const REFUND_REASONS = ['artisan_not_responding', 'work_not_started', 'work_incomplete', 'wrong_service', 'duplicate_payment', 'other'];
const EVIDENCE_STAGES = ['before', 'materials', 'in_progress', 'work_done', 'after', 'other'];
const MAX_EVIDENCE = 20;
const MAX_SERVICE_MEDIA = 6;
const MAX_QUALIFICATIONS = 10;
const MEDIA_PATH_RE = /^uploads\/service-media\/[a-f0-9]{16,}\.(?:jpg|png|webp)$/;
const EVIDENCE_PATH_RE = /^uploads\/progress-evidence\/[a-f0-9]{16,}\.(?:jpg|png|webp)$/;
const QUAL_PATH_RE = /^uploads\/qualifications\/[a-f0-9]{16,}\.(?:jpg|png|webp|pdf)$/;

function stripUpload(uploadPath) {
  const abs = path.join(UPLOAD_ROOT, ...String(uploadPath).split('/').slice(1));
  if (fs.existsSync(abs) && !String(uploadPath).endsWith('.pdf')) stripImageMetadata(abs);
}

async function loadJob(jobId) {
  const ref = fb.db.collection('jobs').doc(String(jobId || ''));
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
  return { ref, job: snap.data() };
}

/* ---------------- Refund requests (request only, no money moves) ---------------- */

function refundView(id, r = {}) {
  return {
    id, refund_request_id: id, job_id: r.jobId, client_id: r.clientId,
    artisan_id: r.artisanId || null, reason: r.reason, detail: r.detail || '',
    status: r.status || 'pending_review',
    amount_kobo: r.amountKobo ?? null,
    amount: r.amountKobo != null ? round2(r.amountKobo / 100) : null,
    review_reason: r.reviewReason || null,
    created_at: toIso(r.createdAt), updated_at: toIso(r.updatedAt),
    reviewed_at: toIso(r.reviewedAt),
  };
}

async function heldPayment(jobId) {
  const snap = await fb.db.collection('payments').where('jobId', '==', jobId).limit(50).get();
  const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return rows.find((p) => p.escrowStatus === 'HELD' && p.status === 'paid')
    || rows.find((p) => p.escrowStatus === 'HELD') || null;
}

async function createRefundRequest(uid, jobId, body = {}) {
  const { job } = await loadJob(jobId);
  if (job.clientId !== uid) throw new ApiError(403, 'Only the client who paid for this job can request a refund.', 'PERMISSION_DENIED');
  const reason = clean(body.reason, 60);
  if (!REFUND_REASONS.includes(reason)) {
    throw new ApiError(400, `reason must be one of: ${REFUND_REASONS.join(', ')}`, 'INVALID_REFUND_REASON');
  }
  const detail = clean(body.detail ?? body.note, 2000);
  if (detail.length < 10) throw new ApiError(400, 'Tell Artiva what happened (at least 10 characters) so the request can be reviewed.', 'DETAIL_REQUIRED');
  if (job.openDisputeId) {
    throw new ApiError(409, 'A dispute is already open on this job. Funds stay frozen until the dispute decision.', 'DISPUTE_FROZEN');
  }
  if (['completed', 'refunded', 'cancelled'].includes(job.status)) {
    throw new ApiError(409, `This job is ${job.status}; a refund request cannot be opened here. Contact support if money is still held.`, 'JOB_CLOSED');
  }
  const payment = await heldPayment(jobId);
  if (!payment) {
    throw new ApiError(409, 'No held payment was found for this job, so there is nothing to refund yet.', 'NOT_REFUNDABLE');
  }
  const existing = await fb.db.collection('refundRequests').where('jobId', '==', jobId).limit(50).get();
  if (existing.docs.some((d) => d.data().status === 'pending_review')) {
    throw new ApiError(409, 'A refund request for this job is already waiting for Artiva review.', 'REFUND_REQUEST_PENDING');
  }
  const amountKobo = Number(payment.totalPaidKobo ?? payment.amountKobo
    ?? Math.round(Number(payment.totalPaid ?? payment.amount ?? 0) * 100)) || null;
  const ref = fb.db.collection('refundRequests').doc(`rr_${crypto.randomBytes(8).toString('hex')}`);
  const data = {
    jobId, clientId: uid, artisanId: job.artisanId || payment.artisanId || null,
    paymentReference: payment.reference || null, amountKobo,
    reason, detail, status: 'pending_review', reviewReason: null,
    reviewedBy: null, reviewedAt: null, createdAt: nowTs(), updatedAt: nowTs(),
  };
  await ref.set(data);
  if (data.artisanId) {
    await notify(data.artisanId, {
      type: 'refund_requested',
      message: 'The client has asked Artiva to review a refund for this job. No money has moved. Artiva will review both sides before any decision.',
      jobId, trade: job.trade,
    }).catch(() => {});
  }
  return refundView(ref.id, { ...data, createdAt: new Date(), updatedAt: new Date() });
}

async function myRefundRequests(uid, jobId) {
  const { job } = await loadJob(jobId);
  if (job.clientId !== uid) throw new ApiError(403, 'Only the client who paid for this job can see refund requests.', 'PERMISSION_DENIED');
  const snap = await fb.db.collection('refundRequests').where('jobId', '==', jobId).limit(50).get();
  return snap.docs.map((d) => refundView(d.id, d.data()))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

async function adminRefundQueue({ status } = {}) {
  const wanted = ['pending_review', 'approved', 'rejected'].includes(status) ? status : 'pending_review';
  const snap = await fb.db.collection('refundRequests').where('status', '==', wanted).limit(200).get();
  const requests = snap.docs.map((d) => refundView(d.id, d.data()))
    .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  return { requests, total: requests.length, status: wanted };
}

/** Admin finance decision. Approval executes the existing escrow refund
 * (full held amount, idempotent); rejection needs a reason. A failed
 * execution leaves the request pending, never half-approved. */
async function adminReviewRefund(id, adminUid, { approve, reason } = {}) {
  const ref = fb.db.collection('refundRequests').doc(String(id || ''));
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Refund request not found', 'REFUND_REQUEST_NOT_FOUND');
  const req = snap.data();
  if (req.status !== 'pending_review') {
    throw new ApiError(409, `This refund request is ${req.status}, not awaiting review.`, 'REFUND_REQUEST_STATE');
  }
  const cleanReason = clean(reason, 1000);
  if (!approve && !cleanReason) throw new ApiError(400, 'A rejection reason is required so the client knows why.');
  if (approve) {
    if (req.clientId === adminUid) {
      throw new ApiError(403, 'You cannot approve a refund on your own job.', 'SELF_APPROVAL_BLOCKED');
    }
    const { EscrowService } = require('./escrow');
    await EscrowService.refundPayment(req.jobId, 'client_refund_request', adminUid);
  }
  await ref.update({
    status: approve ? 'approved' : 'rejected',
    reviewReason: approve ? (cleanReason || null) : cleanReason,
    reviewedBy: adminUid || null, reviewedAt: nowTs(), updatedAt: nowTs(),
  });
  await fb.db.collection('adminAuditLog').add({
    actorUid: adminUid || null,
    action: approve ? 'refund_request_approved' : 'refund_request_rejected',
    refundRequestId: ref.id, jobId: req.jobId, reason: cleanReason || null, createdAt: nowTs(),
  }).catch(() => {});
  await notify(req.clientId, {
    type: approve ? 'refund_issued' : 'refund_request_rejected',
    message: approve
      ? 'Your refund request was approved and the held payment has been refunded.'
      : `Your refund request was not approved: ${cleanReason}`,
    jobId: req.jobId,
  }).catch(() => {});
  const fresh = await ref.get();
  return refundView(ref.id, fresh.data());
}

/* ---------------- Progress evidence (private, participants only) ---------------- */

function evidenceEntries(job) {
  return (Array.isArray(job?.progressEvidence) ? job.progressEvidence : [])
    .filter((e) => e && EVIDENCE_PATH_RE.test(String(e.path || '')));
}
function evidenceView(jobId, entries) {
  return entries.map((e, index) => ({
    id: e.id, index, stage: e.stage || 'in_progress', caption: e.caption || '',
    uploaded_by: e.uid, created_at: e.createdAt || null,
    url: signFilePath(`/api/jobs/${jobId}/progress-evidence/${index}`),
  }));
}
function assertParticipant(job, uid, isAdmin) {
  if (!isAdmin && job.clientId !== uid && job.artisanId !== uid) {
    throw new ApiError(403, 'Only the client and artisan on this job can see progress evidence.', 'PERMISSION_DENIED');
  }
}

async function addProgressEvidence(jobId, uid, uploadPath, body = {}, { isAdmin = false } = {}) {
  if (!EVIDENCE_PATH_RE.test(String(uploadPath || ''))) throw new ApiError(400, 'Invalid evidence upload.', 'INVALID_EVIDENCE');
  const { ref, job } = await loadJob(jobId);
  assertParticipant(job, uid, isAdmin);
  if (!['matched', 'in_progress'].includes(job.status)) {
    throw new ApiError(409, `Job is ${job.status}; progress evidence can only be added while the job is active.`, 'JOB_NOT_ACTIVE');
  }
  const stage = clean(body.stage, 40) || 'in_progress';
  if (!EVIDENCE_STAGES.includes(stage)) throw new ApiError(400, `stage must be one of: ${EVIDENCE_STAGES.join(', ')}`);
  const caption = clean(body.caption ?? body.note, 500);
  stripUpload(uploadPath);
  const entry = {
    id: `ev_${crypto.randomBytes(8).toString('hex')}`, path: uploadPath, uid,
    stage, caption, createdAt: new Date().toISOString(),
  };
  let entries;
  await fb.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
    entries = evidenceEntries(snap.data());
    if (entries.length >= MAX_EVIDENCE) {
      throw new ApiError(409, `This job already has ${MAX_EVIDENCE} progress photos.`, 'EVIDENCE_LIMIT');
    }
    entries = [...entries, entry];
    tx.update(ref, { progressEvidence: entries, updatedAt: nowTs() });
  });
  await fb.db.collection('uploads').add({
    path: uploadPath, uid, kind: 'progress-evidence', jobId, createdAt: nowTs(),
  }).catch(() => {});
  const other = uid === job.clientId ? job.artisanId : job.clientId;
  if (other) {
    await notify(other, {
      type: 'progress_evidence_added',
      message: 'A progress photo was added to your job. Open the job to view it.',
      jobId, trade: job.trade,
    }).catch(() => {});
  }
  return { evidence: evidenceView(jobId, entries), added: evidenceView(jobId, entries).slice(-1)[0] };
}

async function listProgressEvidence(jobId, uid, { isAdmin = false } = {}) {
  const { job } = await loadJob(jobId);
  assertParticipant(job, uid, isAdmin);
  return evidenceView(jobId, evidenceEntries(job));
}

async function progressEvidencePath(jobId, index, uid, { isAdmin = false, signed = false } = {}) {
  const { job } = await loadJob(jobId);
  if (!signed) assertParticipant(job, uid, isAdmin);
  const entry = evidenceEntries(job)[Number(index)];
  if (!entry) throw new ApiError(404, 'Progress photo not found', 'EVIDENCE_NOT_FOUND');
  return entry.path;
}

/* ---------------- Service media (upload-then-attach) ---------------- */

async function registerServiceMedia(uid, uploadPath) {
  if (!MEDIA_PATH_RE.test(String(uploadPath || ''))) throw new ApiError(400, 'Invalid media upload.', 'INVALID_MEDIA');
  const profile = await fb.db.collection('artisanProfiles').doc(uid).get();
  if (!profile.exists) throw new ApiError(404, 'Artisan profile not found. Register first.', 'ARTISAN_NOT_FOUND');
  if (profile.data().isDemo === true || profile.data().is_demo === true) {
    throw new ApiError(403, 'Demo listings cannot publish service media as real.', 'DEMO_NOT_ALLOWED');
  }
  stripUpload(uploadPath);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const ref = await fb.db.collection('uploads').add({
    path: uploadPath, uid, kind: 'service-media', status: 'pending',
    serviceId: null, expiresAt, createdAt: nowTs(),
  });
  return { media_id: ref.id, expires_at: expiresAt.toISOString() };
}

function parseMediaIds(body = {}) {
  const raw = body.media_ids ?? body.mediaIds;
  if (raw === undefined) return null; // omitted: keep existing on edit
  if (!Array.isArray(raw) || raw.some((v) => typeof v !== 'string' || !v.trim())) {
    throw new ApiError(400, 'media_ids must be an array of ids from POST /api/artisan-services/media.', 'INVALID_MEDIA_IDS');
  }
  const ids = [...new Set(raw.map((v) => v.trim()))];
  if (ids.length > MAX_SERVICE_MEDIA) {
    throw new ApiError(400, `A service can have at most ${MAX_SERVICE_MEDIA} photos.`, 'TOO_MANY_MEDIA');
  }
  return ids;
}

/** Claim pending uploads for a service, keeping already-attached media
 * that is still listed. Returns stored entries [{id,path}] in order. */
async function claimServiceMedia(uid, serviceId, mediaIds, existing = []) {
  const existingById = new Map((Array.isArray(existing) ? existing : [])
    .filter((e) => e && e.id && MEDIA_PATH_RE.test(String(e.path || '')))
    .map((e) => [e.id, e]));
  const entries = [];
  await fb.db.runTransaction(async (tx) => {
    for (const id of mediaIds) {
      if (existingById.has(id)) { entries.push(existingById.get(id)); continue; }
      const ref = fb.db.collection('uploads').doc(id);
      const snap = await tx.get(ref);
      if (!snap.exists) throw new ApiError(400, 'One of the service photos was not found. Upload it again.', 'MEDIA_NOT_FOUND');
      const data = snap.data();
      if (data.kind !== 'service-media' || !MEDIA_PATH_RE.test(String(data.path || ''))) {
        throw new ApiError(400, 'One of the service photos was not found. Upload it again.', 'MEDIA_NOT_FOUND');
      }
      if (data.uid !== uid) throw new ApiError(403, 'You can only attach photos you uploaded.', 'MEDIA_NOT_OWNED');
      if (data.status !== 'pending') throw new ApiError(409, 'One of the service photos is already attached to a service.', 'MEDIA_ALREADY_ATTACHED');
      const exp = data.expiresAt instanceof Date ? data.expiresAt
        : data.expiresAt?.toDate ? data.expiresAt.toDate() : new Date(data.expiresAt || 0);
      if (!exp.getTime() || exp.getTime() < Date.now()) {
        throw new ApiError(410, 'One of the service photo uploads has expired. Upload it again.', 'MEDIA_EXPIRED');
      }
      entries.push({ id, path: data.path });
      tx.update(ref, { status: 'attached', serviceId, attachedAt: nowTs() });
    }
  });
  return entries;
}

async function releaseServiceMedia(entries, keepIds = new Set()) {
  for (const e of Array.isArray(entries) ? entries : []) {
    if (!e || keepIds.has(e.id)) continue;
    await fb.db.collection('uploads').doc(e.id)
      .update({ status: 'removed', removedAt: nowTs() }).catch(() => {});
    removeUpload(e.path);
  }
}

function serviceMediaView(serviceId, media, { owner = false, admin = false } = {}) {
  return (Array.isArray(media) ? media : [])
    .filter((e) => e && e.id && MEDIA_PATH_RE.test(String(e.path || '')))
    .map((e, index) => ({
      id: e.id, index,
      url: (owner || admin)
        ? signFilePath(`/api/artisan-services/${serviceId}/media/${index}`)
        : `/api/artisan-services/${serviceId}/media/${index}`,
    }));
}

/* ---------------- Qualifications (private doc, admin review) ---------------- */

function qualificationView(id, q = {}, { admin = false } = {}) {
  return {
    id, qualification_id: id, artisan_id: q.artisanId,
    title: q.title || '', issuer: q.issuer || '', year: q.year ?? null,
    status: q.status || 'pending_review',
    rejection_reason: q.rejectionReason || null,
    document_on_file: Boolean(q.path),
    ...(admin ? { document_url: signFilePath(`/api/admin/qualifications/${id}/document`) } : {}),
    created_at: toIso(q.createdAt), reviewed_at: toIso(q.reviewedAt),
  };
}

async function addQualification(uid, uploadPath, body = {}) {
  if (!QUAL_PATH_RE.test(String(uploadPath || ''))) throw new ApiError(400, 'Invalid qualification upload.', 'INVALID_QUALIFICATION');
  const profileSnap = await fb.db.collection('artisanProfiles').doc(uid).get();
  if (!profileSnap.exists) throw new ApiError(404, 'Artisan profile not found. Register first.', 'ARTISAN_NOT_FOUND');
  const profile = profileSnap.data();
  if (profile.isDemo === true || profile.is_demo === true) {
    throw new ApiError(403, 'Demo listings cannot add qualifications as real.', 'DEMO_NOT_ALLOWED');
  }
  const title = clean(body.title, 140);
  if (!title) throw new ApiError(400, 'title is required, for example: City and Guilds Plumbing Certificate');
  const issuer = clean(body.issuer, 140);
  let year = body.year === undefined || body.year === '' ? null : Number(body.year);
  if (year !== null && (!Number.isInteger(year) || year < 1950 || year > new Date().getFullYear())) {
    throw new ApiError(400, 'year must be a valid year');
  }
  const existing = await fb.db.collection('artisanQualifications').where('artisanId', '==', uid).limit(50).get();
  const active = existing.docs.filter((d) => d.data().status !== 'rejected').length;
  if (active >= MAX_QUALIFICATIONS) {
    throw new ApiError(409, `You can have at most ${MAX_QUALIFICATIONS} qualifications on file.`, 'QUALIFICATION_LIMIT');
  }
  stripUpload(uploadPath);
  const ref = fb.db.collection('artisanQualifications').doc(`qual_${crypto.randomBytes(8).toString('hex')}`);
  const data = {
    artisanId: uid, title, issuer, year, path: uploadPath,
    status: 'pending_review', rejectionReason: null,
    reviewedBy: null, reviewedAt: null, createdAt: nowTs(), updatedAt: nowTs(),
  };
  await ref.set(data);
  await fb.db.collection('uploads').add({
    path: uploadPath, uid, kind: 'qualification', qualificationId: ref.id, createdAt: nowTs(),
  }).catch(() => {});
  return qualificationView(ref.id, { ...data, createdAt: new Date() });
}

async function myQualifications(uid) {
  const snap = await fb.db.collection('artisanQualifications').where('artisanId', '==', uid).limit(50).get();
  return snap.docs.map((d) => qualificationView(d.id, d.data()))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

/** Approved qualification titles only. The document is never public. */
async function approvedQualifications(uid) {
  const snap = await fb.db.collection('artisanQualifications').where('artisanId', '==', uid).limit(50).get()
    .catch(() => ({ docs: [] }));
  return snap.docs.filter((d) => d.data().status === 'approved')
    .map((d) => ({ title: d.data().title || '', issuer: d.data().issuer || '', year: d.data().year ?? null }));
}

async function deleteQualification(uid, id) {
  const ref = fb.db.collection('artisanQualifications').doc(String(id || ''));
  const snap = await ref.get();
  if (!snap.exists || snap.data().artisanId !== uid) {
    throw new ApiError(404, 'Qualification not found', 'QUALIFICATION_NOT_FOUND');
  }
  await ref.delete();
  removeUpload(snap.data().path);
  return { deleted: true, id: ref.id };
}

async function adminQualificationQueue({ status } = {}) {
  const wanted = ['pending_review', 'approved', 'rejected'].includes(status) ? status : 'pending_review';
  const snap = await fb.db.collection('artisanQualifications').where('status', '==', wanted).limit(200).get();
  const qualifications = snap.docs.map((d) => qualificationView(d.id, d.data(), { admin: true }))
    .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  return { qualifications, total: qualifications.length, status: wanted };
}

async function adminReviewQualification(id, adminUid, { approve, reason } = {}) {
  const ref = fb.db.collection('artisanQualifications').doc(String(id || ''));
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Qualification not found', 'QUALIFICATION_NOT_FOUND');
  const q = snap.data();
  if (q.status !== 'pending_review') {
    throw new ApiError(409, `This qualification is ${q.status}, not awaiting review.`, 'QUALIFICATION_STATE');
  }
  const cleanReason = clean(reason, 1000);
  if (!approve && !cleanReason) throw new ApiError(400, 'A rejection reason is required so the artisan knows what to fix.');
  await ref.update({
    status: approve ? 'approved' : 'rejected',
    rejectionReason: approve ? null : cleanReason,
    reviewedBy: adminUid || null, reviewedAt: nowTs(), updatedAt: nowTs(),
  });
  await fb.db.collection('adminAuditLog').add({
    actorUid: adminUid || null,
    action: approve ? 'qualification_approved' : 'qualification_rejected',
    qualificationId: ref.id, artisanId: q.artisanId, reason: cleanReason || null, createdAt: nowTs(),
  }).catch(() => {});
  await notify(q.artisanId, {
    type: approve ? 'qualification_approved' : 'qualification_rejected',
    message: approve
      ? `Your qualification "${q.title}" was approved and now shows on your profile. The document stays private.`
      : `Your qualification "${q.title}" was not approved: ${cleanReason}`,
  }).catch(() => {});
  const fresh = await ref.get();
  return qualificationView(ref.id, fresh.data(), { admin: true });
}

async function qualificationDocumentPath(id) {
  const snap = await fb.db.collection('artisanQualifications').doc(String(id || '')).get();
  if (!snap.exists || !QUAL_PATH_RE.test(String(snap.data().path || ''))) {
    throw new ApiError(404, 'Qualification document not found', 'QUALIFICATION_NOT_FOUND');
  }
  return snap.data().path;
}

module.exports = {
  REFUND_REASONS, EVIDENCE_STAGES, MAX_EVIDENCE, MAX_SERVICE_MEDIA, MAX_QUALIFICATIONS,
  createRefundRequest, myRefundRequests, adminRefundQueue, adminReviewRefund, refundView,
  addProgressEvidence, listProgressEvidence, progressEvidencePath, evidenceEntries,
  registerServiceMedia, parseMediaIds, claimServiceMedia, releaseServiceMedia, serviceMediaView,
  addQualification, myQualifications, approvedQualifications, deleteQualification,
  adminQualificationQueue, adminReviewQualification, qualificationDocumentPath, qualificationView,
};
