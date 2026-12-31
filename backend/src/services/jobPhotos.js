'use strict';
/**
 * Job photos: upload-then-create.
 *
 * Contract (docs/JOB_PHOTOS.md):
 * - POST /api/jobs/photos (auth, multipart field "file") stores one private
 *   image under backend/uploads/job-photos/ and records a pending upload in
 *   the uploads ledger. Returns { photo_id, expires_at }.
 * - POST /api/jobs accepts photo_ids[] (max 10 photos per job in total,
 *   counting legacy https photos). Each id must be a pending, unexpired
 *   job-photo upload owned by the caller. Claiming is atomic with job
 *   creation (one transaction), so a photo can never attach to two jobs.
 * - Pending uploads expire after 24h. Expired/never-attached files are
 *   orphans for scripts/cleanup-orphan-uploads.js (the uploads ledger entry
 *   is itself a reference, so cleanup only reclaims files whose ledger doc
 *   is gone; pending expiry is enforced here at claim time regardless).
 * - Serving is GET /api/jobs/:id/photos/:index via a 5-minute signed link
 *   (minted fresh in jobView) or participant/admin/invited-artisan Bearer.
 *   Files are never served statically and paths never leave the server.
 * - Metadata: JPEG APP1 (EXIF/XMP), PNG text/eXIf chunks and WebP EXIF/XMP
 *   chunks are stripped on upload, so served photos carry no GPS/EXIF.
 */
const fs = require('fs');
const path = require('path');
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { UPLOAD_ROOT } = require('../middleware/upload');

const MAX_JOB_PHOTOS = 10;
const PENDING_TTL_MS = 24 * 60 * 60 * 1000;
const PATH_RE = /^uploads\/job-photos\/[a-f0-9]{16,}\.(?:jpg|png|webp)$/;
const nowTs = () => fb.FieldValue.serverTimestamp();

/** Strip metadata segments/chunks in place. Returns true if rewritten. */
function stripImageMetadata(absPath) {
  const buf = fs.readFileSync(absPath);
  let out = null;
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) out = stripJpeg(buf);
  else if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) out = stripPng(buf);
  else if (buf.length > 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF'
    && buf.subarray(8, 12).toString('latin1') === 'WEBP') out = stripWebp(buf);
  if (!out || out.equals(buf)) return false;
  fs.writeFileSync(absPath, out);
  return true;
}

function stripJpeg(buf) {
  const parts = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return buf; // malformed: leave untouched
    const marker = buf[i + 1];
    if (marker === 0xda) { parts.push(buf.subarray(i)); return Buffer.concat(parts); } // SOS: rest is scan data
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) return buf;
    // APP1 (0xe1) carries EXIF and XMP. APP0/JFIF and everything else stays.
    if (marker !== 0xe1) parts.push(buf.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  parts.push(buf.subarray(i));
  return Buffer.concat(parts);
}

function stripPng(buf) {
  const drop = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME']);
  const parts = [buf.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.subarray(i + 4, i + 8).toString('latin1');
    if (i + 12 + len > buf.length) return buf;
    if (!drop.has(type)) parts.push(buf.subarray(i, i + 12 + len));
    i += 12 + len;
    if (type === 'IEND') break;
  }
  return Buffer.concat(parts);
}

function stripWebp(buf) {
  const drop = new Set(['EXIF', 'XMP ']);
  const chunks = [];
  let i = 12;
  while (i + 8 <= buf.length) {
    const type = buf.subarray(i, i + 4).toString('latin1');
    const len = buf.readUInt32LE(i + 4);
    const total = 8 + len + (len % 2);
    if (i + total > buf.length) return buf;
    if (!drop.has(type)) chunks.push(buf.subarray(i, i + total));
    i += total;
  }
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), ...chunks]);
  const head = Buffer.alloc(8);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

/** Record a just-uploaded file as a pending job photo for uid. */
async function registerPendingPhoto(uid, uploadPath) {
  if (!PATH_RE.test(String(uploadPath || ''))) {
    throw new ApiError(400, 'Invalid photo upload.', 'INVALID_PHOTO');
  }
  const abs = path.join(UPLOAD_ROOT, 'job-photos', path.basename(uploadPath));
  stripImageMetadata(abs);
  const expiresAt = new Date(Date.now() + PENDING_TTL_MS);
  const ref = await fb.db.collection('uploads').add({
    path: uploadPath, uid, kind: 'job-photo', status: 'pending',
    jobId: null, expiresAt, createdAt: nowTs(),
  });
  return { photo_id: ref.id, expires_at: expiresAt.toISOString() };
}

function parsePhotoIds(body, httpsPhotoCount = 0) {
  const raw = body?.photo_ids ?? body?.photoIds ?? [];
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.some((v) => typeof v !== 'string' || !v.trim())) {
    throw new ApiError(400, 'photo_ids must be an array of photo ids from POST /api/jobs/photos.', 'INVALID_PHOTO_IDS');
  }
  const ids = [...new Set(raw.map((v) => v.trim()))];
  if (ids.length + httpsPhotoCount > MAX_JOB_PHOTOS) {
    throw new ApiError(400, `A job can have at most ${MAX_JOB_PHOTOS} photos.`, 'TOO_MANY_PHOTOS');
  }
  return ids;
}

function assertClaimable(data, uid) {
  if (!data || data.kind !== 'job-photo' || !PATH_RE.test(String(data.path || ''))) {
    throw new ApiError(400, 'One of the photos was not found. Upload it again.', 'PHOTO_NOT_FOUND');
  }
  if (data.uid !== uid) {
    throw new ApiError(403, 'You can only attach photos you uploaded.', 'PHOTO_NOT_OWNED');
  }
  if (data.status !== 'pending') {
    throw new ApiError(409, 'One of the photos is already attached to a job.', 'PHOTO_ALREADY_ATTACHED');
  }
  const exp = data.expiresAt instanceof Date ? data.expiresAt
    : data.expiresAt?.toDate ? data.expiresAt.toDate() : new Date(data.expiresAt || 0);
  if (!exp.getTime() || exp.getTime() < Date.now()) {
    throw new ApiError(410, 'One of the photo uploads has expired. Upload it again.', 'PHOTO_EXPIRED');
  }
}

/** Validate ids without claiming (used before org-approval short-circuit). */
async function validatePhotoIds(uid, ids) {
  const entries = [];
  for (const id of ids) {
    const snap = await fb.db.collection('uploads').doc(id).get();
    if (!snap.exists) throw new ApiError(400, 'One of the photos was not found. Upload it again.', 'PHOTO_NOT_FOUND');
    assertClaimable(snap.data(), uid);
    entries.push({ photo_id: id, path: snap.data().path });
  }
  return entries;
}

/**
 * Create the job and claim its photos in one transaction: re-validate each
 * upload inside the transaction so concurrent creates cannot both attach
 * the same photo. Returns the job doc ref.
 */
async function createJobWithPhotos(uid, jobId, newJob, photoIds) {
  const jobRef = fb.db.collection('jobs').doc(jobId);
  await fb.db.runTransaction(async (tx) => {
    const entries = [];
    for (const id of photoIds) {
      const ref = fb.db.collection('uploads').doc(id);
      const snap = await tx.get(ref);
      if (!snap.exists) throw new ApiError(400, 'One of the photos was not found. Upload it again.', 'PHOTO_NOT_FOUND');
      assertClaimable(snap.data(), uid);
      entries.push({ ref, photo_id: id, path: snap.data().path });
    }
    tx.set(jobRef, { ...newJob, photoUploads: entries.map(({ photo_id, path: p }) => ({ photo_id, path: p })) });
    for (const e of entries) {
      tx.update(e.ref, { status: 'attached', jobId, attachedAt: nowTs() });
    }
  });
  return jobRef;
}

/** Photo entries stored on a job doc (uploaded photos only, not https). */
function jobPhotoEntries(job) {
  return (Array.isArray(job?.photoUploads) ? job.photoUploads : [])
    .filter((e) => e && PATH_RE.test(String(e.path || '')));
}

module.exports = {
  MAX_JOB_PHOTOS, PENDING_TTL_MS, registerPendingPhoto, parsePhotoIds,
  validatePhotoIds, createJobWithPhotos, jobPhotoEntries, stripImageMetadata,
};
