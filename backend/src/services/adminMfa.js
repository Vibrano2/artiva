'use strict';
/**
 * Admin / super-admin TOTP MFA (docs/ADMIN_MFA.md).
 *
 * Enrolment-first, then mandatory: when a pepper is configured, every
 * admin route (requireAdmin / requireRole) is gated. An admin who has
 * not enrolled yet can reach only the /api/admin/mfa/* endpoints, so
 * they enrol on first login instead of being locked out. Once enrolled,
 * each Firebase login (auth_time) needs one TOTP or recovery code,
 * which mints a short MFA session token sent as X-Admin-Mfa. Sensitive
 * mutations additionally need a verify within the last 15 minutes.
 *
 * Storage (backend-only; Firestore rules deny clients):
 * - adminMfa/{uid} {uid, enabled, secretEnc, pendingSecretEnc,
 *   pendingExpiresAt, recoveryCodeHashes[], attempts, lockedUntil,
 *   lastUsedStep, enrolledAt, updatedAt}
 * The TOTP secret is AES-256-GCM encrypted under a key derived from
 * the pepper (same pattern as services/phoneOtp.js), bound to the uid
 * as AAD. Recovery codes are stored only as HMAC hashes and are
 * one-time. Secrets and codes are never logged or audited; the secret
 * and recovery codes are returned exactly once, at enrolment.
 *
 * Pepper: ADMIN_MFA_PEPPER env, falling back to OTP_PEPPER, then
 * FILE_LINK_SECRET. With no pepper MFA is inactive (status reports
 * configured:false) so a deploy can never lock admins out before the
 * pepper is set; setting the pepper is the deploy gate that turns
 * the mandatory gate on.
 */
const crypto = require('crypto');
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { auditAdmin } = require('./adminAudit');

const STEP_SECONDS = 30;
const DIGITS = 6;
const WINDOW_STEPS = 1; // accept previous/next step for clock drift
const PENDING_TTL_MS = 30 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const FRESH_MS = 15 * 60 * 1000;
const RECOVERY_COUNT = 10;
const ISSUER = 'Artiva Admin';

let nowMs = () => Date.now();

function pepper() {
  return process.env.ADMIN_MFA_PEPPER || process.env.OTP_PEPPER
    || process.env.FILE_LINK_SECRET || null;
}
const isConfigured = () => Boolean(pepper());

function requireConfigured() {
  if (!isConfigured()) {
    throw new ApiError(503, 'Admin MFA is not configured on the server yet.', 'MFA_NOT_CONFIGURED');
  }
}

/* ---------------- base32 (RFC 4648, no padding) ---------------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buf) {
  let bits = 0; let value = 0; let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function base32Decode(str) {
  const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0; let value = 0; const out = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/* ---------------- TOTP (RFC 6238, SHA-1) ---------------- */
function totpAt(secretBuf, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = crypto.createHmac('sha1', secretBuf).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16)
    | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(binary % (10 ** DIGITS)).padStart(DIGITS, '0');
}
const stepAt = (ms) => Math.floor(ms / 1000 / STEP_SECONDS);

/** Returns the matched step or null. Constant-time compare per step. */
function matchTotp(secretBuf, code, atMs = nowMs()) {
  const clean = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(clean)) return null;
  const current = stepAt(atMs);
  for (let delta = -WINDOW_STEPS; delta <= WINDOW_STEPS; delta += 1) {
    const expected = totpAt(secretBuf, current + delta);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(clean))) {
      return current + delta;
    }
  }
  return null;
}

/* ---------------- secret encryption at rest ---------------- */
function encryptionKey() {
  return crypto.createHash('sha256').update(`artiva-admin-mfa:${pepper()}`).digest();
}
function encryptSecret(uid, secretBase32) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(`adminMfa:${uid}`));
  const ciphertext = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
}
function decryptSecret(uid, encoded) {
  const raw = Buffer.from(String(encoded || ''), 'base64');
  if (raw.length < 29) return null;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), raw.subarray(0, 12));
    decipher.setAAD(Buffer.from(`adminMfa:${uid}`));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return null; // pepper rotated or doc tampered: secret is unusable
  }
}

/* ---------------- recovery codes ---------------- */
const normalizeRecovery = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function recoveryHash(code) {
  return crypto.createHmac('sha256', `artiva-admin-mfa-recovery:${pepper()}`)
    .update(normalizeRecovery(code)).digest('hex');
}
function makeRecoveryCodes() {
  const codes = [];
  for (let i = 0; i < RECOVERY_COUNT; i += 1) {
    const raw = base32Encode(crypto.randomBytes(10)); // 16 chars
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`);
  }
  return codes;
}

/* ---------------- MFA session token ---------------- */
function signSession(uid, authTime) {
  const payload = Buffer.from(JSON.stringify({
    uid, authTime: authTime || null, iat: nowMs(), exp: nowMs() + SESSION_TTL_MS,
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', `artiva-admin-mfa-session:${pepper()}`)
    .update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
function readSession(token) {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig || !isConfigured()) return null;
  const expected = crypto.createHmac('sha256', `artiva-admin-mfa-session:${pepper()}`)
    .update(payload).digest('base64url');
  const a = Buffer.from(sig); const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.uid || !Number.isFinite(data.exp) || data.exp <= nowMs()) return null;
    return data;
  } catch { return null; }
}

/* ---------------- storage helpers ---------------- */
const refOf = (uid) => fb.db.collection('adminMfa').doc(uid);
async function load(uid) {
  const snap = await refOf(uid).get().catch(() => null);
  return snap?.exists ? snap.data() : null;
}
const isEnrolled = (doc) => Boolean(doc?.enabled && doc?.secretEnc);

function assertNotLocked(doc) {
  if (doc?.lockedUntil && Number(doc.lockedUntil) > nowMs()) {
    const err = new ApiError(429, 'Too many incorrect codes. Please try again later.', 'MFA_LOCKED');
    err.details = { retry_after: Math.ceil((Number(doc.lockedUntil) - nowMs()) / 1000) };
    throw err;
  }
}

/**
 * Verify a TOTP or recovery code against the stored enrolment.
 * Claims the attempt transactionally so parallel guesses cannot exceed
 * MAX_ATTEMPTS, rejects replayed TOTP steps, consumes recovery codes.
 * Throws 400 MFA_CODE_INVALID / 429 MFA_LOCKED / 409 MFA_NOT_ENROLLED.
 * Returns { method: 'totp' | 'recovery' }.
 */
async function verifyCode(uid, code, { pending = false } = {}) {
  requireConfigured();
  const clean = String(code || '').trim();
  if (!clean) throw new ApiError(400, 'Enter the 6-digit code from your authenticator app.', 'MFA_CODE_REQUIRED');
  let outcome = null;
  await fb.db.runTransaction(async (tx) => {
    const ref = refOf(uid);
    const snap = await tx.get(ref);
    const doc = snap.exists ? snap.data() : null;
    if (!doc || (pending ? !doc.pendingSecretEnc : !isEnrolled(doc))) {
      throw new ApiError(409, pending
        ? 'That setup was not saved. Get a new QR code, scan it, then enter the new code.'
        : 'MFA is not set up on this admin account yet.', pending ? 'MFA_ENROLMENT_NOT_STARTED' : 'MFA_NOT_ENROLLED');
    }
    assertNotLocked(doc);
    if (pending && Number(doc.pendingExpiresAt || 0) <= nowMs()) {
      throw new ApiError(410, 'That setup expired. Get a new QR code, scan it, then enter the new code.', 'MFA_ENROLMENT_EXPIRED');
    }
    const secretBase32 = decryptSecret(uid, pending ? doc.pendingSecretEnc : doc.secretEnc);
    let method = null;
    let matchedStep = null;
    let remainingRecovery = Array.isArray(doc.recoveryCodeHashes) ? doc.recoveryCodeHashes : [];
    if (secretBase32) {
      matchedStep = matchTotp(base32Decode(secretBase32), clean);
      // Replay guard: a step already used can never verify again.
      if (matchedStep !== null && !pending && Number(doc.lastUsedStep || 0) >= matchedStep) {
        matchedStep = null;
      }
      if (matchedStep !== null) method = 'totp';
    }
    if (!method && !pending && normalizeRecovery(clean).length >= 12) {
      const hash = recoveryHash(clean);
      if (remainingRecovery.includes(hash)) {
        method = 'recovery';
        remainingRecovery = remainingRecovery.filter((h) => h !== hash);
      }
    }
    if (!method) {
      const attempts = Number(doc.attempts || 0) + 1;
      const locked = attempts >= MAX_ATTEMPTS;
      tx.set(ref, {
        attempts: locked ? 0 : attempts,
        lockedUntil: locked ? nowMs() + LOCK_MS : (doc.lockedUntil || null),
        updatedAt: fb.FieldValue.serverTimestamp(),
      }, { merge: true });
      outcome = { ok: false, locked };
      return;
    }
    tx.set(ref, {
      attempts: 0,
      lockedUntil: null,
      ...(method === 'totp' && !pending ? { lastUsedStep: matchedStep } : {}),
      ...(method === 'recovery' ? { recoveryCodeHashes: remainingRecovery } : {}),
      updatedAt: fb.FieldValue.serverTimestamp(),
    }, { merge: true });
    outcome = { ok: true, method, recoveryRemaining: remainingRecovery.length };
  });
  if (!outcome?.ok) {
    if (outcome?.locked) {
      const err = new ApiError(429, 'Too many incorrect codes. Please try again later.', 'MFA_LOCKED');
      err.details = { retry_after: Math.ceil(LOCK_MS / 1000) };
      throw err;
    }
    throw new ApiError(400, 'That code is not correct. Check your authenticator app and try again.', 'MFA_CODE_INVALID');
  }
  return outcome;
}

/* ---------------- public operations ---------------- */
function isoTime(value) {
  if (!value) return null;
  const ms = typeof value.toMillis === 'function' ? value.toMillis()
    : value instanceof Date ? value.getTime()
      : Number.isFinite(Number(value)) ? Number(value)
        : Date.parse(value);
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;
}

async function status(user, sessionToken) {
  const doc = isConfigured() ? await load(user.uid) : null;
  const session = readSession(sessionToken);
  const sessionValid = Boolean(session && session.uid === user.uid
    && (session.authTime || null) === (user.auth_time || null));
  const verifiedAt = sessionValid && Number.isFinite(Number(session.iat))
    ? Number(session.iat) : null;
  return {
    configured: isConfigured(),
    enrolled: isEnrolled(doc),
    enrolled_at: isEnrolled(doc) ? isoTime(doc.enrolledAt) : null,
    pending_enrolment: Boolean(doc?.pendingSecretEnc
      && Number(doc.pendingExpiresAt || 0) > nowMs()),
    pending_expires_at: doc?.pendingSecretEnc && doc?.pendingExpiresAt
      ? new Date(Number(doc.pendingExpiresAt)).toISOString() : null,
    session_valid: sessionValid,
    // Step-up freshness only, never the session token or TOTP secret.
    session_fresh: Boolean(verifiedAt && nowMs() - verifiedAt <= FRESH_MS),
    session_verified_at: verifiedAt ? new Date(verifiedAt).toISOString() : null,
    step_up_fresh_until: verifiedAt
      ? new Date(verifiedAt + FRESH_MS).toISOString() : null,
    session_expires_at: sessionValid && Number.isFinite(Number(session.exp))
      ? new Date(Number(session.exp)).toISOString() : null,
    recovery_codes_remaining: Array.isArray(doc?.recoveryCodeHashes)
      ? doc.recoveryCodeHashes.length : 0,
  };
}

/**
 * Start (or restart) enrolment. The secret is returned once here and
 * stored only encrypted as pending until confirm. Re-enrolling an
 * already-enabled account needs a current code first.
 */
async function startEnrolment(user, { code } = {}) {
  requireConfigured();
  const doc = await load(user.uid);
  if (isEnrolled(doc)) {
    if (!code) {
      throw new ApiError(409, 'MFA is already set up. Enter a current code to set it up again.', 'MFA_ALREADY_ENROLLED');
    }
    await verifyCode(user.uid, code);
  }
  const secret = base32Encode(crypto.randomBytes(20));
  await refOf(user.uid).set({
    uid: user.uid,
    pendingSecretEnc: encryptSecret(user.uid, secret),
    pendingExpiresAt: nowMs() + PENDING_TTL_MS,
    attempts: 0,
    lockedUntil: null,
    updatedAt: fb.FieldValue.serverTimestamp(),
  }, { merge: true });
  const label = encodeURIComponent(`${ISSUER}:${user.email || user.uid}`);
  const otpauthUrl = `otpauth://totp/${label}?secret=${secret}`
    + `&issuer=${encodeURIComponent(ISSUER)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
  await auditAdmin(user, 'admin_mfa_enrolment_started', {});
  return { secret, otpauth_url: otpauthUrl, expires_at: new Date(nowMs() + PENDING_TTL_MS).toISOString() };
}

/** Confirm enrolment with a code from the pending secret. */
async function confirmEnrolment(user, { code } = {}) {
  requireConfigured();
  await verifyCode(user.uid, code, { pending: true });
  const doc = await load(user.uid);
  const recoveryCodes = makeRecoveryCodes();
  await refOf(user.uid).set({
    uid: user.uid,
    enabled: true,
    secretEnc: doc.pendingSecretEnc,
    pendingSecretEnc: null,
    pendingExpiresAt: null,
    recoveryCodeHashes: recoveryCodes.map(recoveryHash),
    attempts: 0,
    lockedUntil: null,
    lastUsedStep: stepAt(nowMs()),
    enrolledAt: fb.FieldValue.serverTimestamp(),
    updatedAt: fb.FieldValue.serverTimestamp(),
  }, { merge: true });
  await auditAdmin(user, 'admin_mfa_enrolled', {});
  return {
    enrolled: true,
    recovery_codes: recoveryCodes,
    mfa_token: signSession(user.uid, user.auth_time || null),
  };
}

/** Verify a code for this login and mint the MFA session token. */
async function verifySession(user, { code } = {}) {
  requireConfigured();
  const { method, recoveryRemaining } = await verifyCode(user.uid, code);
  await auditAdmin(user, 'admin_mfa_verified', { method });
  return {
    verified: true,
    method,
    recovery_codes_remaining: recoveryRemaining,
    mfa_token: signSession(user.uid, user.auth_time || null),
  };
}

/** Fresh recovery codes; needs a current code. Old codes die. */
async function regenerateRecoveryCodes(user, { code } = {}) {
  requireConfigured();
  await verifyCode(user.uid, code);
  const recoveryCodes = makeRecoveryCodes();
  await refOf(user.uid).set({
    recoveryCodeHashes: recoveryCodes.map(recoveryHash),
    updatedAt: fb.FieldValue.serverTimestamp(),
  }, { merge: true });
  await auditAdmin(user, 'admin_mfa_recovery_regenerated', {});
  return {
    recovery_codes: recoveryCodes,
    mfa_token: signSession(user.uid, user.auth_time || null),
  };
}

/**
 * Reset (disable) MFA for a target admin. Super admin only (route
 * enforces the role), actor proves possession with their own current
 * code, everything audited. The target must enrol again at next login
 * because the gate is enrolment-first; there is no MFA-off state.
 */
async function resetMfa(actor, { uid, code } = {}) {
  requireConfigured();
  const targetUid = String(uid || '').trim();
  if (!targetUid) throw new ApiError(400, 'uid is required', 'TARGET_REQUIRED');
  await verifyCode(actor.uid, code);
  await refOf(targetUid).delete().catch(() => {});
  await auditAdmin(actor, 'admin_mfa_reset', { targetUid, self: targetUid === actor.uid });
  return {
    reset: true,
    uid: targetUid,
    mfa_token: signSession(actor.uid, actor.auth_time || null),
  };
}

/* ---------------- gate (called from middleware/auth.js) ---------------- */
// Fresh step-up defaults to every admin mutation (money, privilege,
// verification, catalogue, campaigns, safety) except low-risk support
// replies/notes and help-content drafts. New admin mutations are
// therefore classified sensitive unless explicitly allowlisted here.
const STEP_UP_ALLOWLIST = [
  /^\/api\/admin\/support\/[^/]+\/(reply|note)$/,
  /^\/api\/admin\/help(\/|$)/,
];
function isSensitivePath(path) {
  if (STEP_UP_ALLOWLIST.some((re) => re.test(path))) return false;
  return path.startsWith('/api/admin/')
    || path === '/api/auth/set-admin-claim'
    || path.startsWith('/api/guarantee/admin/')
    || path === '/api/payments/refund'
    || /^\/api\/disputes\/[^/]+\/(decide|reject)$/.test(path);
}

/**
 * Enforce MFA for an authenticated admin request. No-op when MFA is
 * not configured (no pepper) or the route is an MFA endpoint itself.
 * Throws 403 MFA_ENROLMENT_REQUIRED / MFA_REQUIRED /
 * MFA_STEP_UP_REQUIRED with a code the frontend gate reacts to.
 */
async function assertAdminMfa(req) {
  if (!isConfigured()) return;
  const path = String(req.originalUrl || req.path || '').split('?')[0];
  if (path.startsWith('/api/admin/mfa')) return;
  const doc = await load(req.user.uid);
  if (!isEnrolled(doc)) {
    const err = new ApiError(403, 'Set up two-factor authentication to continue to the admin console.', 'MFA_ENROLMENT_REQUIRED');
    err.details = { enrol_path: '/api/admin/mfa' };
    throw err;
  }
  const session = readSession(req.headers['x-admin-mfa']);
  const sessionOk = session && session.uid === req.user.uid
    && (session.authTime || null) === (req.user.auth_time || null);
  if (!sessionOk) {
    throw new ApiError(403, 'Enter your two-factor code to continue.', 'MFA_REQUIRED');
  }
  const sensitive = req.method !== 'GET' && isSensitivePath(path);
  if (sensitive && nowMs() - Number(session.iat || 0) > FRESH_MS) {
    throw new ApiError(403, 'Enter your two-factor code again to confirm this action.', 'MFA_STEP_UP_REQUIRED');
  }
  req.mfaSession = session;
}

async function hasValidMfaSession(req) {
  if (!isConfigured()) return true;
  const doc = await load(req.user.uid).catch(() => null);
  if (!isEnrolled(doc)) return false;
  const session = readSession(req.headers['x-admin-mfa']);
  if (!(session && session.uid === req.user.uid
    && (session.authTime || null) === (req.user.auth_time || null))) return false;
  const path = String(req.originalUrl || req.path || '').split('?')[0];
  if (req.method !== 'GET' && isSensitivePath(path)
    && nowMs() - Number(session.iat || 0) > FRESH_MS) return false;
  req.mfaSession = session;
  return true;
}

module.exports = {
  isConfigured, status, startEnrolment, confirmEnrolment, verifySession,
  regenerateRecoveryCodes, resetMfa, assertAdminMfa, hasValidMfaSession, isSensitivePath,
  // exported for tests
  _test: {
    base32Encode, base32Decode, totpAt, matchTotp, stepAt, signSession,
    readSession, encryptSecret, decryptSecret, recoveryHash,
    setNow: (fn) => { nowMs = fn || (() => Date.now()); },
    MAX_ATTEMPTS, LOCK_MS, FRESH_MS, SESSION_TTL_MS,
  },
};
