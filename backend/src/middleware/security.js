const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const { randomUUID, timingSafeEqual } = require('crypto');
const { ApiError } = require('../utils/errors');

function allowedOrigins() {
  const fromEnv = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (fromEnv.length) return fromEnv;
  if (process.env.NODE_ENV !== 'production') {
    return ['http://localhost:3000', 'http://localhost:5173', 'http://127.0.0.1:3000', 'http://127.0.0.1:5173'];
  }
  return []; // production: same-origin / no-Origin only unless CORS_ORIGINS set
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

const apiLimiter = limiter(15 * 60 * 1000, 300, 'RATE_LIMIT_EXCEEDED');
const otpLimiter = limiter(60 * 60 * 1000, 10, 'OTP_RATE_LIMIT_EXCEEDED');
const authLimiter = limiter(15 * 60 * 1000, 30, 'AUTH_RATE_LIMIT_EXCEEDED');
// Quote submit/edit: 30/hour per IP+uid (runs after requireAuth, so uid set).
const quoteLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}:${req.user?.uid || 'anon'}`,
  message: { success: false, status: 429, error: 'Too many quote submissions, please try again later.', message: 'Too many quote submissions, please try again later.', code: 'QUOTE_RATE_LIMIT_EXCEEDED' },
});

function requestId(req, res, next) {
  req.id = req.headers['x-request-id'] || randomUUID();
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
  const { requireAdmin } = require('./auth');
  return requireAdmin(req, res, next);
}

module.exports = {
  helmetMiddleware: helmet(),
  corsMiddleware, apiLimiter, otpLimiter, authLimiter, quoteLimiter, requestId, requireCronOrAdmin, allowedOrigins,
};
