'use strict';
/**
 * Cloudflare Turnstile verification (launch checklist item 5).
 *
 * Env-gated: when TURNSTILE_SECRET_KEY is unset the middleware is a no-op
 * (no friction, current behaviour). Once the owner sets the secret — which
 * must only happen after the frontend widget is live and sending tokens —
 * verification is FAIL-CLOSED: a missing/invalid token, a siteverify
 * rejection, or a network error all reject the request with 403.
 *
 * Token sources (first present wins): body.turnstile_token,
 * body['cf-turnstile-response'], header x-turnstile-token.
 */
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

let fetchImpl = (...args) => fetch(...args);

function isConfigured() {
  return Boolean(process.env.TURNSTILE_SECRET_KEY);
}

function tokenFrom(req) {
  const body = req.body || {};
  return body.turnstile_token || body['cf-turnstile-response']
    || req.headers['x-turnstile-token'] || null;
}

async function verifyTurnstileToken(token, remoteIp) {
  const params = new URLSearchParams({
    secret: process.env.TURNSTILE_SECRET_KEY,
    response: String(token),
  });
  if (remoteIp) params.set('remoteip', String(remoteIp));
  const res = await fetchImpl(SITEVERIFY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return false;
  const data = await res.json().catch(() => null);
  return data?.success === true;
}

/**
 * verifyTurnstile() — apply to public/guest forms.
 * verifyTurnstile({ guestOnly: true }) — signed-in users skip the check
 * (they already passed Firebase auth); guests must pass when configured.
 */
function verifyTurnstile({ guestOnly = false } = {}) {
  return async (req, res, next) => {
    if (!isConfigured()) return next();
    if (guestOnly && req.user?.uid) return next();
    const token = tokenFrom(req);
    if (!token) {
      return next(new ApiError(403, 'Bot verification required. Please complete the verification and try again.', 'TURNSTILE_REQUIRED'));
    }
    try {
      const ok = await verifyTurnstileToken(token, req.ip);
      if (!ok) {
        return next(new ApiError(403, 'Bot verification failed. Please try again.', 'TURNSTILE_FAILED'));
      }
      return next();
    } catch (err) {
      // Fail closed when configured: an unreachable verifier must not
      // silently turn the check off.
      Logger.warn(`Turnstile verification error (failing closed): ${err.message}`);
      return next(new ApiError(403, 'Bot verification unavailable. Please try again shortly.', 'TURNSTILE_UNAVAILABLE'));
    }
  };
}

module.exports = {
  verifyTurnstile, isConfigured, tokenFrom,
  _setFetchForTests(fn) { fetchImpl = fn; },
  _resetForTests() { fetchImpl = (...args) => fetch(...args); },
};
