const helmet = require('helmet');
const cors = require('cors');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { randomUUID, timingSafeEqual } = require('crypto');
const { ApiError } = require('../utils/errors');

function allowedOrigins() {
  const fromEnv = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (fromEnv.length) return fromEnv;
  if (process.env.NODE_ENV !== 'production') {
    return ['http://localhost:3000', 'http://localhost:5173', 'http://127.0.0.1:3000', 'http://127.0.0.1:5173'];
  }
  // Production defaults: the Artiva web origins (main + admin hosts).
  // CORS_ORIGINS env overrides when set.
  return ['https://myartiva.app', 'https://www.myartiva.app',
    'https://admin.myartiva.app', 'https://superadmin.myartiva.app'];
}

const corsMiddleware = cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true); // same-origin / non-browser
    return callback(null, allowedOrigins().includes(origin));
  },
  credentials: true,
});

const limiter = (windowMs, max, code) => rateLimit({
  windowMs, max, standardHeaders: true, legacyHeaders: false,
  message: { success: false, status: 429, error: 'Too many requests, please try again later.', message: 'Too many requests, please try again later.', code },
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false,
  // Paystack webhooks are signature-verified and must never 429 on a burst
  // or shared NAT; the HMAC check is the gate there.
  skip: (req) => /\/webhook$/.test(req.path || '') || req.path === '/api/webhooks/robase'
    || req.path === '/health' || req.path === '/api/health',
  message: { success: false, status: 429, error: 'Too many requests, please try again later.', message: 'Too many requests, please try again later.', code: 'RATE_LIMIT_EXCEEDED' },
});
const userLimiter = (max, code, label) => rateLimit({
  windowMs: 60 * 60 * 1000, max, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}:${req.user?.uid || 'anon'}`,
  message: { success: false, status: 429, error: `Too many ${label}, please try again later.`, message: `Too many ${label}, please try again later.`, code },
});
const paymentLimiter = userLimiter(30, 'PAYMENT_RATE_LIMIT_EXCEEDED', 'payment attempts');
const uploadLimiter = userLimiter(30, 'UPLOAD_RATE_LIMIT_EXCEEDED', 'uploads');
const chatLimiter = userLimiter(300, 'CHAT_RATE_LIMIT_EXCEEDED', 'messages');
// Mark-read fires on chat open + poll when new messages land; typing is a
// heartbeat (mobile sends at most every 5s while composing). Both are
// participant-checked in the route; these caps only blunt abuse loops.
const chatReadLimiter = userLimiter(600, 'CHAT_RATE_LIMIT_EXCEEDED', 'chat read receipts');
const chatTypingLimiter = userLimiter(1200, 'CHAT_RATE_LIMIT_EXCEEDED', 'typing signals');
const jobCreateLimiter = userLimiter(30, 'JOB_RATE_LIMIT_EXCEEDED', 'job posts');
const resolveLimiter = userLimiter(10, 'RESOLVE_RATE_LIMIT_EXCEEDED', 'bank account lookups');
const otpLimiter = limiter(60 * 60 * 1000, 10, 'OTP_RATE_LIMIT_EXCEEDED');
const authLimiter = limiter(15 * 60 * 1000, 30, 'AUTH_RATE_LIMIT_EXCEEDED');
// Admin MFA attempts: per IP+uid (runs after requireAdmin). The
// per-account 5-fail lock in services/adminMfa.js is the real gate;
// this only blunts loops across enrol/verify/reset endpoints.
const mfaLimiter = userLimiter(60, 'MFA_RATE_LIMIT_EXCEEDED', 'MFA attempts');
// Quote submit/edit: 30/hour per IP+uid (runs after requireAuth, so uid set).
const quoteLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}:${req.user?.uid || 'anon'}`,
  message: { success: false, status: 429, error: 'Too many quote submissions, please try again later.', message: 'Too many quote submissions, please try again later.', code: 'QUOTE_RATE_LIMIT_EXCEEDED' },
});

// Public share-link views: generous for a trusted person refreshing,
// tight enough to blunt token guessing/scraping.
const shareLinkLimiter = limiter(15 * 60 * 1000, 120, 'RATE_LIMIT_EXCEEDED');
// SOS triggers per IP+uid (service also caps 3/hour/user + one open/job).
const sosLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}:${req.user?.uid || 'anon'}`,
  message: { success: false, status: 429, error: 'Too many SOS requests. If you are in immediate danger, call 112.', message: 'Too many SOS requests. If you are in immediate danger, call 112.', code: 'SOS_RATE_LIMITED' },
});

// Support ticket creation: route-level IP cap; the service also throttles
// per guest contact (email/phone) and IP hash.
const supportGuestLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}:${req.user?.uid || 'guest'}`,
  message: { success: false, status: 429, error: 'Too many support tickets, please try again later.', message: 'Too many support tickets, please try again later.', code: 'TICKET_RATE_LIMITED' },
});

// Profile/registration writes (artisan registration, profile updates):
// 30/hour per IP+uid, generous for a human, tight for account farming.
const profileLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}:${req.user?.uid || 'anon'}`,
  message: { success: false, status: 429, error: 'Too many profile updates, please try again later.', message: 'Too many profile updates, please try again later.', code: 'PROFILE_RATE_LIMIT_EXCEEDED' },
});

// Unsubscribe links: public but token-gated; cap guessing/spam per IP.
const unsubscribeLimiter = limiter(60 * 60 * 1000, 30, 'RATE_LIMIT_EXCEEDED');

// Push subscribe/test: 20/hour per IP+uid (test push only ever targets the
// caller's own devices, but it still must not become a spam cannon).
const promoLimiter = userLimiter(20, 'PROMO_RATE_LIMIT_EXCEEDED', 'promo checks');
const searchLimiter = limiter(15 * 60 * 1000, 120, 'SEARCH_RATE_LIMIT_EXCEEDED');
const cronLimiter = limiter(60 * 60 * 1000, 120, 'CRON_RATE_LIMIT_EXCEEDED');
const pushLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}:${req.user?.uid || 'anon'}`,
  message: { success: false, status: 429, error: 'Too many push requests, please try again later.', message: 'Too many push requests, please try again later.', code: 'PUSH_RATE_LIMITED' },
});

function requestId(req, res, next) {
  const supplied = String(req.headers['x-request-id'] || '');
  req.id = /^[A-Za-z0-9._-]{8,128}$/.test(supplied) ? supplied : randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
}

/** Cron guard: x-cron-secret matching CRON_SECRET, or an admin Firebase token. Fail closed. */
function requireCronOrAdmin(req, res, next) {
  const secret = process.env.CRON_SECRET || '';
  const provided = req.headers['x-cron-secret'] || '';
  if (secret && provided) {
    const a = Buffer.from(String(provided));
    const b = Buffer.from(secret);
    if (a.length === b.length && timingSafeEqual(a, b)) return next();
    return next(new ApiError(401, 'Invalid cron secret', 'UNAUTHENTICATED'));
  }
  if (!req.headers.authorization) {
    return next(new ApiError(401, 'Cron secret or admin authentication required', 'UNAUTHENTICATED'));
  }
  const { requireRole } = require('./auth');
  return requireRole('super_admin')(req, res, next);
}

/**
 * Security headers (items 6+8). The backend serves JSON plus a few SEO
 * HTML pages (inline styles only, no scripts), so CSP can stay strict:
 * default-src 'none' with style/img allowances for those pages. HSTS is
 * set without preload (preload is hard to undo; owner decision, see
 * docs/LAUNCH_SECURITY.md). CORP same-site lets myartiva.app load
 * api.myartiva.app images while blocking unrelated origins.
 */
const helmetBase = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'none'"],
      styleSrc: ["'unsafe-inline'"],
      imgSrc: ["'self'", 'https:', 'data:'],
      baseUri: ["'none'"],
      frameAncestors: ["'none'"],
      formAction: ["'none'"],
    },
  },
  strictTransportSecurity: { maxAge: 15552000, includeSubDomains: true },
  referrerPolicy: { policy: 'no-referrer' },
  crossOriginResourcePolicy: { policy: 'same-site' },
  crossOriginOpenerPolicy: { policy: 'same-origin' },
  frameguard: { action: 'deny' },
  noSniff: true,
  hidePoweredBy: true,
});

function helmetMiddleware(req, res, next) {
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self), payment=(self), usb=(), serial=(), bluetooth=()');
  return helmetBase(req, res, next);
}

/**
 * Reject dangerous object keys at the boundary: prototype pollution
 * (__proto__/constructor/prototype) and NoSQL operator keys ($...).
 * Values are untouched, so prices/text containing $ stay valid.
 */
function rejectDangerousKeys(req, res, next) {
  const seen = new Set();
  const bad = (v, depth) => {
    if (!v || typeof v !== 'object' || depth > 12 || seen.has(v)) return false;
    seen.add(v);
    for (const [k, val] of Object.entries(v)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype' || k.startsWith('$')) return true;
      if (bad(val, depth + 1)) return true;
    }
    return false;
  };
  if (bad(req.body, 0) || bad(req.query, 0)) {
    return next(new ApiError(400, 'Invalid request data.', 'INVALID_INPUT'));
  }
  return next();
}

/**
 * HTTPS redirect (item 8): in production, when the proxy reports the
 * original request was plain HTTP, 301 to the https URL. Only trusts
 * x-forwarded-proto when TRUST_PROXY is set (i.e. we really are behind
 * the cPanel/LiteSpeed proxy that sets it); otherwise a client could
 * spoof the header. Health checks and webhooks are exempt so provider
 * callbacks never bounce. No cookies are set anywhere in this backend
 * (Bearer-token auth), so there are no cookie flags to harden.
 */
function httpsRedirect(req, res, next) {
  if (process.env.NODE_ENV !== 'production') return next();
  if (!process.env.TRUST_PROXY) return next();
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  if (proto !== 'http') return next();
  if (req.path === '/health' || req.path === '/api/health'
    || req.path.includes('webhook')) return next();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  const allowedHosts = ['api.myartiva.app','myartiva.app','www.myartiva.app','admin.myartiva.app','superadmin.myartiva.app'];
  if (!allowedHosts.includes(host)) return next();
  return res.redirect(301, `https://${host}${req.originalUrl}`);
}

/** Express 'trust proxy' value from TRUST_PROXY (unset = false, safe default). */
function trustProxySetting() {
  const raw = process.env.TRUST_PROXY;
  if (!raw) return false;
  if (/^\d+$/.test(raw)) return Number(raw);
  if (raw === 'true') return 1; // one proxy hop (cPanel/LiteSpeed), never blanket-true
  return raw; // explicit IP/subnet list, passed through to Express
}

module.exports = {
  helmetMiddleware,
  corsMiddleware, apiLimiter, otpLimiter, authLimiter, mfaLimiter, quoteLimiter,
  shareLinkLimiter, sosLimiter, supportGuestLimiter, profileLimiter,
  unsubscribeLimiter, pushLimiter, searchLimiter, cronLimiter, promoLimiter, paymentLimiter, uploadLimiter, chatLimiter, chatReadLimiter, chatTypingLimiter, jobCreateLimiter, resolveLimiter, requestId, requireCronOrAdmin, allowedOrigins,
  httpsRedirect, trustProxySetting, limiter, rejectDangerousKeys,
};
