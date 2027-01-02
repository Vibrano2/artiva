/**
 * Admin MFA frontend regression checks.
 * Run: npm run test:admin-mfa
 *
 * Guards the 2027-01-01 bug: clicking anything in superadmin landed on
 * the code page. Cause: the gate was keyed by screen (remounted on
 * every navigation) and the status re-check never sent the MFA session
 * token, so session_valid was always false.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shouldAttachAdminMfa } from '../src/services/adminMfaPaths.js';

// Token rides on every MFA-gated path, status included.
for (const path of [
  '/api/admin/mfa/status',
  '/api/admin/mfa/verify',
  '/api/admin/stats',
  '/api/admin/admins',
  '/api/admin/wallet/grant',
  '/api/disputes/admin/queue',
  '/api/disputes/abc/decide',
  '/api/guarantee/admin/dashboard',
  '/api/guarantee/admin/claims/abc/payout',
  '/api/referrals/admin/qualified',
  '/api/payments/refund',
  '/api/auth/set-admin-claim',
]) {
  assert.equal(shouldAttachAdminMfa(path), true, `${path} must carry X-Admin-Mfa`);
}
// And nowhere else.
for (const path of [
  '/api/jobs', '/api/wallet/me', '/api/payments/initialize',
  '/api/auth/me', '/api/catalogue', '/api/administrator', 'api/admin/stats',
]) {
  assert.equal(shouldAttachAdminMfa(path), false, `${path} must not carry X-Admin-Mfa`);
}

const apiConfig = readFileSync('src/services/apiConfig.js', 'utf8');
assert.match(apiConfig, /shouldAttachAdminMfa\(path\)/, 'apiConfig uses the shared path rule');
assert.doesNotMatch(apiConfig, /startsWith\('\/api\/admin\/mfa'\)/,
  'MFA paths must not be excluded from the token header again');

const app = readFileSync('src/App.jsx', 'utf8');
assert.doesNotMatch(app, /key=\{currentScreen\} className="page-enter">\s*<AdminMfaGate/,
  'gate must not remount on navigation');
assert.match(app, /<AdminMfaGate key=\{currentUser\?\.uid/,
  'gate remounts only on account change');
assert.match(app, /<div key=\{currentScreen\} className="page-enter">\s*\{renderScreen\(\)\}/,
  'page content keeps the keyed enter animation');

const dashboard = readFileSync('src/screens/AdminDashboardScreen.jsx', 'utf8');
assert.doesNotMatch(dashboard, /AdminSecurityPanel|AdminMfaManage/,
  'no 2FA panel on the landing dashboard');
assert.match(dashboard, /navigateTo\('admin_security'\)/,
  'dashboard links to Security settings');
const admins = readFileSync('src/screens/AdminAdminsScreen.jsx', 'utf8');
assert.doesNotMatch(admins, /AdminSecurityPanel|AdminMfaManage/,
  'own-account 2FA panel is not trapped on superadmin-only Admins and roles');
assert.match(admins, /resetMfa\(admin\.uid/,
  'super-admin reset of other admins stays on Admins and roles');
const securityScreen = readFileSync('src/screens/AdminSecurityScreen.jsx', 'utf8');
assert.match(securityScreen, /<AdminSecurityPanel /, 'Security settings screen renders the panel');
const securityPanel = readFileSync('src/components/AdminSecurityPanel.jsx', 'utf8');
assert.match(securityPanel, /regenerateRecoveryCodes\(code\)/,
  'scoped admins can regenerate their own recovery codes');
assert.match(securityPanel, /RecoveryCodeSaver/,
  'new recovery codes use copy/download plus saved confirmation');
assert.doesNotMatch(securityPanel, /resetMfa\(/,
  'security panel cannot reset another admin');
const roles = readFileSync('src/utils/adminRoles.js', 'utf8');
assert.match(roles, /admin_security: null/, 'Security settings is open to any admin role');
const routes = readFileSync('src/utils/siteRoutes.js', 'utf8');
assert.match(routes, /admin_security: '\/admin\/security'/,
  'Security settings has a deep link on both admin hosts');

console.log('admin MFA frontend checks passed');
