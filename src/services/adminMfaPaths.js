// Paths whose backend handlers run the admin MFA gate
// (requireAdmin / requireRole in backend/src/middleware/auth.js).
// The X-Admin-Mfa session token must ride on ALL of them, including
// /api/admin/mfa/status: status reports session_valid from that header,
// so excluding MFA paths made every gate re-check demand a fresh code
// even right after enrolment/verification.
const ADMIN_MFA_PATH = /^\/(api\/admin|api\/disputes|api\/guarantee\/admin|api\/referrals\/admin|api\/payments\/refund|api\/auth\/set-admin-claim)(\/|$|\?)/;

export function shouldAttachAdminMfa(path) {
  return typeof path === 'string' && ADMIN_MFA_PATH.test(path);
}
