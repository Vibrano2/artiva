const express = require('express');
const router = express.Router();
const fb = require('../config/firebase');
const { requireAuth, requireRole } = require('../middleware/auth');
const { otpLimiter, authLimiter } = require('../middleware/security');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { isAnyAdmin, adminRoles } = require('../utils/helpers');
const AdminUsers = require('../services/adminUsers');
const ReferralsService = require('../services/referrals');
const LanguageService = require('../services/language');
const { verifyTurnstile } = require('../middleware/turnstile');
const { firstTouchAttribution } = require('../utils/attribution');
const Consent = require('../services/consent');

const referralCodeFrom = (req) => req.body?.referral_code || req.body?.referralCode || null;

const now = () => fb.FieldValue.serverTimestamp();
const VALID_ROLES = ['client', 'artisan', 'admin'];

/** Role is derived server-side only — never from the request body. */
async function deriveRole(decoded) {
  if (isAnyAdmin(decoded)) return 'admin';
  if (['client', 'artisan'].includes(decoded.role)) return decoded.role; // 'admin' claim alone never suffices
  const [userSnap, profileSnap] = await Promise.all([
    fb.db.collection('users').doc(decoded.uid).get(),
    fb.db.collection('artisanProfiles').doc(decoded.uid).get(),
  ]);
  const stored = userSnap.exists ? userSnap.data().role : null;
  if (VALID_ROLES.includes(stored)) return stored;
  if (profileSnap.exists) return 'artisan';
  return null;
}

async function userView(decoded, role) {
  const snap = await fb.db.collection('users').doc(decoded.uid).get();
  const u = snap.exists ? snap.data() : {};
  const phone = u.phone || decoded.phone_number || '';
  return {
    uid: decoded.uid,
    first_name: u.first_name || u.firstName || '',
    last_name: u.last_name || u.lastName || '',
    email: u.email || decoded.email || '',
    phone, phone_number: phone,
    role,
    admin_roles: adminRoles(decoded),
    referral_code: u.referralCode || null,
    language: LanguageService.normalizeLanguage(u.language) || 'en',
  };
}

async function verifyBodyOrHeaderToken(req) {
  const idToken = req.body?.idToken || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!idToken) throw new ApiError(400, 'Firebase ID token is required', 'TOKEN_REQUIRED');
  try {
    return await fb.auth.verifyIdToken(idToken);
  } catch (err) {
    if (err.status === 503) throw err;
    throw new ApiError(401, 'Invalid or expired authentication token.', 'UNAUTHENTICATED');
  }
}

/** Login / token exchange. Requested role is ignored for privilege purposes. */
async function loginHandler(req, res) {
  const decoded = await verifyBodyOrHeaderToken(req);
  const invitedRoles = await AdminUsers.applyInviteOnLogin(decoded).catch(() => null);
  if (invitedRoles) { decoded.admin = true; decoded.adminRoles = invitedRoles; }
  let role = await deriveRole(decoded);
  let referral = null;
  if (!role) {
    role = 'client'; // brand-new account defaults to client; artisan only via artisan registration
    // First-touch UTM attribution, captured only at account creation.
    const attribution = firstTouchAttribution(null, req.body);
    await fb.db.collection('users').doc(decoded.uid).set({
      uid: decoded.uid, role, phone: decoded.phone_number || null, email: decoded.email || null,
      ...(attribution ? { attribution } : {}),
      createdAt: now(), updatedAt: now(),
    }, { merge: true });
    // Referral attribution only at account creation, stored once.
    referral = await ReferralsService.attributeReferral(decoded.uid, referralCodeFrom(req));
  }
  const user = await userView(decoded, role);
  return res.json({ success: true, user, data: user, ...(referral ? { referral } : {}) });
}

router.post('/login', authLimiter, asyncHandler(loginHandler));
router.post('/phone/verify-otp', otpLimiter, asyncHandler(loginHandler));

/** Phone OTP is sent by the Firebase client SDK; there is no server SMS sender. */
router.post('/phone/send-otp', otpLimiter, asyncHandler(async () => {
  throw new ApiError(501, 'OTP is sent by Firebase phone sign-in in the app; this endpoint does not send SMS.', 'NOT_IMPLEMENTED');
}));

// Signup-adjacent public POST: Turnstile-checked when configured
// (env-gated; no-op until TURNSTILE_SECRET_KEY is set, see item 5).
router.post('/register/client', authLimiter, verifyTurnstile(), asyncHandler(async (req, res) => {
  const decoded = await verifyBodyOrHeaderToken(req);
  const firstName = String(req.body.first_name || req.body.firstName || '').trim();
  const lastName = String(req.body.last_name || req.body.lastName || '').trim();
  if (!firstName) throw new ApiError(400, 'first_name is required');
  const existingRole = await deriveRole(decoded);
  const role = existingRole && existingRole !== 'client' ? existingRole : 'client'; // never downgrade artisan/admin
  // First-touch UTM: stored once, never overwritten by a later signup call.
  const existingSnap = await fb.db.collection('users').doc(decoded.uid).get();
  const attribution = firstTouchAttribution(
    existingSnap.exists ? existingSnap.data().attribution : null, req.body,
  );
  await fb.db.collection('users').doc(decoded.uid).set({
    uid: decoded.uid, first_name: firstName, last_name: lastName, role,
    phone: decoded.phone_number || null, email: decoded.email || null, updatedAt: now(),
    ...(attribution ? { attribution } : {}),
  }, { merge: true });
  // Optional explicit marketing consent captured at signup (default off;
  // only recorded when the client actually sends booleans).
  const consentInput = req.body.marketing_consent || req.body.marketingConsent;
  if (consentInput && typeof consentInput === 'object') {
    await Consent.setMarketingConsent(decoded.uid, consentInput, {
      source: 'signup', email: decoded.email || null, phone: decoded.phone_number || null,
    }).catch(() => {}); // consent capture must never break signup
  }
  // Stored once; a second code (or self-referral) never overwrites it.
  const referral = await ReferralsService.attributeReferral(decoded.uid, referralCodeFrom(req));
  const user = await userView(decoded, role);
  return res.status(existingRole ? 200 : 201).json({ success: true, user, data: user, referral });
}));

/** Own language preference (en/ha/yo/ig/pcm); drives UI + notifications. */
router.patch('/me/language', requireAuth, asyncHandler(async (req, res) => {
  const language = LanguageService.normalizeLanguage(req.body?.language);
  if (!language) {
    throw new ApiError(400, `language must be one of: ${LanguageService.SUPPORTED_LANGUAGES.join(', ')}`, 'INVALID_LANGUAGE');
  }
  await LanguageService.setLanguage(req.user.uid, language);
  return res.json({ success: true, data: { language } });
}));

router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const role = await deriveRole(req.user);
  if (!role) throw new ApiError(403, 'Account setup is incomplete.', 'ACCOUNT_SETUP_INCOMPLETE');
  const user = await userView(req.user, role);
  return res.json({ success: true, user, data: user });
}));

/**
 * Password reset email must be sent by Firebase client SDK
 * (sendPasswordResetEmail). Generating a link server-side and returning it
 * would hand account takeover to anyone who knows an email; we have no mailer
 * configured to deliver it privately, so this is honestly not implemented.
 */
router.post('/reset-password', authLimiter, asyncHandler(async () => {
  throw new ApiError(501, 'Password reset is handled by Firebase in the app (sendPasswordResetEmail).', 'NOT_IMPLEMENTED');
}));

router.post('/bootstrap-admin', authLimiter, requireAuth, asyncHandler(async (req, res) => {
  if (!process.env.ADMIN_UID) throw new ApiError(500, 'ADMIN_UID environment variable is not configured');
  if (req.user.uid !== process.env.ADMIN_UID) throw new ApiError(403, 'Your UID does not match the configured ADMIN_UID');
  const existing = await fb.auth.getUser(req.user.uid);
  await fb.auth.setCustomUserClaims(req.user.uid, { ...(existing.customClaims || {}), admin: true, adminRoles: ['super_admin'] });
  await fb.db.collection('users').doc(req.user.uid).set({ role: 'admin', isAdmin: true, updatedAt: now() }, { merge: true });
  Logger.info(`Admin custom claim granted to UID: ${req.user.uid}`);
  return res.json({ success: true, message: 'Admin claim set. Please refresh token or re-login.' });
}));

router.post('/set-admin-claim', authLimiter, requireRole('super_admin'), asyncHandler(async (req, res) => {
  // Legacy endpoint: isAdmin=true grants super_admin, false revokes all.
  // Prefer POST /api/admin/admins with scoped roles.
  const { targetUid, isAdmin } = req.body;
  if (!targetUid) throw new ApiError(400, 'targetUid is required');
  const result = isAdmin
    ? await AdminUsers.assignRoles(req.user, { uid: targetUid, roles: ['super_admin'] })
    : await AdminUsers.revokeAdmin(req.user, targetUid);
  return res.json({ success: true, message: `Admin claim updated for ${targetUid}`, data: result });
}));

module.exports = router;
module.exports.deriveRole = deriveRole;
