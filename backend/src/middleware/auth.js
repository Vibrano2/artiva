const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { isAnyAdmin, hasAdminRole, normalizeRoles } = require('../utils/adminRoles');

async function verifyBearer(req, { checkRevoked = false } = {}) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) throw new ApiError(401, 'Authentication token required.', 'UNAUTHENTICATED');
  const token = header.slice(7).trim();
  if (!token) throw new ApiError(401, 'Invalid authentication token.', 'UNAUTHENTICATED');
  // Admin routes pass checkRevoked so a revoked admin's still-unexpired
  // ID token dies immediately instead of living out its ~1h lifetime.
  return fb.auth.verifyIdToken(token, checkRevoked);
}

/**
 * Current admin authority comes from the server-side adminUsers record,
 * never from token claims: claims can be stale for up to an hour after a
 * revoke/demotion, and a legacy admin:true claim grants nothing. The only
 * exception is env ADMIN_UID, the break-glass super admin. No adminUsers
 * record means no admin authority, whatever the token says.
 * Returns { roles, revoked }.
 */
async function currentAdminAuthority(uid) {
  if (process.env.ADMIN_UID && uid === process.env.ADMIN_UID) {
    return { roles: ['super_admin'], revoked: false };
  }
  const snap = await fb.db.collection('adminUsers').doc(uid).get().catch(() => null);
  if (!snap?.exists) return { roles: [], revoked: false };
  const data = snap.data();
  if (data.status === 'revoked') return { roles: [], revoked: true };
  return { roles: normalizeRoles(data.roles), revoked: false };
}

/** Overwrite any claim-derived admin fields with current stored truth. */
async function applyAdminAuthority(req) {
  const { roles, revoked } = await currentAdminAuthority(req.user.uid);
  req.adminRoles = roles;
  req.adminRevoked = revoked;
  req.user = { ...req.user, admin: roles.length > 0, adminRoles: roles };
  return { roles, revoked };
}

const hasAdminClaim = (user) => Boolean(user)
  && (user.admin === true || user.adminRoles !== undefined
    || (process.env.ADMIN_UID && user.uid === process.env.ADMIN_UID));

/**
 * Server-side admin authority check, run on every admin route:
 * 1. checkRevoked token verification (revoked refresh = dead token).
 * 2. adminUsers record is authoritative: revoked status or reduced
 *    roles apply immediately, whatever stale claims say.
 */
async function requireAdminAuthority(req) {
  req.user = await verifyBearer(req, { checkRevoked: true });
  req.auth = { uid: req.user.uid, token: req.user };
  const { revoked } = await applyAdminAuthority(req);
  if (revoked) {
    throw new ApiError(403, 'Your admin access has been revoked.', 'ADMIN_REVOKED');
  }
}

async function requireAuth(req, res, next) {
  try {
    req.user = await verifyBearer(req);
    req.auth = { uid: req.user.uid, token: req.user };
    // Participant-bypass checks on ordinary routes (jobs, chat, disputes,
    // payments...) read req.user admin fields, so a token carrying admin
    // claims must be re-resolved against the current adminUsers record:
    // a revoked/demoted admin keeps only their ordinary user access.
    // Claim-less tokens skip the lookup; they carry no authority to strip
    // (admin routes and profile resolution check the record themselves).
    if (hasAdminClaim(req.user)) await applyAdminAuthority(req);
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
 * requireRole('support', 'disputes'), super_admin passes all.
 * analytics is read-only: it never satisfies a non-GET requirement, even
 * if a route lists it.
 */
function requireRole(...roles) {
  return async (req, res, next) => {
    try {
      await requireAdminAuthority(req);
    } catch (err) {
      if (err instanceof ApiError) return next(err);
      if (err.status === 503) return next(err);
      Logger.warn(`Admin token verification failed: ${err.message}`);
      return next(new ApiError(401, 'Invalid or expired authentication token.', 'UNAUTHENTICATED'));
    }
    const effective = req.method === 'GET' ? roles : roles.filter((r) => r !== 'analytics');
    if (!hasAdminRole(req.user, ...effective)) return next(forbidden(effective.length ? effective : roles));
    auditOnFinish(req, res);
    return next();
  };
}

/** Any scoped admin (used only where scope is applied per-route after). */
async function requireAdmin(req, res, next) {
  try {
    await requireAdminAuthority(req);
  } catch (err) {
    if (err instanceof ApiError) return next(err);
    if (err.status === 503) return next(err);
    Logger.warn(`Admin token verification failed: ${err.message}`);
    return next(new ApiError(401, 'Invalid or expired authentication token.', 'UNAUTHENTICATED'));
  }
  if (!isAnyAdmin(req.user)) return next(forbidden(['admin']));
  auditOnFinish(req, res);
  return next();
}

async function optionalAuth(req, res, next) {
  try {
    if ((req.headers.authorization || '').startsWith('Bearer ')) {
      req.user = await verifyBearer(req);
      req.auth = { uid: req.user.uid, token: req.user };
      req.adminRoles = [];
      if (hasAdminClaim(req.user)) await applyAdminAuthority(req);
    }
  } catch { /* anonymous */ }
  next();
}

module.exports = {
  requireAuth, requireAdmin, requireRole, optionalAuth, verifyBearer,
  currentAdminAuthority, applyAdminAuthority,
};
