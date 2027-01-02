'use strict';
/**
 * Account lockout for login endpoints (docs/ACCOUNT_LOCKOUT.md).
 *
 * Second layer behind the per-IP express-rate-limit limiters in
 * middleware/security.js: those blunt one source address, this stops
 * credential/code guessing against one account from any address.
 *
 * Storage (backend-only; Firestore rules deny client access):
 * - loginLockouts/{hmac(kind:normalizedIdentifier)}
 *   {kind, failures[], lockedUntil, lockCount, lastFailureAt,
 *    lastLockedAt, createdAt, updatedAt}, times epoch ms.
 * The identifier itself (phone/email/uid) is never stored: the doc id
 * is an HMAC keyed by the existing pepper chain, so a leaked doc does
 * not reveal which account it belongs to and cannot be reversed by
 * dictionary attack without the pepper.
 *
 * Policy: 5 failed credential/code attempts inside a rolling
 * 15-minute window lock the account for 15 minutes. A further lock
 * within 24 hours escalates to 30, then 60 minutes (cap). A
 * successful login clears the failure window and the escalation
 * count. Attempts are claimed transactionally BEFORE the credential
 * or code is checked (claimAttempt), so parallel guesses cannot
 * exceed the threshold; a claim is released when the attempt turns
 * out not to be a credential failure (expired code, provider error).
 * While locked, callers must not verify the credential/code or spend
 * SMS/provider resources: claimAttempt/assertNotLocked throw first.
 *
 * User-facing copy is generic ("Too many requests. Please try again
 * later.") and never states the threshold, window or exact unlock
 * time. The API carries code ACCOUNT_LOCKED plus retry_after for
 * clients/backoff, consistent with the OTP rate-limit pattern.
 *
 * Store errors fail closed (503 LOGIN_UNAVAILABLE): a lockout that
 * silently opens when Firestore hiccups is not a lockout. The IP
 * limiters still apply either way, and session restore (/auth/me,
 * ordinary authenticated routes) never touches this service, so a
 * store outage cannot log signed-in users out.
 */
const crypto = require('crypto');
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { contextFields } = require('../utils/requestContext');

const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
const BASE_LOCK_MS = 15 * 60 * 1000;
const MAX_LOCK_MS = 60 * 60 * 1000;
const ESCALATION_WINDOW_MS = 24 * 60 * 60 * 1000;
const GENERIC_MESSAGE = 'Too many requests. Please try again later.';

let nowMs = () => Date.now();

function pepper() {
  return process.env.OTP_PEPPER || process.env.FILE_LINK_SECRET
    || process.env.ADMIN_MFA_PEPPER || null;
}

/** Normalize an identifier so variants share one bucket. */
function normalizeIdentifier(kind, raw) {
  if (raw === null || raw === undefined) return null;
  if (kind === 'email') {
    const email = String(raw).trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
  }
  if (kind === 'phone') {
    // Callers pass the already-normalized E.164 number; strip any
    // formatting defensively so variants still collide.
    const digits = String(raw).replace(/[^\d]/g, '');
    return digits ? `+${digits}` : null;
  }
  const value = String(raw).trim();
  return value || null;
}

function keyFor(kind, normalized) {
  const material = `artiva-login-lockout:${kind}:${normalized}`;
  const secret = pepper();
  return secret
    ? crypto.createHmac('sha256', secret).update(material).digest('hex')
    : crypto.createHash('sha256').update(material).digest('hex');
}

const refFor = (kind, normalized) => fb.db.collection('loginLockouts').doc(keyFor(kind, normalized));

function lockedError(lockedUntil) {
  const err = new ApiError(429, GENERIC_MESSAGE, 'ACCOUNT_LOCKED', {
    retry_after: Math.max(1, Math.ceil((lockedUntil - nowMs()) / 1000)),
  });
  return err;
}

function storeError(err) {
  Logger.warn(`Login lockout store unavailable: ${err.message}`);
  const e = new ApiError(503, 'Sign-in is not available right now. Please try again later.', 'LOGIN_UNAVAILABLE');
  e.cause = err;
  return e;
}

/**
 * Audit without PII: kind + outcome + hashed subject + request
 * context (hashed IP, truncated UA, request id). The plain
 * identifier is never stored; subjectHash is the same HMAC as the
 * lockout doc id, so detection can aggregate per account/IP.
 */
function audit(kind, outcome, { subjectHash = null, ctx = null, ...extra } = {}) {
  const fields = contextFields(ctx);
  fb.db.collection('loginLockoutAudit').add({
    kind, outcome, subjectHash,
    ipHash: fields.ipHash, ua: fields.ua, requestId: fields.requestId,
    ...extra,
    createdAtMs: nowMs(),
    createdAt: fb.FieldValue.serverTimestamp(),
  }).catch(() => {});
}

function prune(failures, now) {
  return (Array.isArray(failures) ? failures : [])
    .filter((t) => Number.isFinite(t) && now - t < WINDOW_MS)
    .sort((a, b) => a - b);
}

/**
 * Throw 429 ACCOUNT_LOCKED if this account is currently locked.
 * No-op for a missing/unparseable identifier (nothing to key on;
 * the IP limiter and credential check still apply).
 */
async function assertNotLocked(kind, rawIdentifier) {
  const normalized = normalizeIdentifier(kind, rawIdentifier);
  if (!normalized) return;
  let snap;
  try {
    snap = await refFor(kind, normalized).get();
  } catch (err) { throw storeError(err); }
  const lockedUntil = Number(snap.exists ? snap.data().lockedUntil : 0) || 0;
  if (lockedUntil > nowMs()) throw lockedError(lockedUntil);
}

/**
 * Atomically claim one credential/code attempt for this account.
 * Throws 429 ACCOUNT_LOCKED (without the caller checking anything)
 * when already locked. The claim counts as a failure until released
 * or cleared by success, so concurrent attempts share the budget.
 * Returns a claim handle for releaseClaim/recordSuccess, or null
 * when there is no identifier to key on.
 */
async function claimAttempt(kind, rawIdentifier, ctx = null) {
  const normalized = normalizeIdentifier(kind, rawIdentifier);
  if (!normalized) return null;
  const ref = refFor(kind, normalized);
  const now = nowMs();
  let outcome;
  try {
    outcome = await fb.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const doc = snap.exists ? snap.data() : {};
      const lockedUntil = Number(doc.lockedUntil) || 0;
      if (lockedUntil > now) return { lockedUntil };
      const failures = [...prune(doc.failures, now), now];
      const recentLock = Number(doc.lastLockedAt) && now - Number(doc.lastLockedAt) < ESCALATION_WINDOW_MS;
      let lockCount = recentLock ? (Number(doc.lockCount) || 0) : 0;
      let nextLockedUntil = null;
      if (failures.length >= MAX_FAILURES) {
        lockCount += 1;
        const lockMs = Math.min(BASE_LOCK_MS * (2 ** (lockCount - 1)), MAX_LOCK_MS);
        nextLockedUntil = now + lockMs;
      }
      tx.set(ref, {
        kind,
        failures: nextLockedUntil ? [] : failures,
        lockedUntil: nextLockedUntil,
        lockCount,
        lastFailureAt: now,
        lastLockedAt: nextLockedUntil || doc.lastLockedAt || null,
        createdAt: doc.createdAt || now,
        updatedAt: now,
      });
      return { claimedAt: now, failureCount: failures.length, lockedNow: Boolean(nextLockedUntil), lockedUntil: nextLockedUntil };
    });
  } catch (err) { throw storeError(err); }
  if (outcome.lockedUntil && !outcome.claimedAt) throw lockedError(outcome.lockedUntil);
  const subjectHash = keyFor(kind, normalized);
  if (outcome.lockedNow) {
    Logger.warn(`Login account locked (${kind}) after repeated failures`);
    audit(kind, 'locked', { subjectHash, ctx });
  }
  return {
    kind, normalized, claimedAt: outcome.claimedAt,
    lockedNow: outcome.lockedNow, subjectHash, ctx, failureAudited: false,
  };
}

/**
 * Undo a claim that was not a credential failure (expired code,
 * provider outage). Never unlocks an account that this claim locked:
 * by then the threshold was genuinely reached.
 */
async function releaseClaim(claim) {
  if (!claim || claim.lockedNow) return;
  const ref = refFor(claim.kind, claim.normalized);
  try {
    await fb.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return;
      const doc = snap.data();
      const failures = prune(doc.failures, nowMs());
      const idx = failures.indexOf(claim.claimedAt);
      if (idx === -1) return;
      failures.splice(idx, 1);
      tx.set(ref, { ...doc, failures, updatedAt: nowMs() });
    });
  } catch (err) { Logger.warn(`Login lockout claim release failed: ${err.message}`); }
}

/** Successful login: clear failures, lock and escalation. */
async function recordSuccess(kind, rawIdentifier) {
  const normalized = normalizeIdentifier(kind, rawIdentifier);
  if (!normalized) return;
  try {
    await refFor(kind, normalized).delete();
  } catch (err) { Logger.warn(`Login lockout reset failed: ${err.message}`); }
}

/**
 * Confirm a claimed attempt really was a credential/code failure:
 * writes the per-failure audit row (M3) with the context captured
 * at claim time. Released claims (expired code, provider outage)
 * never call this, so detection counts real failures only.
 * Idempotent per claim handle.
 */
function confirmFailure(claim) {
  if (!claim || claim.failureAudited) return;
  claim.failureAudited = true;
  audit(claim.kind, 'failure', { subjectHash: claim.subjectHash, ctx: claim.ctx });
}

/**
 * Record a failure reported after the fact (no prior claim). Used
 * where the credential check cannot be claimed first; still atomic.
 */
async function recordFailure(kind, rawIdentifier, ctx = null) {
  const claim = await claimAttempt(kind, rawIdentifier, ctx).catch((err) => {
    if (err.code === 'ACCOUNT_LOCKED') return null; // already locked; nothing to add
    throw err;
  });
  confirmFailure(claim);
  return claim;
}

/**
 * Super-admin unlock (M2): clear lockout state for one identifier.
 * The identifier is hashed server-side exactly like the lockout
 * doc id and never stored plain; the audit row carries only kind,
 * subject hash, actor uid and request context. Authorization and
 * MFA step-up are enforced by the route (admin scope + SENSITIVE
 * step-up list); this function only performs the clear.
 * Returns { unlocked, wasLocked } without revealing the identifier.
 */
async function unlockAccount(kind, rawIdentifier, { actorUid = null, ctx = null } = {}) {
  const normalized = normalizeIdentifier(kind, rawIdentifier);
  if (!normalized) {
    throw new ApiError(400, 'A valid phone number or email is required.', 'INVALID_IDENTIFIER');
  }
  const ref = refFor(kind, normalized);
  let wasLocked = false;
  let existed = false;
  try {
    const snap = await ref.get();
    existed = snap.exists;
    wasLocked = existed && Number(snap.data().lockedUntil) > nowMs();
    if (existed) await ref.delete();
  } catch (err) { throw storeError(err); }
  audit(kind, 'unlocked', {
    subjectHash: keyFor(kind, normalized), ctx, actorUid, wasLocked,
  });
  return { unlocked: true, existed, wasLocked };
}

module.exports = {
  assertNotLocked,
  claimAttempt,
  releaseClaim,
  recordSuccess,
  recordFailure,
  confirmFailure,
  unlockAccount,
  normalizeIdentifier,
  MAX_FAILURES,
  WINDOW_MS,
  BASE_LOCK_MS,
  MAX_LOCK_MS,
  _test: {
    keyFor,
    setNow: (fn) => { nowMs = fn || (() => Date.now()); },
  },
};
