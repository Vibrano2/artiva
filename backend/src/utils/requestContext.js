'use strict';
/**
 * Per-request security context (detection + IR batch): hashed IP,
 * truncated user agent and request id, carried through async calls
 * with AsyncLocalStorage so audit writers deep in services (admin
 * audit, lockout audit, bank-change audit) record who/where without
 * every signature taking req. Plain IPs are never stored: ipHash is
 * an HMAC keyed by the existing pepper chain (same chain as
 * accountLockout), so audit rows cannot be reversed to an address
 * without the pepper. Explicit ctx arguments always win over the
 * ambient context (tests, cron).
 */
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');

const storage = new AsyncLocalStorage();
const UA_MAX = 160;

function pepper() {
  return process.env.SECURITY_HASH_PEPPER || process.env.OTP_PEPPER || process.env.FILE_LINK_SECRET
    || process.env.ADMIN_MFA_PEPPER || null;
}

function hashIp(ip) {
  const value = String(ip || '').trim();
  if (!value) return null;
  const material = `artiva-ip:${value}`;
  const secret = pepper();
return secret ? crypto.createHmac('sha256', secret).update(material).digest('hex') : null;
}

function cleanUa(ua) {
  const value = String(ua || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return value ? value.slice(0, UA_MAX) : null;
}

function cleanRequestId(id) {
  const value = String(id || '').trim();
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value) ? value : null;
}

/** Build a context from an Express req (or a plain {ip, ua, requestId}). */
function contextFromReq(req) {
  if (!req) return null;
  return {
    ipHash: req.ipHash || hashIp(req.ip),
    ua: cleanUa(req.ua || req.headers?.['user-agent']),
    requestId: cleanRequestId(req.requestId || req.id || req.headers?.['x-request-id']),
  };
}

/** Normalize an explicit ctx (may carry raw ip) into stored fields. */
function contextFields(ctx) {
  const source = ctx || storage.getStore() || null;
  if (!source) return { ipHash: null, ua: null, requestId: null };
  return {
    ipHash: source.ipHash || hashIp(source.ip),
    ua: cleanUa(source.ua),
    requestId: cleanRequestId(source.requestId),
  };
}

function currentContext() {
  return storage.getStore() || null;
}

function runWithContext(ctx, fn) {
  return storage.run(contextFields(ctx), fn);
}

/** Express middleware: mount after requestId. Never blocks. */
function requestContextMiddleware(req, res, next) {
  return storage.run(contextFromReq(req), () => next());
}

module.exports = {
  hashIp, cleanUa, cleanRequestId, contextFromReq, contextFields,
  currentContext, runWithContext, requestContextMiddleware, UA_MAX,
};
