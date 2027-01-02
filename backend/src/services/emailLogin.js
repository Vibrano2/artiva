'use strict';
/**
 * Backend-mediated email/password sign-in for the admin hosts
 * (docs/ACCOUNT_LOCKOUT.md).
 *
 * Email/password used to be checked by the Firebase client SDK in
 * the browser, so no Artiva server ever saw a failed attempt and
 * account lockout was impossible to enforce. This endpoint moves
 * the check behind the backend: lockout claim first (locked
 * accounts never reach Firebase), then Identity Toolkit
 * signInWithPassword, then a Firebase custom token for the web
 * client to signInWithCustomToken. The password is forwarded to
 * Google over TLS and never stored or logged.
 *
 * Config: FIREBASE_WEB_API_KEY (the same public web API key the
 * frontend bundle already carries; it identifies the project, it
 * is not a secret). Without it the endpoint answers 503
 * EMAIL_LOGIN_NOT_CONFIGURED and the web client falls back to the
 * legacy direct Firebase sign-in, so deploying this code before
 * setting the env cannot lock admins out. Setting the env is the
 * deploy gate that turns enforcement on.
 */
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const Lockout = require('./accountLockout');

const IDENTITY_TOOLKIT_URL = 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword';

let fetchImpl = (...args) => fetch(...args);

function apiKey() {
  return process.env.FIREBASE_WEB_API_KEY || null;
}
const isConfigured = () => Boolean(apiKey());

/**
 * Verify email/password and mint a custom token.
 * Throws 400 INVALID_CREDENTIALS (generic: unknown email and wrong
 * password are indistinguishable), 429 ACCOUNT_LOCKED,
 * 503 EMAIL_LOGIN_NOT_CONFIGURED / LOGIN_UNAVAILABLE.
 */
async function emailLogin(emailRaw, passwordRaw) {
  const email = Lockout.normalizeIdentifier('email', emailRaw);
  const password = String(passwordRaw ?? '');
  if (!email || !password) {
    throw new ApiError(400, 'Invalid email or password.', 'INVALID_CREDENTIALS');
  }
  if (!isConfigured()) {
    throw new ApiError(503, 'Email sign-in is not available right now.', 'EMAIL_LOGIN_NOT_CONFIGURED');
  }

  // Claim before Firebase sees the attempt: locked accounts spend
  // no provider resources, parallel guesses share the budget.
  const claim = await Lockout.claimAttempt('email', email);

  let response;
  try {
    response = await fetchImpl(`${IDENTITY_TOOLKIT_URL}?key=${encodeURIComponent(apiKey())}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
  } catch (err) {
    await Lockout.releaseClaim(claim); // provider unreachable is not a credential failure
    Logger.warn(`Email login provider unreachable: ${err.message}`);
    throw new ApiError(503, 'Sign-in is not available right now. Please try again later.', 'LOGIN_UNAVAILABLE');
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.localId) {
    const providerCode = String(data?.error?.message || '');
    if (/TOO_MANY_ATTEMPTS|QUOTA/.test(providerCode)) {
      // Firebase's own throttle: keep the claim (it was a real
      // attempt) and answer with the same generic lockout copy.
      Lockout.confirmFailure(claim);
      throw new ApiError(429, 'Too many requests. Please try again later.', 'ACCOUNT_LOCKED');
    }
    if (response.status >= 500) {
      await Lockout.releaseClaim(claim);
      throw new ApiError(503, 'Sign-in is not available right now. Please try again later.', 'LOGIN_UNAVAILABLE');
    }
    // INVALID_LOGIN_CREDENTIALS / EMAIL_NOT_FOUND / INVALID_PASSWORD
    // / USER_DISABLED all collapse to one generic failure; the
    // claim already counted it toward lockout.
    Lockout.confirmFailure(claim);
    throw new ApiError(400, 'Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  await Lockout.recordSuccess('email', email);
  const customToken = await fb.auth.createCustomToken(data.localId);
  return { customToken, uid: data.localId };
}

module.exports = {
  emailLogin,
  isConfigured,
  _test: { setFetch: (fn) => { fetchImpl = fn || ((...args) => fetch(...args)); } },
};
