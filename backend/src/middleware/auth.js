const { auth } = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');

async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new ApiError(401, 'Authentication token required (Bearer <token>).', 'UNAUTHENTICATED');
    }

    const token = authHeader.split('Bearer ')[1].trim();
    if (!token) {
      throw new ApiError(401, 'Invalid authentication token.', 'UNAUTHENTICATED');
    }

    const decoded = await auth.verifyIdToken(token);
    req.user = decoded;
    req.auth = {
      uid: decoded.uid,
      token: decoded
    };
    next();
  } catch (err) {
    if (err instanceof ApiError) return next(err);
    Logger.warn('Auth token verification failed:', err.message);
    return next(new ApiError(401, 'Invalid or expired authentication token.', 'UNAUTHENTICATED'));
  }
}

async function requireAdmin(req, res, next) {
  requireAuth(req, res, (err) => {
    if (err) return next(err);
    const adminUid = process.env.ADMIN_UID || '';
    const isAdmin = req.user.admin === true || (adminUid && req.user.uid === adminUid);
    if (!isAdmin) {
      return next(new ApiError(403, 'Administrator access required.', 'PERMISSION_DENIED'));
    }
    next();
  });
}

async function optionalAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split('Bearer ')[1].trim();
      if (token) {
        const decoded = await auth.verifyIdToken(token);
        req.user = decoded;
        req.auth = { uid: decoded.uid, token: decoded };
      }
    }
  } catch (err) {
    // Ignore token errors for optional auth
  }
  next();
}

module.exports = {
  requireAuth,
  requireAdmin,
  optionalAuth
};
