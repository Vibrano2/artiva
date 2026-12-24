const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { isAnyAdmin, hasAdminRole, adminRoles } = require('../utils/adminRoles');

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

function forbidden(roles) {
  const err = new ApiError(403, `Administrator role required: ${roles.join(' or ')}.`, 'ADMIN_ROLE_REQUIRED');
  err.details = { required_roles: roles };
  return err;
}

/** Audit successful sensitive admin actions (writes + sensitive exports). */
function auditOnFinish(req, res) {
  if (req._adminAuditHooked) return;
  req._adminAuditHooked = true;
  res.on('finish', () => {
    const sensitiveGet = /export\.csv|id-document/.test(req.path || '');
    if ((req.method === 'GET' && !sensitiveGet) || res.statusCode >= 400) return;
    const { auditAdmin } = require('../services/adminAudit');
    auditAdmin(req.user, 'admin_action', {
      method: req.method, path: req.originalUrl?.split('?')[0] || req.path, status: res.statusCode,
    }).catch(() => {});
  });
}

/**
 * requireRole('support', 'disputes') — super_admin passes all.
 * analytics is read-only: it never satisfies a non-GET requirement, even
 * if a route lists it.
 */
function requireRole(...roles) {
  return (req, res, next) => {
    requireAuth(req, res, (err) => {
      if (err) return next(err);
      req.adminRoles = adminRoles(req.user);
      const effective = req.method === 'GET' ? roles : roles.filter((r) => r !== 'analytics');
      if (!hasAdminRole(req.user, ...effective)) return next(forbidden(effective.length ? effective : roles));
      auditOnFinish(req, res);
      return next();
    });
  };
}

/** Any scoped admin (used only where scope is applied per-route after). */
async function requireAdmin(req, res, next) {
  requireAuth(req, res, (err) => {
    if (err) return next(err);
    req.adminRoles = adminRoles(req.user);
    if (!isAnyAdmin(req.user)) return next(forbidden(['admin']));
    auditOnFinish(req, res);
    next();
  });
}

async function optionalAuth(req, res, next) {
  try {
    if ((req.headers.authorization || '').startsWith('Bearer ')) {
      req.user = await verifyBearer(req);
      req.auth = { uid: req.user.uid, token: req.user };
      req.adminRoles = adminRoles(req.user);
    }
  } catch { /* anonymous */ }
  next();
}

module.exports = { requireAuth, requireAdmin, requireRole, optionalAuth, verifyBearer };
