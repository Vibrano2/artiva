'use strict';
/**
 * Batch 10: artisan detail data. Every number here is counted from real
 * records (jobs, quotes, ratings, services, payments, wallet ledger).
 * No estimated analytics: a rate with no denominator is null, and the
 * app shows an honest empty state instead of a made-up percentage.
 * All endpoints are own-only; the artisan is always the signed-in uid.
 */
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { toIso } = require('../utils/helpers');
const Batch8 = require('./batch8');
const { removeUpload } = require('../middleware/upload');

const SCAN = 500;
async function rows(collection, field, uid) {
  const snap = await fb.db.collection(collection).where(field, '==', uid).limit(SCAN).get();
  return { docs: snap.docs.map((d) => ({ id: d.id, ...d.data() })), truncated: snap.docs.length >= SCAN };
}
async function loadProfile(uid) {
  const snap = await fb.db.collection('artisanProfiles').doc(uid).get();
  if (!snap.exists) throw new ApiError(404, 'Artisan profile not found. Register first.', 'ARTISAN_NOT_FOUND');
  return snap.data();
}
const isDemo = (p) => p.isDemo === true || p.is_demo === true || p.verificationStatus === 'demo';
const rate = (num, den) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);

/* ---------------- Service performance (real counts only) ---------------- */

async function performance(uid) {
  const profile = await loadProfile(uid);
  const [jobs, quotes, ratings, services, payments] = await Promise.all([
    rows('jobs', 'artisanId', uid),
    rows('quotes', 'artisanId', uid),
    rows('ratings', 'artisanId', uid),
    rows('artisanServices', 'artisanId', uid),
    rows('payments', 'artisanId', uid),
  ]);
  const byStatus = {};
  for (const j of jobs.docs) byStatus[j.status || 'unknown'] = (byStatus[j.status || 'unknown'] || 0) + 1;
  const completed = byStatus.completed || 0;
  const cancelled = byStatus.cancelled || 0;
  const active = (byStatus.matched || 0) + (byStatus.in_progress || 0);
  const submitted = quotes.docs.filter((q) => ['active', 'accepted', 'declined', 'withdrawn', 'expired'].includes(q.status)).length;
  const accepted = quotes.docs.filter((q) => q.status === 'accepted').length;
  const scores = ratings.docs.map((r) => Number(r.score)).filter((n) => n >= 1 && n <= 5);
  let heldKobo = 0; let releasedKobo = 0;
  for (const p of payments.docs) {
    if (['HELD', 'DISBURSED_PARTIAL', 'RELEASING'].includes(p.escrowStatus)) {
      heldKobo += Math.max(0, Math.round(Number(p.artisanLaborKobo ?? (Number(p.artisanLabor || 0) * 100)) || 0)
        - Math.round(Number(p.proformaDisbursedTotalKobo ?? (Number(p.proformaDisbursedTotal || 0) * 100)) || 0));
    }
    if (p.escrowStatus === 'RELEASED') {
      releasedKobo += Math.round(Number(p.artisanNetLaborKobo ?? (Number(p.artisanNetLabor || 0) * 100)) || 0);
    }
  }
  const serviceViews = services.docs.map((s) => {
    const booked = jobs.docs.filter((j) => j.artisanServiceId === s.id);
    return {
      id: s.id, title: s.title || '', status: s.status || 'draft',
      price_kobo: s.priceKobo ?? (s.price != null ? Math.round(Number(s.price) * 100) : null),
      bookings: booked.length,
      completed_bookings: booked.filter((j) => j.status === 'completed').length,
      rejection_reason: s.rejectionReason || null,
    };
  }).sort((a, b) => b.bookings - a.bookings);
  return {
    is_demo: isDemo(profile),
    profile_views: Number(profile.profileViews || 0),
    jobs: { total: jobs.docs.length, active, completed, cancelled, by_status: byStatus },
    completion_rate_percent: rate(completed, completed + cancelled),
    quotes: { submitted, accepted, win_rate_percent: rate(accepted, submitted) },
    reviews: {
      count: scores.length,
      average: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null,
    },
    money: { held_kobo: heldKobo, released_kobo: releasedKobo, payouts_paused: true },
    services: serviceViews,
    truncated: jobs.truncated || quotes.truncated || payments.truncated,
    note: 'Counts come from your real Artiva records. Rates show only when there is real activity to measure.',
  };
}

/* ---------------- Onboarding / verification detail ---------------- */

async function onboarding(uid) {
  const profile = await loadProfile(uid);
  const userSnap = await fb.db.collection('users').doc(uid).get();
  const user = userSnap.exists ? userSnap.data() : {};
  const quals = await rows('artisanQualifications', 'artisanId', uid).catch(() => ({ docs: [] }));
  const status = profile.verificationStatus || profile.verification_status
    || (isDemo(profile) ? 'demo' : (profile.isVerified || profile.verified ? 'approved' : 'pending'));
  const steps = [
    { key: 'phone', label: 'Phone number verified', done: Boolean(user.phoneVerified || user.phone_number || user.phone) },
    { key: 'profile', label: 'Profile details added', done: Boolean(profile.trade && (profile.city || profile.location?.city)) },
    { key: 'id', label: 'ID document on file', done: Boolean(profile.idDocumentPath || profile.id_document_path || profile.idUploadedAt) },
    { key: 'bank', label: 'Bank account verified', done: Boolean(profile.bankVerified || profile.bank_verified || user.bankVerified) },
    { key: 'portfolio', label: 'Work photos added', done: (profile.portfolioPhotos || profile.work_photos || []).length > 0 },
    { key: 'qualification', label: 'Qualification approved', done: quals.docs.some((q) => q.status === 'approved') },
    { key: 'approved', label: 'Approved to receive jobs', done: status === 'approved' },
  ];
  return {
    is_demo: isDemo(profile),
    verification_status: status,
    rejection_reason: profile.rejectionReason || profile.rejection_reason || null,
    additional_info_request: profile.additionalInfoRequest || null,
    id_uploaded: steps.find((s) => s.key === 'id').done,
    trade: profile.trade || null,
    steps,
    steps_done: steps.filter((s) => s.done).length,
    steps_total: steps.length,
    can_receive_jobs: status === 'approved' && !isDemo(profile) && profile.paused !== true,
    note: isDemo(profile)
      ? 'This is a DEMO listing for testing. It is not a verified artisan.'
      : 'Your ID and qualification documents stay private. Clients only see approved titles.',
  };
}

/* ---------------- Calendar conflicts (real overlaps) ---------------- */

function jobWindow(j) {
  const startRaw = j.scheduledAt || j.scheduled_at || j.scheduledDate || j.date;
  const start = startRaw ? new Date(startRaw) : null;
  if (!start || Number.isNaN(start.getTime())) return null;
  const mins = Number(j.durationMinutes || j.duration_minutes || 120);
  return { start, end: new Date(start.getTime() + (Number.isFinite(mins) && mins > 0 ? mins : 120) * 60000) };
}

async function calendarConflicts(uid) {
  const profile = await loadProfile(uid);
  const jobs = await rows('jobs', 'artisanId', uid);
  const scheduled = jobs.docs
    .filter((j) => ['matched', 'in_progress'].includes(j.status))
    .map((j) => ({ job: j, win: jobWindow(j) }))
    .filter((x) => x.win)
    .sort((a, b) => a.win.start - b.win.start);
  const conflicts = [];
  for (let i = 0; i < scheduled.length; i++) {
    for (let k = i + 1; k < scheduled.length; k++) {
      const a = scheduled[i]; const b = scheduled[k];
      if (b.win.start >= a.win.end) break;
      conflicts.push({
        job_a: { id: a.job.id, title: a.job.title || a.job.trade || 'Job', starts_at: a.win.start.toISOString(), ends_at: a.win.end.toISOString() },
        job_b: { id: b.job.id, title: b.job.title || b.job.trade || 'Job', starts_at: b.win.start.toISOString(), ends_at: b.win.end.toISOString() },
      });
    }
  }
  const blocked = Array.isArray(profile.blockedDates) ? profile.blockedDates : [];
  const blockedClashes = scheduled
    .filter(({ win }) => blocked.includes(win.start.toISOString().slice(0, 10)))
    .map(({ job, win }) => ({ job_id: job.id, title: job.title || job.trade || 'Job', date: win.start.toISOString().slice(0, 10) }));
  return {
    scheduled_jobs: scheduled.length,
    conflicts,
    blocked_date_clashes: blockedClashes,
    note: conflicts.length || blockedClashes.length
      ? 'These bookings overlap. Reschedule one of them with the client before the day.'
      : 'No overlapping bookings found in your scheduled jobs.',
  };
}

/* ---------------- Wallet detail (own ledger / withdrawal) ---------------- */

async function walletTransaction(uid, entryId) {
  const snap = await fb.db.collection('walletLedger').doc(String(entryId || '')).get();
  if (!snap.exists || snap.data().uid !== uid) {
    throw new ApiError(404, 'Transaction not found', 'TRANSACTION_NOT_FOUND');
  }
  const e = snap.data();
  return {
    id: snap.id, type: e.type || e.kind || 'transaction',
    amount_kobo: e.amountKobo ?? e.amount_kobo ?? null,
    balance_after_kobo: e.balanceAfterKobo ?? null,
    status: e.status || 'completed',
    reference: e.reference || e.paymentReference || null,
    job_id: e.jobId || null,
    note: e.note || e.description || null,
    created_at: toIso(e.createdAt),
  };
}

async function withdrawalDetail(uid, withdrawalId) {
  const snap = await fb.db.collection('walletWithdrawals').doc(String(withdrawalId || '')).get();
  if (!snap.exists || snap.data().uid !== uid) {
    throw new ApiError(404, 'Withdrawal not found', 'WITHDRAWAL_NOT_FOUND');
  }
  const w = snap.data();
  return {
    id: snap.id,
    amount_kobo: w.amountKobo ?? w.amount_kobo ?? null,
    status: w.status || 'pending',
    bank_name: w.bankName || w.bank_name || null,
    account_number_last4: w.accountNumberLast4 || w.account_number_last4 || null,
    review_reason: w.reviewReason || w.rejectionReason || null,
    reference: w.reference || w.transferReference || null,
    created_at: toIso(w.createdAt), updated_at: toIso(w.updatedAt),
    payouts_paused: true,
    note: 'Bank payouts are paused while the payment account is upgraded. Approved withdrawals stay pending and no money reaches your bank until payouts resume.',
  };
}

/* ---------------- Progress evidence delete (uploader only) ---------------- */

async function deleteProgressEvidence(jobId, evidenceId, uid, { isAdmin = false } = {}) {
  const ref = fb.db.collection('jobs').doc(String(jobId || ''));
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
  const job = snap.data();
  if (!isAdmin && job.clientId !== uid && job.artisanId !== uid) {
    throw new ApiError(403, 'Only the client and artisan on this job can manage progress evidence.', 'PERMISSION_DENIED');
  }
  const entries = Batch8.evidenceEntries(job);
  const entry = entries.find((e) => e.id === evidenceId);
  if (!entry) throw new ApiError(404, 'Progress photo not found', 'EVIDENCE_NOT_FOUND');
  if (!isAdmin && entry.uid !== uid) {
    throw new ApiError(403, 'Only the person who uploaded this photo can delete it.', 'PERMISSION_DENIED');
  }
  if (job.openDisputeId) {
    throw new ApiError(409, 'A dispute is open on this job. Evidence cannot be deleted until the dispute is decided.', 'DISPUTE_FROZEN');
  }
  const kept = entries.filter((e) => e.id !== evidenceId);
  await ref.update({ progressEvidence: kept, updatedAt: fb.FieldValue.serverTimestamp() });
  removeUpload(entry.path);
  return { deleted: evidenceId, evidence: Batch8.evidenceEntries({ progressEvidence: kept }).map((e, index) => ({
    id: e.id, index, stage: e.stage || 'in_progress', caption: e.caption || '',
    uploaded_by: e.uid, created_at: e.createdAt || null,
  })) };
}

module.exports = {
  performance, onboarding, calendarConflicts,
  walletTransaction, withdrawalDetail, deleteProgressEvidence,
};
