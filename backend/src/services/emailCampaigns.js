'use strict';
/**
 * Email campaign sender (docs/EMAIL_CAMPAIGNS.md).
 *
 * Marketing email ONLY. Every recipient must pass Consent.canSendMarketing
 * (explicit email opt-in, default off + not on the suppression list) at
 * queue time AND again at send time — an unsubscribe between queueing and
 * sending always wins. Every message carries a signed per-recipient
 * unsubscribe link (Consent.makeUnsubscribeToken); with no unsubscribe
 * secret configured, queueing refuses (a marketing email without a working
 * unsubscribe is never sent). SMTP unconfigured = 503, nothing sent.
 *
 * Flow: draft -> preview / test-send (admin's own inbox only) -> queue
 * (deliveries created for eligible recipients) -> process in rate-limited
 * batches (admin endpoint + cron) -> completed with honest counts.
 * Deliveries store uid + email hash, never the raw address; the address is
 * resolved from users/{uid} at send time.
 */
const fb = require('../config/firebase');
const Consent = require('./consent');
const Mailer = require('./mailer');
const { auditAdmin } = require('./adminAudit');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');

const SEGMENTS = ['clients', 'artisans', 'all'];
const MAX_AUDIENCE_SCAN = 5000;
const now = () => fb.FieldValue.serverTimestamp();

let sleepImpl = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function ratePerMinute() {
  const n = Number(process.env.EMAIL_CAMPAIGN_RATE_PER_MINUTE);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 600) : 20;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function unsubscribeUrl(token) {
  const frontend = (process.env.FRONTEND_URL || 'https://myartiva.app').replace(/\/$/, '');
  return `${frontend}/unsubscribe?token=${encodeURIComponent(token)}`;
}

/** Render campaign body (plain text authored by admin) to text + HTML. */
function renderEmail({ subject, bodyText, unsubscribeLink }) {
  const paragraphs = String(bodyText).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const text = [
    ...paragraphs,
    '—',
    'You are receiving this because you opted in to Artiva marketing email.',
    `Unsubscribe: ${unsubscribeLink}`,
  ].join('\n\n');
  const html = [
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#0E3B40;line-height:1.55">',
    ...paragraphs.map((p) => `<p>${escapeHtml(p).replaceAll('\n', '<br>')}</p>`),
    '<hr style="border:none;border-top:1px solid #d7e3e4;margin:24px 0">',
    '<p style="font-size:12px;color:#5b7377">You are receiving this because you opted in to '
      + 'Artiva marketing email. Transactional messages about your own jobs are unaffected by '
      + `unsubscribing.<br><a href="${escapeHtml(unsubscribeLink)}">Unsubscribe from marketing email</a></p>`,
    '</div>',
  ].join('\n');
  return { subject, text, html };
}

function validateCampaignInput({ subject, bodyText, segment }) {
  const cleanSubject = String(subject || '').trim();
  const cleanBody = String(bodyText || '').trim();
  if (cleanSubject.length < 3 || cleanSubject.length > 150) {
    throw new ApiError(400, 'Subject must be 3–150 characters.', 'INVALID_CAMPAIGN');
  }
  if (cleanBody.length < 10 || cleanBody.length > 10000) {
    throw new ApiError(400, 'Body must be 10–10,000 characters.', 'INVALID_CAMPAIGN');
  }
  if (!SEGMENTS.includes(segment)) {
    throw new ApiError(400, `segment must be one of: ${SEGMENTS.join(', ')}`, 'INVALID_CAMPAIGN');
  }
  return { subject: cleanSubject, bodyText: cleanBody, segment };
}

function campaignView(id, data) {
  return {
    id,
    subject: data.subject,
    bodyText: data.bodyText,
    segment: data.segment,
    status: data.status,
    counts: data.counts || { queued: 0, sent: 0, failed: 0, skipped: 0 },
    createdBy: data.createdBy || null,
    createdAt: data.createdAt || null,
    updatedAt: data.updatedAt || null,
    queuedAt: data.queuedAt || null,
    completedAt: data.completedAt || null,
    testSentAt: data.testSentAt || null,
  };
}

async function getCampaign(id) {
  const snap = await fb.db.collection('emailCampaigns').doc(id).get();
  if (!snap.exists) throw new ApiError(404, 'Campaign not found.', 'CAMPAIGN_NOT_FOUND');
  return { id: snap.id, ...snap.data() };
}

async function createCampaign(actor, input) {
  const clean = validateCampaignInput(input || {});
  const ref = await fb.db.collection('emailCampaigns').add({
    ...clean,
    status: 'draft',
    counts: { queued: 0, sent: 0, failed: 0, skipped: 0 },
    createdBy: actor?.uid || null,
    createdAt: now(), updatedAt: now(),
  });
  await auditAdmin(actor, 'email_campaign_create', { campaignId: ref.id, segment: clean.segment });
  return campaignView(ref.id, await getCampaign(ref.id));
}

async function updateCampaign(actor, id, input) {
  const campaign = await getCampaign(id);
  if (campaign.status !== 'draft') {
    throw new ApiError(409, 'Only draft campaigns can be edited.', 'CAMPAIGN_NOT_DRAFT');
  }
  const clean = validateCampaignInput({ ...campaign, ...(input || {}) });
  await fb.db.collection('emailCampaigns').doc(id).update({ ...clean, updatedAt: now() });
  await auditAdmin(actor, 'email_campaign_update', { campaignId: id });
  return campaignView(id, await getCampaign(id));
}

async function listCampaigns(limit = 50) {
  const snap = await fb.db.collection('emailCampaigns')
    .orderBy('createdAt', 'desc').limit(Math.min(Math.max(limit, 1), 100)).get();
  return snap.docs.map((doc) => campaignView(doc.id, doc.data()));
}

/**
 * Eligible recipients for a segment: role match, has email, explicit
 * marketing email opt-in, not suppressed. Bounded scan (same precedent as
 * WhatsApp STOP matching); `truncated` says honestly if the cap was hit.
 */
async function eligibleRecipients(segment) {
  const snap = await fb.db.collection('users').limit(MAX_AUDIENCE_SCAN).get();
  const eligible = [];
  for (const doc of snap.docs) {
    const user = doc.data();
    if (segment === 'clients' && user.role !== 'client') continue;
    if (segment === 'artisans' && user.role !== 'artisan') continue;
    const email = String(user.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) continue;
    if (user.marketingConsent?.email !== true) continue;
    // eslint-disable-next-line no-await-in-loop
    if (await Consent.isSuppressed('email', email)) continue;
    eligible.push({ uid: doc.id, email });
  }
  return { eligible, scanned: snap.size, truncated: snap.size >= MAX_AUDIENCE_SCAN };
}

async function audiencePreview(segment) {
  if (!SEGMENTS.includes(segment)) {
    throw new ApiError(400, `segment must be one of: ${SEGMENTS.join(', ')}`, 'INVALID_CAMPAIGN');
  }
  const { eligible, scanned, truncated } = await eligibleRecipients(segment);
  return { segment, eligible: eligible.length, scanned, truncated };
}

/** Rendered preview with a clearly-dummy unsubscribe link (sends nothing). */
async function previewCampaign(id) {
  const campaign = await getCampaign(id);
  const rendered = renderEmail({
    subject: campaign.subject,
    bodyText: campaign.bodyText,
    unsubscribeLink: unsubscribeUrl('PREVIEW-ONLY'),
  });
  const audience = await audiencePreview(campaign.segment);
  return { campaign: campaignView(id, campaign), ...rendered, audience };
}

/**
 * Test-send to the requesting admin's OWN email only — never to an
 * arbitrary address, so this cannot be used to spam third parties.
 */
async function testSend(actor, id) {
  Mailer.requireConfigured();
  const campaign = await getCampaign(id);
  const to = String(actor?.email || '').trim().toLowerCase();
  if (!to) throw new ApiError(400, 'Your admin account has no email address for a test send.', 'NO_ADMIN_EMAIL');
  const token = Consent.makeUnsubscribeToken('email', to);
  if (!token) {
    throw new ApiError(503, 'Unsubscribe secret is not configured; marketing email cannot be sent.', 'UNSUBSCRIBE_NOT_CONFIGURED');
  }
  const rendered = renderEmail({
    subject: `[TEST] ${campaign.subject}`,
    bodyText: campaign.bodyText,
    unsubscribeLink: unsubscribeUrl(token),
  });
  const result = await Mailer.sendMail({
    to,
    ...rendered,
    headers: { 'List-Unsubscribe': `<${unsubscribeUrl(token)}>` },
  });
  await fb.db.collection('emailCampaigns').doc(id).update({ testSentAt: now(), updatedAt: now() });
  await auditAdmin(actor, 'email_campaign_test_send', { campaignId: id });
  return { sentTo: to, messageId: result.messageId };
}

/** Queue deliveries for every currently-eligible recipient. Draft only. */
async function queueCampaign(actor, id) {
  Mailer.requireConfigured();
  const campaign = await getCampaign(id);
  if (campaign.status !== 'draft') {
    throw new ApiError(409, 'Only draft campaigns can be queued.', 'CAMPAIGN_NOT_DRAFT');
  }
  // No unsubscribe secret = no working unsubscribe link = never queue.
  if (!Consent.makeUnsubscribeToken('email', 'probe@example.com')) {
    throw new ApiError(503, 'Unsubscribe secret is not configured; marketing email cannot be sent.', 'UNSUBSCRIBE_NOT_CONFIGURED');
  }
  const { eligible, truncated } = await eligibleRecipients(campaign.segment);
  for (const recipient of eligible) {
    // Deterministic id: re-queueing can never double-deliver to a user.
    // eslint-disable-next-line no-await-in-loop
    await fb.db.collection('emailCampaignDeliveries').doc(`${id}_${recipient.uid}`).set({
      campaignId: id,
      uid: recipient.uid,
      emailHash: Consent.addressHash('email', recipient.email),
      status: 'queued',
      createdAt: now(), updatedAt: now(),
    }, { merge: true });
  }
  await fb.db.collection('emailCampaigns').doc(id).update({
    status: eligible.length ? 'queued' : 'completed',
    counts: { queued: eligible.length, sent: 0, failed: 0, skipped: 0 },
    queuedAt: now(),
    ...(eligible.length ? {} : { completedAt: now() }),
    updatedAt: now(),
  });
  await auditAdmin(actor, 'email_campaign_queue', {
    campaignId: id, segment: campaign.segment, recipients: eligible.length, truncated,
  });
  return { campaign: campaignView(id, await getCampaign(id)), recipients: eligible.length, truncated };
}

/**
 * Process one rate-limited batch of queued deliveries across campaigns
 * (or one campaign). Consent + suppression are re-checked per recipient
 * at send time. Returns honest batch counts; never throws per-recipient.
 */
async function processQueue({ campaignId = null, batchSize = null } = {}) {
  if (!Mailer.isConfigured()) {
    return { status: 'skipped-unconfigured', sent: 0, failed: 0, skipped: 0, remaining: 0 };
  }
  const limit = batchSize || ratePerMinute();
  let query = fb.db.collection('emailCampaignDeliveries').where('status', '==', 'queued');
  if (campaignId) query = query.where('campaignId', '==', campaignId);
  const snap = await query.limit(limit).get();
  const delayMs = Math.floor(60000 / ratePerMinute());
  let sent = 0; let failed = 0; let skipped = 0;
  const touchedCampaigns = new Set();

  for (const [index, doc] of snap.docs.entries()) {
    const delivery = doc.data();
    touchedCampaigns.add(delivery.campaignId);
    // Rate limiting: pace sends across the minute, first send immediate.
    // eslint-disable-next-line no-await-in-loop
    if (index > 0 && delayMs > 0) await sleepImpl(delayMs);
    try {
      // eslint-disable-next-line no-await-in-loop
      const userSnap = await fb.db.collection('users').doc(delivery.uid).get();
      const email = String(userSnap.exists ? userSnap.data().email || '' : '').trim().toLowerCase();
      // eslint-disable-next-line no-await-in-loop
      const gate = email
        ? await Consent.canSendMarketing(delivery.uid, 'email', email)
        : { allowed: false, reason: 'no_email' };
      if (!gate.allowed) {
        // eslint-disable-next-line no-await-in-loop
        await doc.ref.update({ status: 'skipped', skipReason: gate.reason, updatedAt: now() });
        skipped++;
        continue;
      }
      // eslint-disable-next-line no-await-in-loop
      const campaign = await getCampaign(delivery.campaignId);
      const token = Consent.makeUnsubscribeToken('email', email);
      if (!token) throw new Error('unsubscribe secret missing at send time');
      const rendered = renderEmail({
        subject: campaign.subject,
        bodyText: campaign.bodyText,
        unsubscribeLink: unsubscribeUrl(token),
      });
      // eslint-disable-next-line no-await-in-loop
      const result = await Mailer.sendMail({
        to: email,
        ...rendered,
        headers: { 'List-Unsubscribe': `<${unsubscribeUrl(token)}>` },
      });
      // eslint-disable-next-line no-await-in-loop
      await doc.ref.update({
        status: 'sent', messageId: result.messageId, sentAt: now(), updatedAt: now(),
      });
      sent++;
    } catch (err) {
      Logger.warn(`Campaign delivery ${doc.id} failed: ${String(err.message).slice(0, 200)}`);
      // eslint-disable-next-line no-await-in-loop
      await doc.ref.update({
        status: 'failed', error: String(err.message).slice(0, 300), updatedAt: now(),
      }).catch(() => {});
      failed++;
    }
  }

  // Refresh counts/status for campaigns this batch touched.
  for (const id of touchedCampaigns) {
    // eslint-disable-next-line no-await-in-loop
    const deliveries = await fb.db.collection('emailCampaignDeliveries')
      .where('campaignId', '==', id).get();
    const counts = { queued: 0, sent: 0, failed: 0, skipped: 0 };
    deliveries.docs.forEach((d) => {
      const s = d.data().status;
      if (counts[s] !== undefined) counts[s]++;
    });
    // eslint-disable-next-line no-await-in-loop
    await fb.db.collection('emailCampaigns').doc(id).update({
      counts,
      status: counts.queued ? 'sending' : 'completed',
      ...(counts.queued ? {} : { completedAt: now() }),
      updatedAt: now(),
    }).catch(() => {});
  }

  const remainingSnap = await fb.db.collection('emailCampaignDeliveries')
    .where('status', '==', 'queued').limit(1).get();
  return {
    status: 'processed', sent, failed, skipped,
    remaining: remainingSnap.empty ? 0 : 1, // at least one; exact count not claimed
  };
}

module.exports = {
  SEGMENTS,
  ratePerMinute,
  renderEmail,
  validateCampaignInput,
  createCampaign,
  updateCampaign,
  listCampaigns,
  getCampaign,
  campaignView,
  eligibleRecipients,
  audiencePreview,
  previewCampaign,
  testSend,
  queueCampaign,
  processQueue,
  _setSleepForTests(fn) { sleepImpl = fn; },
  _resetForTests() { sleepImpl = (ms) => new Promise((r) => { setTimeout(r, ms); }); },
};
