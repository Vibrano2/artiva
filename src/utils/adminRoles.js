// Scoped admin roles (docs/ADMIN_ROLES.md). Server enforces; UI only hides.
export const ADMIN_ROLE_LABELS = {
  super_admin: 'Super admin', support: 'Support', disputes: 'Disputes',
  finance: 'Finance', catalogue: 'Catalogue & materials', academy: 'Academy',
  analytics: 'Analytics (read-only)',
};
export const ADMIN_SCREEN_ROLES = {
  admin_dash: null, // any admin
  admin_security: null, // own-account security, any admin
  admin_analytics: ['analytics', 'finance'],
  admin_ops: ['analytics', 'finance'],
  admin_promos: ['finance'],
  admin_catalogue: ['catalogue'],
  admin_trust: ['support'],
  admin_safety: ['support'],
  admin_support: ['support'],
  admin_pro: ['finance'],
  admin_queue: ['support'],
  admin_disputes: ['disputes'],
  admin_materials: ['catalogue'],
  admin_guarantee: ['finance', 'disputes', 'analytics'],
  admin_academy: ['academy'],
  admin_proforma: ['finance'],
  admin_admins: ['super_admin'],
  admin_email_campaigns: ['finance', 'support'],
};
export function adminRolesOf(user) {
  if (!user || user.role !== 'admin') return [];
  // Older backend without admin_roles: treat as super (legacy behaviour).
  return Array.isArray(user.admin_roles) ? user.admin_roles : ['super_admin'];
}
export function canAccessAdminScreen(user, screen, hostKind = null) {
  let roles = adminRolesOf(user);
  if (!roles.length) return false;
  // Admin and superadmin are separate surfaces: on admin host only
  // allocated scoped roles count, super_admin functions stay on
  // superadmin host. On superadmin host super_admin has all functions.
  if (hostKind === 'admin') roles = roles.filter((role) => role !== 'super_admin');
  if (!roles.length) return false;
  if (roles.includes('super_admin')) return true;
  const needed = ADMIN_SCREEN_ROLES[screen];
  if (needed === null) return true;
  if (!needed) return false;
  return needed.some((r) => roles.includes(r));
}
