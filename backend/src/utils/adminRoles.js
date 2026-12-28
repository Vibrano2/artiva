'use strict';
/**
 * Scoped admin roles (docs/ADMIN_ROLES.md).
 * Claims: { admin: true, adminRoles: ['support', ...] }.
 * Backward compat: env ADMIN_UID, or legacy claim admin:true with NO
 * adminRoles claim, is super_admin. A scoped admin (admin:true WITH
 * adminRoles) is NOT a general bypass, participant checks elsewhere use
 * isSuperAdmin()/hasAdminRole() explicitly.
 */
const ADMIN_ROLES = ['super_admin', 'support', 'disputes', 'finance', 'catalogue', 'academy', 'analytics'];

function normalizeRoles(input) {
  if (!Array.isArray(input)) return [];
  return [...new Set(input.map((r) => String(r || '').trim()).filter((r) => ADMIN_ROLES.includes(r)))];
}

function adminRoles(user) {
  if (!user || !user.uid) return [];
  if (process.env.ADMIN_UID && user.uid === process.env.ADMIN_UID) return ['super_admin'];
  if (user.admin !== true) return [];
  if (user.adminRoles === undefined || user.adminRoles === null) return []; // legacy admin:true alone grants nothing; roles must be explicit
  return normalizeRoles(user.adminRoles);
}

const isSuperAdmin = (user) => adminRoles(user).includes('super_admin');
const isAnyAdmin = (user) => adminRoles(user).length > 0;
/** Legacy name kept for participant-bypass call sites: super only. */
const isAdminUser = isSuperAdmin;
function hasAdminRole(user, ...roles) {
  const mine = adminRoles(user);
  if (!mine.length) return false;
  if (mine.includes('super_admin')) return true;
  if (!roles.length) return true;
  return roles.some((r) => mine.includes(r));
}

module.exports = { ADMIN_ROLES, normalizeRoles, adminRoles, isSuperAdmin, isAnyAdmin, isAdminUser, hasAdminRole };
