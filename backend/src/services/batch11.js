'use strict';
/**
 * Batch 11: variation top-up checkout, free pre-acceptance enquiry chat,
 * referral detail.
 *
 * Money rules (top-up): the main escrow payment is never touched. A
 * top-up is its own record in variationTopups, charged separately via
 * Paystack, and only a backend Paystack verify/webhook confirmation
 * (exact reference, NGN, exact kobo) moves it to held and approves the
 * variation. The client app can never confirm its own payment. The
 * accepted quote and locked job value stay exactly as agreed; held
 * top-ups accumulate on job.topupHeldKobo as their own line.
 */
const crypto = require('crypto');
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { toIso, notify, isListableArtisan } = require('../utils/helpers');
const { PaystackService } = require('./paystack');
const { assertNoContactDetails, scrubContact } = require('./accountExtras');

const now = () => fb.FieldValue.serverTimestamp();
const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const TOPUP_PREFIX = 'artiva_topup_';
const TOPUP_TTL_MS = 30 * 60 * 1000;
const ENQUIRY_MAX_PER_HOUR = 20;
const ENQUIRY_MAX_THREADS_PER_DAY = 10;

/* ---------------- Variation top-up ---------------- */

function topupView(id, d = {}) {
  return {
    id, reference: id, job_id: d.jobId, variation_id: d.variationId,
    amount_kobo: Number(d.amountKobo || 0), amount: Number(d.amountKobo || 0) / 100,
    commission_kobo: Number(d.commissionKobo || 0),
    artisan_share_kobo: Number(d.artisanShareKobo || 0),
    commission_percent: d.commissionPercent ?? null,
    status: d.status || 'pending', escrow_status: d.escrowStatus || 'pending',
    authorization_url: d.authorizationUrl || null,
    expires_at: d.expiresAt || null,
    created_at: toIso(d.createdAt), paid_at: toIso(d.paidAt),
  };
}

async function loadVariation(jobId, variationId) {
  const jobRef = fb.db.collection('jobs').doc(jobId);
  const jobSnap = await jobRef.get();
  if (!jobSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
  const varRef = fb.db.collection('jobVariations').doc(variationId);
  const varSnap = await varRef.get();
  if (!varSnap.exists || varSnap.data().jobId !== jobId) {
    throw new ApiError(404, 'Additional work request not found', 'VARIATION_NOT_FOUND');
  }
  return { jobRef, job: jobSnap.data(), varRef, variation: varSnap.data() };
}

function assertTopupPayable(job, variation) {
  if (!['matched', 'in_progress'].includes(job.status)) {
    throw new ApiError(409, `Job is ${job.status}; a top-up cannot be paid.`, 'JOB_NOT_ACTIVE');
  }
  if (!['HELD', 'DISBURSED_PARTIAL'].includes(job.escrowStatus || '')) {
    throw new ApiError(409, 'Top-up is only for jobs whose payment is already held. Approve additional work before checkout instead.', 'TOPUP_NOT_NEEDED');
  }
  if (job.openDisputeId) throw new ApiError(409, 'This job is frozen by an open dispute.', 'DISPUTE_FROZEN');
  if (variation.status !== 'pending') {
    throw new ApiError(409, `This additional work request is already ${variation.status}.`, 'VARIATION_CLOSED');
  }
  const amountKobo = Math.round(Number(variation.amountKobo || 0));
  if (!Number.isInteger(amountKobo) || amountKobo <= 0) {
    throw new ApiError(400, 'Additional work amount is invalid.', 'INVALID_AMOUNT');
  }
  return amountKobo;
}

/**
 * Start (or reuse) a separate top-up checkout. Nothing is approved and
 * no held money changes here; approval happens only on confirmation.
 */
async function initializeVariationTopup(jobId, variationId, uid, body = {}) {
  const { job, variation } = await loadVariation(jobId, variationId);
  if (job.clientId !== uid) {
    throw new ApiError(403, 'Only the client can pay the top-up for additional work.', 'PERMISSION_DENIED');
  }
  const amountKobo = assertTopupPayable(job, variation);
  if (PaystackService.isLiveMode() && (job.demoArtisan === true || job.demo_artisan === true)) {
    throw new ApiError(409, 'Demo artisans cannot take real payments. Demo checkout is available in test mode only.', 'DEMO_PAYMENT_BLOCKED_LIVE');
  }
  let email = clean(body.email, 200);
  if (!email) {
    const userSnap = await fb.db.collection('users').doc(uid).get();
    email = userSnap.exists ? clean(userSnap.data().email, 200) : '';
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new ApiError(400, 'An email address is required for the payment receipt.', 'EMAIL_REQUIRED');
  }
  // Idempotent: reuse an unexpired pending checkout for this variation.
  const prior = await fb.db.collection('variationTopups').where('variationId', '==', variationId).limit(20).get();
  for (const doc of prior.docs) {
    const p = doc.data();
    if (p.status === 'pending' && p.authorizationUrl
      && Number(p.amountKobo) === amountKobo
      && p.expiresAt && new Date(p.expiresAt) > new Date()) {
      return { ...topupView(doc.id, p), reused: true };
    }
    if (p.status === 'paid') {
      throw new ApiError(409, 'This top-up has already been paid.', 'TOPUP_ALREADY_PAID');
    }
  }
  // Commission snapshot from the main held payment, so the top-up settles
  // at the same rate the job was funded under. Default Free 10%.
  let commissionPercent = 10;
  if (job.paymentReference) {
    const paySnap = await fb.db.collection('payments').doc(job.paymentReference).get();
    if (paySnap.exists && Number.isFinite(Number(paySnap.data().commissionPercent))) {
      commissionPercent = Number(paySnap.data().commissionPercent);
    }
  }
  const commissionKobo = Math.round((amountKobo * commissionPercent) / 100);
  const reference = `${TOPUP_PREFIX}${crypto.randomBytes(16).toString('hex')}`;
  const expiresAt = new Date(Date.now() + TOPUP_TTL_MS).toISOString();
  const ref = fb.db.collection('variationTopups').doc(reference);
  const data = {
    reference, type: 'variation_topup', jobId, variationId,
    clientId: uid, artisanId: job.artisanId,
    amountKobo, commissionKobo, artisanShareKobo: amountKobo - commissionKobo,
    commissionPercent, currency: 'NGN',
    status: 'pending', escrowStatus: 'pending', expiresAt,
    authorizationUrl: null, accessCode: null,
    createdAt: now(), updatedAt: now(),
  };
  await ref.set(data);
  let paystackData;
  try {
    const frontend = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
    paystackData = await PaystackService.initializePayment({
      email, amountInKobo: amountKobo, reference,
      metadata: { kind: 'variation_topup', jobId, variationId, clientId: uid, artisanId: job.artisanId },
      callbackUrl: frontend ? `${frontend}/?reference=${reference}` : undefined,
    });
  } catch (err) {
    await ref.update({ status: 'failed', escrowStatus: 'failed', updatedAt: now() }).catch(() => {});
    throw err;
  }
  await ref.update({
    authorizationUrl: paystackData.authorization_url || null,
    accessCode: paystackData.access_code || null, updatedAt: now(),
  }).catch(() => {});
  return topupView(reference, { ...data, authorizationUrl: paystackData.authorization_url || null, createdAt: new Date() });
}

/**
 * Confirm a top-up from a backend-verified Paystack transaction only.
 * Exact amount/currency/reference; idempotent replay; a paid top-up
 * whose variation/job can no longer accept it is recorded for refund
 * reconciliation instead of silently approving anything.
 */
async function confirmVariationTopup(reference, paystackTx) {
  if (!paystackTx || paystackTx.status !== 'success') {
    throw new ApiError(400, 'Paystack transaction is not successful.', 'PAYMENT_NOT_SUCCESSFUL');
  }
  if (paystackTx.currency !== 'NGN') throw new ApiError(400, `Unexpected currency ${paystackTx.currency}`, 'CURRENCY_MISMATCH');
  if (paystackTx.reference && paystackTx.reference !== reference) {
    throw new ApiError(400, 'Paystack reference does not match this top-up.', 'REFERENCE_MISMATCH');
  }
  const paidKobo = Math.round(Number(paystackTx.amount));
  const ref = fb.db.collection('variationTopups').doc(reference);
  let outcome = null;
  await fb.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new ApiError(404, 'Top-up reference not found', 'TOPUP_NOT_FOUND');
    const topup = snap.data();
    if (paidKobo !== Number(topup.amountKobo)) {
      throw new ApiError(400, 'Paid amount does not match the top-up amount.', 'AMOUNT_MISMATCH');
    }
    if (topup.status === 'paid') { outcome = { ...topupView(reference, topup), already_paid: true }; return; }
    if (topup.status !== 'pending') {
      throw new ApiError(409, `Top-up is ${topup.status} and cannot be marked paid.`, 'TOPUP_NOT_PAYABLE');
    }
    const jobRef = fb.db.collection('jobs').doc(topup.jobId);
    const varRef = fb.db.collection('jobVariations').doc(topup.variationId);
    const [jobSnap, varSnap] = await Promise.all([tx.get(jobRef), tx.get(varRef)]);
    const job = jobSnap.exists ? jobSnap.data() : null;
    const variation = varSnap.exists ? varSnap.data() : null;
    const acceptable = job && variation
      && ['matched', 'in_progress'].includes(job.status)
      && ['HELD', 'DISBURSED_PARTIAL'].includes(job.escrowStatus || '')
      && !job.openDisputeId
      && variation.status === 'pending'
      && Math.round(Number(variation.amountKobo || 0)) === Number(topup.amountKobo);
    if (!acceptable) {
      // Money arrived but the work can no longer be approved: record it
      // plainly for refund reconciliation. Nothing is approved.
      tx.update(ref, {
        status: 'paid_unapplied', escrowStatus: 'refund_reconciliation',
        cashPaidKobo: paidKobo, paystackTransactionId: paystackTx.id || null,
        paidAt: now(), updatedAt: now(),
      });
      outcome = { ...topupView(reference, { ...topup, status: 'paid_unapplied', escrowStatus: 'refund_reconciliation' }), reconciliation_required: true };
      return;
    }
    tx.update(ref, {
      status: 'paid', escrowStatus: 'HELD', cashPaidKobo: paidKobo,
      paystackTransactionId: paystackTx.id || null, paidAt: now(), updatedAt: now(),
    });
    tx.update(varRef, {
      status: 'approved', paymentStatus: 'topup_held', topupReference: reference,
      respondedAt: now(), updatedAt: now(),
    });
    tx.update(jobRef, {
      approvedVariationsKobo: Number(job.approvedVariationsKobo || 0) + Number(topup.amountKobo),
      topupHeldKobo: Number(job.topupHeldKobo || 0) + Number(topup.amountKobo),
      variationHistory: [...(Array.isArray(job.variationHistory) ? job.variationHistory : []),
        { variation_id: topup.variationId, amount_kobo: Number(topup.amountKobo), approved_by: topup.clientId, topup_reference: reference, at: new Date().toISOString() }].slice(-20),
      updatedAt: now(),
    });
    outcome = { ...topupView(reference, { ...topup, status: 'paid', escrowStatus: 'HELD' }), artisan_id: topup.artisanId, job_trade: job.trade };
  });
  if (outcome && outcome.status === 'paid' && !outcome.already_paid && outcome.artisan_id) {
    await notify(outcome.artisan_id, {
      type: 'variation_topup_held',
      message: `The client paid the separate top-up for the additional work on the ${outcome.job_trade || ''} job. The top-up is held in escrow. Payouts are currently paused.`,
      jobId: outcome.job_id,
    }).catch(() => {});
  }
  if (outcome && outcome.reconciliation_required) {
    Logger.error(`Variation top-up ${reference} paid but unapplied; refund reconciliation required`);
  }
  return outcome;
}

/** Owner/artisan verify: backend asks Paystack, client claim is ignored. */
async function verifyVariationTopup(reference, uid) {
  const snap = await fb.db.collection('variationTopups').doc(reference).get();
  if (!snap.exists) throw new ApiError(404, 'Top-up reference not found', 'TOPUP_NOT_FOUND');
  const topup = snap.data();
  if (topup.clientId !== uid && topup.artisanId !== uid) {
    throw new ApiError(403, 'You do not have access to this top-up.', 'PERMISSION_DENIED');
  }
  if (topup.status === 'paid') return { ...topupView(reference, topup), verified_status: 'success' };
  const paystackData = await PaystackService.verifyTransaction(reference);
  if (paystackData.status === 'success') {
    const confirmed = await confirmVariationTopup(reference, paystackData);
    return { ...confirmed, verified_status: 'success' };
  }
  return { ...topupView(reference, topup), verified_status: paystackData.status || 'pending' };
}

async function handleTopupWebhookEvent(event) {
  const reference = event?.data?.reference || '';
  if (event?.event !== 'charge.success' || !String(reference).startsWith(TOPUP_PREFIX)) {
    return { handled: false };
  }
  const result = await confirmVariationTopup(reference, event.data);
  return { handled: true, processed: true, topup_status: result.status, reference };
}

async function listVariationTopups(jobId, uid) {
  const jobSnap = await fb.db.collection('jobs').doc(jobId).get();
  if (!jobSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
  const job = jobSnap.data();
  if (job.clientId !== uid && job.artisanId !== uid) {
    throw new ApiError(403, 'You are not a participant in this job.', 'PERMISSION_DENIED');
  }
  const snap = await fb.db.collection('variationTopups').where('jobId', '==', jobId).limit(50).get();
  const rows = snap.docs.map((d) => topupView(d.id, d.data()));
  rows.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  return rows;
}

/* ---------------- Free pre-acceptance enquiry chat ---------------- */
/**
 * A client can ask a listable artisan a question before booking. This is
 * not a job chat: no contact details (blocked, not scrubbed silently),
 * rate limited, artisan can close the thread, blocked users cannot
 * enquire, and nothing here creates a booking or moves money.
 */
function enquiryId(clientId, artisanId) { return `${clientId}_${artisanId}`; }

function enquiryView(id, d = {}, uid) {
  return {
    id, client_id: d.clientId, artisan_id: d.artisanId,
    artisan_name: d.artisanName || null, trade: d.trade || null,
    is_demo: d.isDemo === true,
    status: d.status || 'open',
    last_message: d.lastMessage || '', last_sender: d.lastSender || null,
    last_at: toIso(d.lastAt), message_count: Number(d.messageCount || 0),
    unread: uid === d.clientId ? Number(d.unreadForClient || 0) : Number(d.unreadForArtisan || 0),
    created_at: toIso(d.createdAt),
  };
}

async function sendEnquiryMessage(uid, artisanId, body = {}) {
  const target = clean(artisanId, 128);
  if (!target) throw new ApiError(400, 'artisan_id is required', 'ARTISAN_ID_REQUIRED');
  if (target === uid) throw new ApiError(400, 'You cannot enquire with yourself.', 'SELF_ENQUIRY');
  const text = clean(body.text ?? body.message, 1000);
  if (!text) throw new ApiError(400, 'text is required', 'MESSAGE_REQUIRED');
  assertNoContactDetails(text);
  const profileSnap = await fb.db.collection('artisanProfiles').doc(target).get();
  if (!profileSnap.exists || !isListableArtisan(profileSnap.data())) {
    throw new ApiError(404, 'Artisan profile not found', 'ARTISAN_NOT_FOUND');
  }
  const profile = profileSnap.data();
  if (profile.accountPaused === true || profile.account_paused === true) {
    throw new ApiError(409, 'This artisan is not receiving enquiries right now.', 'ARTISAN_PAUSED');
  }
  // Block check both ways (safety blocks collection from Batch 2/9).
  const blocks = await fb.db.collection('userBlocks').where('blockerId', 'in', [uid, target]).limit(100).get().catch(() => ({ docs: [] }));
  const blocked = blocks.docs.some((d) => {
    const b = d.data();
    return (b.blockerId === uid && b.blockedId === target) || (b.blockerId === target && b.blockedId === uid);
  });
  if (blocked) throw new ApiError(403, 'Enquiries are not available with this user.', 'ENQUIRY_BLOCKED');

  const id = enquiryId(uid, target);
  const ref = fb.db.collection('enquiries').doc(id);
  const snap = await ref.get();
  const existing = snap.exists ? snap.data() : null;
  if (existing && existing.status === 'closed') {
    throw new ApiError(409, 'This enquiry was closed by the artisan. Post a job to continue.', 'ENQUIRY_CLOSED');
  }
  const hourAgo = Date.now() - 60 * 60 * 1000;
  const recent = (existing?.clientSendTimes || []).filter((t) => t > hourAgo);
  if (recent.length >= ENQUIRY_MAX_PER_HOUR) {
    throw new ApiError(429, 'Too many enquiry messages. Please wait before sending more.', 'ENQUIRY_RATE_LIMIT');
  }
  if (!existing) {
    const mine = await fb.db.collection('enquiries').where('clientId', '==', uid).limit(100).get();
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const today = mine.docs.filter((d) => {
      const c = d.data().createdAt;
      const ms = c?.toDate ? c.toDate().getTime() : (c ? new Date(c).getTime() : 0);
      return ms > dayAgo;
    }).length;
    if (today >= ENQUIRY_MAX_THREADS_PER_DAY) {
      throw new ApiError(429, 'You have started many enquiries today. Please wait, or post a job.', 'ENQUIRY_RATE_LIMIT');
    }
  }
  const message = {
    id: `enq_${crypto.randomBytes(8).toString('hex')}`,
    senderId: uid, senderRole: 'client', text: scrubContact(text),
    createdAt: new Date().toISOString(),
  };
  const data = {
    clientId: uid, artisanId: target,
    artisanName: profile.name || [profile.first_name, profile.last_name].filter(Boolean).join(' ') || null,
    trade: profile.trade || null,
    isDemo: profile.isDemo === true || profile.is_demo === true,
    status: 'open',
    messages: [...(existing?.messages || []), message].slice(-100),
    messageCount: Number(existing?.messageCount || 0) + 1,
    lastMessage: message.text.slice(0, 140), lastSender: uid, lastAt: now(),
    unreadForArtisan: Number(existing?.unreadForArtisan || 0) + 1,
    unreadForClient: Number(existing?.unreadForClient || 0),
    clientSendTimes: [...recent, Date.now()].slice(-ENQUIRY_MAX_PER_HOUR),
    createdAt: existing?.createdAt || now(), updatedAt: now(),
  };
  await ref.set(data, { merge: true });
  await notify(target, {
    type: 'enquiry_received',
    message: 'A client sent you a free enquiry before booking. Reply in the app. Keep contact details inside Artiva.',
  }).catch(() => {});
  return { enquiry: enquiryView(id, { ...data, lastAt: new Date() }, uid), message };
}

async function replyEnquiry(uid, id, body = {}) {
  const ref = fb.db.collection('enquiries').doc(clean(id, 256));
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Enquiry not found', 'ENQUIRY_NOT_FOUND');
  const d = snap.data();
  if (d.artisanId !== uid && d.clientId !== uid) {
    throw new ApiError(403, 'You are not part of this enquiry.', 'PERMISSION_DENIED');
  }
  if (d.artisanId === uid) return sendArtisanReply(ref, d, uid, body);
  // Client continuing an existing thread goes through the same guards.
  return sendEnquiryMessage(uid, d.artisanId, body);
}

async function sendArtisanReply(ref, d, uid, body) {
  if (d.status === 'closed') throw new ApiError(409, 'This enquiry is closed.', 'ENQUIRY_CLOSED');
  const text = clean(body.text ?? body.message, 1000);
  if (!text) throw new ApiError(400, 'text is required', 'MESSAGE_REQUIRED');
  assertNoContactDetails(text);
  const message = {
    id: `enq_${crypto.randomBytes(8).toString('hex')}`,
    senderId: uid, senderRole: 'artisan', text: scrubContact(text),
    createdAt: new Date().toISOString(),
  };
  const data = {
    messages: [...(d.messages || []), message].slice(-100),
    messageCount: Number(d.messageCount || 0) + 1,
    lastMessage: message.text.slice(0, 140), lastSender: uid, lastAt: now(),
    unreadForClient: Number(d.unreadForClient || 0) + 1, unreadForArtisan: 0,
    updatedAt: now(),
  };
  await ref.set(data, { merge: true });
  await notify(d.clientId, {
    type: 'enquiry_reply',
    message: 'The artisan replied to your enquiry. Open the app to read it.',
  }).catch(() => {});
  return { enquiry: enquiryView(ref.id, { ...d, ...data, lastAt: new Date() }, uid), message };
}

async function listEnquiries(uid) {
  const [asClient, asArtisan] = await Promise.all([
    fb.db.collection('enquiries').where('clientId', '==', uid).limit(100).get(),
    fb.db.collection('enquiries').where('artisanId', '==', uid).limit(100).get(),
  ]);
  const rows = [...asClient.docs, ...asArtisan.docs].map((d) => enquiryView(d.id, d.data(), uid));
  rows.sort((a, b) => String(b.last_at || '').localeCompare(String(a.last_at || '')));
  return rows;
}

async function getEnquiry(uid, id) {
  const ref = fb.db.collection('enquiries').doc(clean(id, 256));
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Enquiry not found', 'ENQUIRY_NOT_FOUND');
  const d = snap.data();
  if (d.clientId !== uid && d.artisanId !== uid) {
    throw new ApiError(403, 'You are not part of this enquiry.', 'PERMISSION_DENIED');
  }
  await ref.set(uid === d.clientId ? { unreadForClient: 0 } : { unreadForArtisan: 0 }, { merge: true }).catch(() => {});
  return {
    ...enquiryView(ref.id, d, uid), unread: 0,
    messages: (d.messages || []).map((m) => ({
      id: m.id, sender_id: m.senderId, sender_role: m.senderRole,
      mine: m.senderId === uid, text: m.text, created_at: m.createdAt,
    })),
  };
}

async function closeEnquiry(uid, id) {
  const ref = fb.db.collection('enquiries').doc(clean(id, 256));
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Enquiry not found', 'ENQUIRY_NOT_FOUND');
  const d = snap.data();
  if (d.artisanId !== uid && d.clientId !== uid) {
    throw new ApiError(403, 'You are not part of this enquiry.', 'PERMISSION_DENIED');
  }
  await ref.set({ status: 'closed', closedBy: uid, updatedAt: now() }, { merge: true });
  return { ...enquiryView(ref.id, { ...d, status: 'closed' }, uid) };
}

/* ---------------- Referral detail ---------------- */
/** Own referral history, privacy-safe: no names, phones or emails of
 * invited people, only status and dates. Reward is the real configured
 * amount (owner set ₦1,000); unconfigured shows tracking-only honestly. */
async function referralDetail(uid) {
  const Referrals = require('./referrals');
  const summary = await Referrals.referralSummary(uid);
  const snap = await fb.db.collection('users').where('referredByUid', '==', uid).limit(200).get();
  const invites = snap.docs.map((d) => {
    const u = d.data();
    return {
      status: u.referralQualifiedAt ? 'qualified' : 'signed_up',
      signed_up_at: toIso(u.referredAt),
      qualified_at: toIso(u.referralQualifiedAt),
      reward_kobo: Number(u.referralRewardKobo || 0),
      reward_status: u.referralRewardStatus || (u.referralQualifiedAt ? 'tracking_only' : 'pending_first_job'),
    };
  });
  invites.sort((a, b) => String(b.signed_up_at || '').localeCompare(String(a.signed_up_at || '')));
  const creditedKobo = invites
    .filter((i) => i.reward_status === 'credited')
    .reduce((sum, i) => sum + i.reward_kobo, 0);
  return { ...summary, invites, credited_kobo: creditedKobo, credited_naira: creditedKobo / 100 };
}

module.exports = {
  TOPUP_PREFIX, topupView,
  initializeVariationTopup, confirmVariationTopup, verifyVariationTopup,
  handleTopupWebhookEvent, listVariationTopups,
  sendEnquiryMessage, replyEnquiry, listEnquiries, getEnquiry, closeEnquiry,
  referralDetail,
};
