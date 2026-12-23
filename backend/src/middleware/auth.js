const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { isAdminUser } = require('../utils/helpers');

async function verifyBearer(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) throw new ApiError(401, 'Authentication token required.', 'UNAUTHENTICATED');
  const token = header.slice(7).trim();
  if (!token) throw new ApiError(401, 'Invalid authentication token.', 'UNAUTHENTICATED');
  return fb.auth.verifyIdToken(token);
}

async function requireAuth(req, res, next) {
  try {
    req.user = await verifyBearer(req);
    req.auth = { uid: req.user.uid, token: req.user };
    next();
  } catch (err) {
    if (err instanceof ApiError) return next(err);
    if (err.status === 503) return next(err);
    Logger.warn(`Auth token verification failed: ${err.message}`);
    return next(new ApiError(401, 'Invalid or expired authentication token.', 'UNAUTHENTICATED'));
  }
}

async function requireAdmin(req, res, next) {
  requireAuth(req, res, (err) => {
    if (err) return next(err);
    if (!isAdminUser(req.user)) return next(new ApiError(403, 'Administrator access required.', 'PERMISSION_DENIED'));
    next();
  });
}

async function optionalAuth(req, res, next) {
  try {
    if ((req.headers.authorization || '').startsWith('Bearer ')) {
      req.user = await verifyBearer(req);
      req.auth = { uid: req.user.uid, token: req.user };
    }
  } catch { /* anonymous */ }
  next();
}

module.exports = { requireAuth, requireAdmin, optionalAuth, verifyBearer };
