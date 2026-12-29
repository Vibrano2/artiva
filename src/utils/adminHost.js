// Admin subdomains (owner directive 2026-12-28, like AXE229):
//   admin.myartiva.app      scoped admins (any allocated admin role)
//   superadmin.myartiva.app super admin only
// Same frontend build + shared cPanel docroot as myartiva.app; the app
// detects the hostname and gates before rendering anything else.
// Server still enforces every admin API by role claims; this is UX
// gating, never the security boundary. Main site /admin keeps working.
import { adminRolesOf } from './adminRoles.js';

export function adminHostKind(hostname = '') {
  const host = String(hostname).toLowerCase();
  if (host === 'admin.myartiva.app') return 'admin';
  if (host === 'superadmin.myartiva.app') return 'superadmin';
  return null;
}

export function currentAdminHostKind() {
  if (typeof window === 'undefined') return null;
  return adminHostKind(window.location.hostname);
}

export function canUseAdminHost(user, kind) {
  if (!kind) return true;
  const roles = adminRolesOf(user);
  if (!roles.length) return false;
  if (kind === 'superadmin') return roles.includes('super_admin');
  return roles.some((role) => role !== 'super_admin'); // admin host: scoped admins only, superadmin stays separate
}

export const ADMIN_HOST_LABELS = {
  admin: 'Artiva Admin',
  superadmin: 'Artiva Super Admin',
};
