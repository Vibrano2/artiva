'use strict';
/**
 * Aggregate security detection + alerting (docs/INCIDENT_RESPONSE.md).
 *
 * Why: per-request defences (rate limits, lockout, MFA) blunt single
 * hits; an automated attacker probing many endpoints, enumerating
 * ids, or guessing across accounts only shows up in aggregates.
 * This service captures bounded security events and scans them
 * hourly for threshold breaches.
 *
 * Capture (securityEvents, backend-only): webhook signature
 * failures, 401/403/404/429 responses, admin-route probing and
 * id-enumeration signals. Stored fields only: type, routeClass
 * (coarse class, never the full path/query or any id in it),
 * status, hashed IP, truncated UA, request id, timestamp. No
 * secrets, tokens, bodies, plain identifiers or PII. Capture is
 * fire-and-forget and bounded per process (a flood cannot turn the
 * detector into a Firestore write amplifier); dropped captures are
 * counted and surfaced in detection status.
 *
 * Detection (hourly cron, runDetection): scans the last hour of
 * loginLockoutAudit, adminAuditLog, phoneOtpRateLimits and
 * securityEvents and applies pure thresholds (evaluateSignals,
 * injected clock/data, unit-tested). Each breach becomes one
 * securityAlerts record, deduped by rule+subject inside the dedupe
 * window, and one owner email via the existing SMTP mailer when
 * configured. When SMTP or the owner address is not configured the
 * alert is still recorded with delivery 'undelivered_unconfigured':
 * honest fail-closed, never reported sent. WhatsApp is never used
 * for alerts (parked). Retention: securityEvents and
 * securityAlerts older than 30 days are pruned in bounded batches
 * by the same cron.
 */
const crypto = require('crypto');
const fb = require('../config/firebase');
const { Logger } = require('../utils/logger');
const { contextFields, hashIp } = require('../utils/requestContext');

const HOUR_MS = 60 * 60 * 1000;
const RETENTION_MS = 30 * 24 * HOUR_MS;
const PRUNE_BATCH = 200;
const PRUNE_MAX_BATCHES = 5;
const SCAN_LIMIT = 1000;
const DEDUPE_WINDOW_MS = 6 * HOUR_MS;
// Per-process capture bound: at most this many event writes per
// minute; beyond it events are counted as dropped, not written.
const CAPTURE_MAX_PER_MINUTE = 120;

const THRESHOLDS = {
  failed_logins_per_account: 10, // lockout-audit failures, 1h, one subjectHash
  failed_logins_per_ip: 20, // lockout-audit failures, 1h, one ipHash
  account_locks: 5, // distinct accounts locked, 1h
  otp_abuse: 10, // OTP sends blocked by the per-phone cap, 1h (aggregate)
  otp_sends_per_phone: 3, // one phone at the send cap with blocked retries
  auth_status_spike: 50, // 401+403 security events, 1h
  not_found_spike: 100, // 404 security events, 1h
  rate_limit_spike: 50, // 429 security events, 1h
  id_enumeration_per_ip: 20, // enumeration-class events, 1h, one ipHash
  admin_probing_per_ip: 10, // admin-class 401/403/404, 1h, one ipHash
  webhook_signature_failures: 5, // any provider, 1h
  bank_destination_changes: 5, // bank-change audit events, 1h
  admin_role_changes: 5, // role assign/revoke/invite audit events, 1h
};

/* ---------------- route classification ---------------- */

// Coarse classes only. Ids, slugs, references and query strings in a
// path must never reach storage, so classification drops every
// segment after the known prefix.
const ROUTE_CLASSES = [
  [/^\/api\/admin(\/|$)/, 'admin'],
  [/^\/api\/auth(\/|$)/, 'auth'],
  [/webhook/, 'webhook'],
  [/^\/api\/payments(\/|$)/, 'payments'],
  [/^\/api\/wallet(\/|$)/, 'wallet'],
  [/^\/api\/jobs(\/|$)/, 'jobs'],
  [/^\/api\/artisans(\/|$)/, 'artisans'],
  [/^\/api\/clients(\/|$)/, 'clients'],
  [/^\/api\/chat(\/|$)/, 'chat'],
  [/^\/api\/disputes(\/|$)/, 'disputes'],
  [/^\/api\/proforma(\/|$)/, 'proforma'],
  [/^\/api\/materials(\/|$)/, 'materials'],
  [/^\/api\/catalogue(\/|$)/, 'catalogue'],
  [/^\/api\/public(\/|$)/, 'public'],
  [/^\/api\/notifications(\/|$)/, 'notifications'],
  [/^\/api\/support(\/|$)/, 'support'],
  [/^\/api\/safety(\/|$)/, 'safety'],
  [/^\/api\/guarantee(\/|$)/, 'guarantee'],
  [/^\/api\/cron(\/|$)/, 'cron'],
  [/^\/api\//, 'api_other'],
];

function routeClassOf(path) {
  const clean = String(path || '').split('?')[0];
  for (const [re, name] of ROUTE_CLASSES) if (re.test(clean)) return name;
  return 'other';
}

// Routes whose 404/403 pattern is an id-enumeration signal: a caller
// walking ids/references of other people's records.
const ENUMERATION_CLASSES = new Set(['jobs', 'artisans', 'clients', 'payments', 'wallet', 'disputes', 'proforma', 'materials']);

/* ---------------- capture ---------------- */

let captureWindowStart = 0;
let captureCount = 0;
let captureDropped = 0;
let nowMs = () => Date.now();

function captureAllowed(now) {
  if (now - captureWindowStart >= 60 * 1000) {
    captureWindowStart = now;
    captureCount = 0;
  }
  if (captureCount >= CAPTURE_MAX_PER_MINUTE) {
    captureDropped += 1;
    return false;
  }
  captureCount += 1;
  return true;
}

/**
 * Record one bounded security event. Fire-and-forget: never throws,
 * never blocks the response it describes. `subjectHash` is an
 * already-hashed identifier (lockout subject, uid hash) or null.
 */
function captureSecurityEvent({ type, routeClass = null, path = null, status = null, ctx = null, subjectHash = null, provider = null } = {}) {
  try {
    if (!type) return false;
    if (!captureAllowed(nowMs())) return false;
    const fields = contextFields(ctx);
    fb.db.collection('securityEvents').add({
      type: String(type).slice(0, 64),
      routeClass: routeClass || routeClassOf(path),
      status: Number.isFinite(status) ? status : null,
      ipHash: fields.ipHash,
      ua: fields.ua,
      requestId: fields.requestId,
      subjectHash: subjectHash || null,
      provider: provider ? String(provider).slice(0, 32) : null,
      createdAtMs: nowMs(),
      createdAt: fb.FieldValue.serverTimestamp(),
    }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

/** Webhook signature failure at any provider endpoint. */
function captureWebhookSignatureFailure(req, provider) {
  return captureSecurityEvent({
    type: 'webhook_signature_failure',
    routeClass: 'webhook',
    status: 401,
    provider,
    ctx: req ? {
      ipHash: hashIp(req.ip),
      ua: req.headers?.['user-agent'],
      requestId: req.id,
    } : null,
  });
}

/**
 * Express middleware: capture aggregate-relevant responses
 * (401/403/404/429) on finish. Admin-class failures double as
 * admin-probing signals; enumeration-class 403/404 double as
 * id-enumeration signals. Successes and 5xx are not captured here
 * (error tracking owns 5xx).
 */
function securityEventCapture(req, res, next) {
  res.on('finish', () => {
    const status = res.statusCode;
    if (![401, 403, 404, 429].includes(status)) return;
    const path = String(req.originalUrl || req.path || '').split('?')[0];
    if (path === '/health' || path === '/api/health') return;
    const routeClass = routeClassOf(path);
    const ctx = { ipHash: hashIp(req.ip), ua: req.headers?.['user-agent'], requestId: req.id };
    captureSecurityEvent({ type: 'http_status', routeClass, status, ctx });
    if (routeClass === 'admin') {
      captureSecurityEvent({ type: 'admin_probing', routeClass, status, ctx });
    }
    if (ENUMERATION_CLASSES.has(routeClass) && [403, 404].includes(status)) {
      captureSecurityEvent({ type: 'id_enumeration', routeClass, status, ctx });
    }
  });
  next();
}

/* ---------------- pure threshold evaluation ---------------- */

function countBy(rows, keyOf) {
  const counts = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

function breachesFor(counts, threshold, rule, windowMs, now) {
  const out = [];
  for (const [subject, count] of counts.entries()) {
    if (count >= threshold) {
      out.push({ rule, subject, count, threshold, windowMs, detectedAtMs: now });
    }
  }
  return out;
}

/**
 * Pure: given the last window of signals, return threshold
 * breaches [{rule, subject, count, threshold, windowMs,
 * detectedAtMs}]. Subjects are hashes or aggregate labels, never
 * plain identifiers. Inputs:
 * - lockoutAudit: [{kind, outcome, subjectHash, ipHash, createdAtMs}]
 * - adminAudit:   [{action, createdAtMs}]
 * - otpCounters:  [{phoneHash, blockedCount, lastBlockedAt, requestTimestamps}]
 * - securityEvents: [{type, routeClass, status, ipHash, provider, createdAtMs}]
 */
function evaluateSignals({ lockoutAudit = [], adminAudit = [], otpCounters = [], securityEvents = [] } = {}, { now = Date.now(), windowMs = HOUR_MS, thresholds = THRESHOLDS } = {}) {
  const since = now - windowMs;
  const inWindow = (row) => Number(row?.createdAtMs) >= since && Number(row?.createdAtMs) <= now;
  const breaches = [];

  const failures = lockoutAudit.filter((r) => r.outcome === 'failure' && inWindow(r));
  breaches.push(...breachesFor(countBy(failures, (r) => r.subjectHash),
    thresholds.failed_logins_per_account, 'failed_logins_per_account', windowMs, now));
  breaches.push(...breachesFor(countBy(failures, (r) => r.ipHash),
    thresholds.failed_logins_per_ip, 'failed_logins_per_ip', windowMs, now));

  const locks = lockoutAudit.filter((r) => r.outcome === 'locked' && inWindow(r));
  const lockedSubjects = new Set(locks.map((r) => r.subjectHash).filter(Boolean));
  if (lockedSubjects.size >= thresholds.account_locks) {
    breaches.push({
      rule: 'account_locks', subject: 'aggregate', count: lockedSubjects.size,
      threshold: thresholds.account_locks, windowMs, detectedAtMs: now,
    });
  }

  // OTP abuse: blocked sends are cumulative counters, so only rows
  // blocked inside the window count, weighted by their blocked total
  // capped per phone so one phone cannot fake an aggregate.
  const otpBlocked = otpCounters.filter((r) => Number(r.lastBlockedAt) >= since);
  const otpBlockedTotal = otpBlocked.reduce(
    (sum, r) => sum + Math.min(Number(r.blockedCount) || 0, 10), 0);
  if (otpBlockedTotal >= thresholds.otp_abuse) {
    breaches.push({
      rule: 'otp_abuse', subject: 'aggregate', count: otpBlockedTotal,
      threshold: thresholds.otp_abuse, windowMs, detectedAtMs: now,
    });
  }
  for (const row of otpBlocked) {
    const sends = Array.isArray(row.requestTimestamps)
      ? row.requestTimestamps.filter((t) => t >= since).length : 0;
    if (sends >= thresholds.otp_sends_per_phone && row.phoneHash) {
      breaches.push({
        rule: 'otp_sends_per_phone', subject: row.phoneHash, count: sends,
        threshold: thresholds.otp_sends_per_phone, windowMs, detectedAtMs: now,
      });
    }
  }

  const events = securityEvents.filter(inWindow);
  const statusCount = (statuses) => events.filter(
    (e) => e.type === 'http_status' && statuses.includes(e.status)).length;
  const aggregate = (rule, count, threshold) => {
    if (count >= threshold) {
      breaches.push({ rule, subject: 'aggregate', count, threshold, windowMs, detectedAtMs: now });
    }
  };
  aggregate('auth_status_spike', statusCount([401, 403]), thresholds.auth_status_spike);
  aggregate('not_found_spike', statusCount([404]), thresholds.not_found_spike);
  aggregate('rate_limit_spike', statusCount([429]), thresholds.rate_limit_spike);
  aggregate('webhook_signature_failures',
    events.filter((e) => e.type === 'webhook_signature_failure').length,
    thresholds.webhook_signature_failures);

  breaches.push(...breachesFor(
    countBy(events.filter((e) => e.type === 'id_enumeration'), (e) => e.ipHash),
    thresholds.id_enumeration_per_ip, 'id_enumeration_per_ip', windowMs, now));
  breaches.push(...breachesFor(
    countBy(events.filter((e) => e.type === 'admin_probing'), (e) => e.ipHash),
    thresholds.admin_probing_per_ip, 'admin_probing_per_ip', windowMs, now));

  const adminInWindow = adminAudit.filter(inWindow);
  aggregate('bank_destination_changes',
    adminInWindow.filter((r) => r.action === 'bank_destination_changed').length,
    thresholds.bank_destination_changes);
  aggregate('admin_role_changes',
    adminInWindow.filter((r) => ['admin_roles_assign', 'admin_revoke', 'admin_invite'].includes(r.action)).length,
    thresholds.admin_role_changes);

  return breaches;
}

/* ---------------- alerts ---------------- */

function ownerAlertEmail() {
  const value = String(process.env.SECURITY_ALERT_EMAIL || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}

function alertSubjectHash(rule, subject) {
  return crypto.createHash('sha256').update(`artiva-security-alert:${rule}:${subject}`).digest('hex');
}

/**
 * Persist breaches as deduped alerts and email the owner.
 * deps.mailer injectable for tests ({isConfigured, sendMail});
 * defaults to services/mailer. No live send happens unless SMTP is
 * configured AND SECURITY_ALERT_EMAIL is set; otherwise the alert
 * records delivery 'undelivered_unconfigured' honestly.
 */
async function recordAlerts(breaches, { now = nowMs(), mailer = null } = {}) {
  const Mailer = mailer || require('./mailer');
  const results = [];
  for (const breach of breaches) {
    const dedupeKey = alertSubjectHash(breach.rule, breach.subject);
    const existing = await fb.db.collection('securityAlerts')
      .where('dedupeKey', '==', dedupeKey)
      .where('createdAtMs', '>=', now - DEDUPE_WINDOW_MS)
      .limit(1).get();
    if (!existing.empty) {
      results.push({ ...breach, deduped: true, delivery: 'deduped' });
      continue;
    }
    const to = ownerAlertEmail();
    let delivery = 'undelivered_unconfigured';
    if (to && Mailer.isConfigured()) {
      try {
        await Mailer.sendMail({
          to,
          subject: `[Artiva security] ${breach.rule}: ${breach.count} in the last hour`,
          text: [
            `Artiva security detection alert: ${breach.rule}`,
            `Count: ${breach.count} (threshold ${breach.threshold}) in the last ${Math.round(breach.windowMs / 60000)} minutes.`,
            `Subject: ${breach.subject === 'aggregate' ? 'aggregate' : 'hashed identifier (see securityAlerts)'}`,
            `Detected: ${new Date(breach.detectedAtMs).toISOString()} (UTC)`,
            'Open docs/INCIDENT_RESPONSE.md and the super-admin detection status before acting.',
            'This email contains no account identifiers, secrets or personal data.',
          ].join('\n'),
        });
        delivery = 'emailed';
      } catch (err) {
        delivery = 'undelivered_send_failed';
        Logger.warn(`Security alert email failed (${breach.rule}): ${err.message}`);
      }
    }
    const ref = await fb.db.collection('securityAlerts').add({
      rule: breach.rule,
      subject: breach.subject,
      count: breach.count,
      threshold: breach.threshold,
      windowMs: breach.windowMs,
      dedupeKey,
      delivery,
      createdAtMs: now,
      createdAt: fb.FieldValue.serverTimestamp(),
    });
    Logger.warn(`Security alert ${breach.rule} count=${breach.count} delivery=${delivery}`);
    results.push({ ...breach, deduped: false, delivery, alertId: ref.id });
  }
  return results;
}

/* ---------------- scan + retention ---------------- */

function toMs(value) {
  if (Number.isFinite(value)) return value;
  if (value?.toDate) return value.toDate().getTime();
  const parsed = new Date(value || 0).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

async function scanCollection(name, since, limit = SCAN_LIMIT) {
  const snap = await fb.db.collection(name)
    .where('createdAtMs', '>=', since).orderBy('createdAtMs', 'desc').limit(limit).get()
    .catch(() => null);
  if (snap) return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  // Legacy rows without createdAtMs (adminAuditLog before this
  // batch): bounded read, timestamp normalized client-side.
  const legacy = await fb.db.collection(name).limit(limit).get().catch(() => ({ docs: [] }));
  return legacy.docs.map((d) => {
    const data = d.data();
    return { id: d.id, ...data, createdAtMs: toMs(data.createdAtMs ?? data.createdAt) };
  }).filter((r) => r.createdAtMs >= since);
}

/** Hourly detection run: scan, evaluate, alert, prune. Idempotent-ish (dedupe). */
async function runDetection({ now = nowMs(), mailer = null } = {}) {
  const since = now - HOUR_MS;
  const [lockoutAudit, adminAudit, securityEvents, otpSnap] = await Promise.all([
    scanCollection('loginLockoutAudit', since),
    scanCollection('adminAuditLog', since),
    scanCollection('securityEvents', since),
    fb.db.collection('phoneOtpRateLimits')
      .where('lastBlockedAt', '>=', since).limit(SCAN_LIMIT).get()
      .catch(() => ({ docs: [] })),
  ]);
  const otpCounters = otpSnap.docs.map((d) => d.data());
  const breaches = evaluateSignals(
    { lockoutAudit, adminAudit, otpCounters, securityEvents }, { now });
  if (captureDropped > 0) {
    breaches.push({ rule: 'security_capture_dropped', subject: 'aggregate', count: captureDropped, threshold: 1, windowMs: HOUR_MS, detectedAtMs: now });
  }
  const alerts = await recordAlerts(breaches, { now, mailer });
  const pruned = await pruneSecurityData({ now });
  return {
    scanned: {
      lockoutAudit: lockoutAudit.length,
      adminAudit: adminAudit.length,
      securityEvents: securityEvents.length,
      otpCounters: otpCounters.length,
    },
    breaches: breaches.length,
    alerts: alerts.filter((a) => !a.deduped).length,
    deduped: alerts.filter((a) => a.deduped).length,
    undelivered: alerts.filter((a) => a.delivery.startsWith('undelivered')).length,
    pruned,
    captureDropped,
  };
}

/** Delete securityEvents/securityAlerts older than retention, bounded. */
async function pruneSecurityData({ now = nowMs(), retentionMs = RETENTION_MS } = {}) {
  const cutoff = now - retentionMs;
  const out = {};
  for (const name of ['securityEvents', 'securityAlerts']) {
    let deleted = 0;
    for (let batch = 0; batch < PRUNE_MAX_BATCHES; batch += 1) {
      const snap = await fb.db.collection(name)
        .where('createdAtMs', '<', cutoff).limit(PRUNE_BATCH).get()
        .catch(() => ({ docs: [], empty: true }));
      if (!snap.docs.length) break;
      const writeBatch = fb.db.batch();
      snap.docs.forEach((doc) => writeBatch.delete(doc.ref));
      await writeBatch.commit();
      deleted += snap.docs.length;
      if (snap.docs.length < PRUNE_BATCH) break;
    }
    out[name] = deleted;
  }
  return out;
}

/** Super-admin detection status: config honesty + recent alerts. */
async function detectionStatus({ now = nowMs() } = {}) {
  const Mailer = require('./mailer');
  const { isPaused } = require('./payoutPause');
  const [alertsSnap, eventsSnap] = await Promise.all([
    fb.db.collection('securityAlerts')
      .where('createdAtMs', '>=', now - 7 * 24 * HOUR_MS)
      .limit(50).get().catch(() => ({ docs: [] })),
    fb.db.collection('securityEvents')
      .where('createdAtMs', '>=', now - HOUR_MS)
      .limit(SCAN_LIMIT).get().catch(() => ({ docs: [] })),
  ]);
  const alerts = alertsSnap.docs.map((d) => {
    const a = d.data();
    return {
      id: d.id, rule: a.rule, count: a.count, threshold: a.threshold,
      delivery: a.delivery, created_at: new Date(a.createdAtMs).toISOString(),
    };
  }).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return {
    payouts_paused: isPaused(),
    alert_email_configured: Boolean(ownerAlertEmail()),
    smtp_configured: Mailer.isConfigured(),
    alert_delivery: ownerAlertEmail() && Mailer.isConfigured()
      ? 'email' : 'recorded_only_unconfigured',
    events_last_hour: eventsSnap.docs.length,
    capture_dropped_this_process: captureDropped,
    thresholds: THRESHOLDS,
    alerts,
  };
}

module.exports = {
  captureSecurityEvent,
  captureWebhookSignatureFailure,
  securityEventCapture,
  routeClassOf,
  evaluateSignals,
  recordAlerts,
  runDetection,
  pruneSecurityData,
  detectionStatus,
  ownerAlertEmail,
  THRESHOLDS,
  RETENTION_MS,
  PRUNE_BATCH,
  PRUNE_MAX_BATCHES,
  DEDUPE_WINDOW_MS,
  CAPTURE_MAX_PER_MINUTE,
  _test: {
    setNow: (fn) => { nowMs = fn || (() => Date.now()); },
    resetCapture: () => { captureWindowStart = 0; captureCount = 0; captureDropped = 0; },
    captureDropped: () => captureDropped,
  },
};
