const express = require('express');
const router = express.Router();
const fb = require('../config/firebase');
const { requireAuth, requireRole } = require('../middleware/auth');
const { otpLimiter, authLimiter, profileLimiter } = require('../middleware/security');
const AccountExtras = require('../services/accountExtras');
const { uploadImage, removeUpload } = require('../middleware/upload');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const AdminUsers = require('../services/adminUsers');
const ReferralsService = require('../services/referrals');
const LanguageService = require('../services/language');
const { verifyTurnstile } = require('../middleware/turnstile');
const { firstTouchAttribution } = require('../utils/attribution');
const Consent = require('../services/consent');
const PhoneOtp = require('../services/phoneOtp');
const CustomerCore = require('../services/customerCore');
const Lockout = require('../services/accountLockout');
const EmailLogin = require('../services/emailLogin');

const referralCodeFrom = (req) => req.body?.referral_code || req.body?.referralCode || null;

/** User-selected location only. No city/area is ever defaulted at signup:
 * absent or blank input means no location on the profile (null), and the
 * client prompts the user to add one. Returns {city, area, source} or null. */
function normalizeUserLocation(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const city = String(input.city || '').trim().slice(0, 80);
  const area = String(input.area || '').trim().slice(0, 80);
  if (!city && !area) return null;
  if (!city) throw new ApiError(400, 'location.city is required when an area is given', 'LOCATION_CITY_REQUIRED');
  return { city, area: area || null, source: 'user_selected' };
}

const now = () => fb.FieldValue.serverTimestamp();
const VALID_ROLES = ['client', 'artisan', 'admin'];

/** Role is derived server-side only, never from the request body.
 * The adminUsers record is authoritative: token claims can be stale
 * after a revoke/demotion (and legacy admin:true grants nothing), while
 * a claim-less token minted before an invite grant still resolves from
 * the record. Env ADMIN_UID remains break-glass super admin. */
async function resolveAdminRoles(decoded) {
  return AdminUsers.storedRoles(decoded.uid).catch(() => []);
}

async function deriveRole(decoded) {
  if ((await resolveAdminRoles(decoded)).length) return 'admin';
  if (['client', 'artisan'].includes(decoded.role)) return decoded.role; // 'admin' claim alone never suffices
  const [userSnap, profileSnap] = await Promise.all([
    fb.db.collection('users').doc(decoded.uid).get(),
    fb.db.collection('artisanProfiles').doc(decoded.uid).get(),
  ]);
  const stored = userSnap.exists ? userSnap.data().role : null;
  if (['client', 'artisan'].includes(stored)) return stored; // stored 'admin' without roles grants nothing
  if (profileSnap.exists) return 'artisan';
  return null;
}

async function userView(decoded, role) {
  const snap = await fb.db.collection('users').doc(decoded.uid).get();
  const u = snap.exists ? snap.data() : {};
  // Artisan verification flags + pause/avatar for every role. The ID
  // document path is never included, only id_uploaded + uploaded_at.
  let artisanFields = {};
  if (role === 'artisan') {
    const profileSnap = await fb.db.collection('artisanProfiles').doc(decoded.uid).get();
    const profile = profileSnap.exists ? profileSnap.data() : {};
    artisanFields = {
      ...(await AccountExtras.verificationFields(decoded.uid, profile)),
      trade: profile.trade || '',
      trade_change_request: (await AccountExtras.myTradeRequests(decoded.uid)).pending,
    };
  }
  const phone = u.phone || decoded.phone_number || '';
  return {
    uid: decoded.uid,
    first_name: u.first_name || u.firstName || '',
    last_name: u.last_name || u.lastName || '',
    email: u.email || decoded.email || '',
    phone, phone_number: phone,
    role,
    admin_roles: role === 'admin' ? await resolveAdminRoles(decoded) : [],
    referral_code: u.referralCode || null,
    location: normalizeUserLocation(u.location),
    language: LanguageService.normalizeLanguage(u.language) || 'en',
    avatar_url: u.avatarPath ? `/api/artisans/${decoded.uid}/avatar` : null,
    account_paused: u.accountPaused === true || u.account_paused === true,
    paused: u.accountPaused === true || u.account_paused === true,
    customer_preferences: CustomerCore.preferencesView(u.customerPreferences || {}),
    profile_complete: Boolean(u.first_name || u.firstName),
    ...artisanFields,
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
  // Account-lockout gate on token exchange: even a valid Firebase
  // token (e.g. minted by direct client sign-in) cannot open an
  // Artiva session while the account is locked for repeated failed
  // attempts. Session restore uses /me and is never gated here.
  await Lockout.assertNotLocked('email', decoded.email);
  await Lockout.assertNotLocked('phone', decoded.phone_number);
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

/**
 * Backend-mediated email/password sign-in (admin hosts). Lockout is
 * claimed before Firebase checks the password, so failed attempts
 * are counted server-side and a locked account never reaches the
 * provider. Returns a custom token for signInWithCustomToken.
 * 503 EMAIL_LOGIN_NOT_CONFIGURED until FIREBASE_WEB_API_KEY is set;
 * the web client then falls back to legacy direct sign-in.
 */
router.post('/email-login', authLimiter, verifyTurnstile(), asyncHandler(async (req, res) => {
  const { customToken } = await EmailLogin.emailLogin(req.body?.email, req.body?.password);
  return res.json({ success: true, data: { customToken } });
}));

/**
 * Custom phone-OTP sign-in (docs/OTP_SMS.md): Robase generates, texts
 * and verifies the code (services/phoneOtp.js + services/robase.js)
 * instead of Firebase phone sign-in. Disabled until ROBASE_API_KEY
 * and an OTP pepper are configured; the frontend checks /phone/status and keeps the phone
 * option "coming soon" while enabled is false.
 */
router.get('/phone/status', asyncHandler(async (req, res) => {
  return res.json({ success: true, data: { enabled: PhoneOtp.isEnabled() } });
}));

// Enumeration-safe: the same response whether or not the number has an
// account. Turnstile-checked like registration (env-gated, fail-closed
// once configured) so the endpoint cannot be used as an SMS cannon.
router.post('/phone/send-otp', otpLimiter, verifyTurnstile(), asyncHandler(async (req, res) => {
  await PhoneOtp.requestOtp(req.body?.phone);
  return res.json({
    success: true,
    message: 'If this number can receive SMS, a code has been sent.',
  });
}));

/**
 * Verify an OTP code. Without an Authorization header this is sign-in:
 * the Firebase account owning the phone is found or created and a
 * custom token is returned for signInWithCustomToken. With a valid
 * Bearer token the phone is linked to that account instead (409
 * PHONE_IN_USE if another account owns it). An invalid Bearer token is
 * a 401, never a silent downgrade to sign-in.
 */
router.post('/phone/verify-otp', otpLimiter, asyncHandler(async (req, res) => {
  let linkUid = null;
  if ((req.headers.authorization || '').startsWith('Bearer ')) {
    const { verifyBearer } = require('../middleware/auth');
    try {
      linkUid = (await verifyBearer(req)).uid;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (err.status === 503) throw err;
      throw new ApiError(401, 'Invalid or expired authentication token.', 'UNAUTHENTICATED');
    }
  }

  // For linking, reject a phone owned by someone else BEFORE consuming
  // the code, so the user can resolve it and reuse the same code.
  if (linkUid) {
    const phone = PhoneOtp.normalizePhoneNG(req.body?.phone);
    if (phone) {
      const owner = await fb.auth.getUserByPhoneNumber(phone).catch((err) => {
        if (err.code === 'auth/user-not-found') return null;
        throw err;
      });
      if (owner && owner.uid !== linkUid) {
        throw new ApiError(409, 'This phone number is already linked to another account.', 'PHONE_IN_USE');
      }
    }
  }

  const { phone } = await PhoneOtp.verifyOtp(req.body?.phone, req.body?.code);
  const phoneLast4 = phone.slice(-4);

  if (linkUid) {
    try {
      await fb.auth.updateUser(linkUid, { phoneNumber: phone });
    } catch (err) {
      if (err.code === 'auth/phone-number-already-exists') {
        throw new ApiError(409, 'This phone number is already linked to another account.', 'PHONE_IN_USE');
      }
      throw err;
    }
    await fb.db.collection('users').doc(linkUid)
      .set({ phone, phoneVerifiedAt: now(), updatedAt: now() }, { merge: true });
    Logger.info('Phone linked to account via OTP', { uid: linkUid, phoneLast4 });
    return res.json({ success: true, data: { linked: true, phone } });
  }

  let user = await fb.auth.getUserByPhoneNumber(phone).catch((err) => {
    if (err.code === 'auth/user-not-found') return null;
    throw err;
  });
  let created = false;
  if (!user) {
    try {
      user = await fb.auth.createUser({ phoneNumber: phone });
      created = true;
    } catch (err) {
      // Lost a race with a concurrent first sign-in for this number.
      if (err.code !== 'auth/phone-number-already-exists') throw err;
      user = await fb.auth.getUserByPhoneNumber(phone);
    }
  }
  const customToken = await fb.auth.createCustomToken(user.uid);
  Logger.info('Phone OTP sign-in', { uid: user.uid, phoneLast4, created });
  return res.json({ success: true, data: { customToken } });
}));

// Signup-adjacent public POST: Turnstile-checked when configured
// (env-gated; no-op until TURNSTILE_SECRET_KEY is set, see item 5).
router.post('/register/client', authLimiter, verifyTurnstile(), asyncHandler(async (req, res) => {
  const decoded = await verifyBodyOrHeaderToken(req);
  await Lockout.assertNotLocked('email', decoded.email);
  await Lockout.assertNotLocked('phone', decoded.phone_number);
  // Sign-up name is compulsory (owner rule). Accept first/last or a
  // single full-name field; combined name must be at least 3 characters.
  const fullName = String(req.body.full_name || req.body.fullName || req.body.name || '').trim().replace(/\s+/g, ' ');
  const [fullFirst, ...fullRest] = fullName.split(' ');
  const firstName = String(req.body.first_name || req.body.firstName || fullFirst || '').trim();
  const lastName = String(req.body.last_name || req.body.lastName || fullRest.join(' ') || '').trim();
  if (!firstName || `${firstName} ${lastName}`.trim().length < 3) {
    throw new ApiError(400, 'Full name is required', 'NAME_REQUIRED');
  }
  const existingRole = await deriveRole(decoded);
  const role = existingRole && existingRole !== 'client' ? existingRole : 'client'; // never downgrade artisan/admin
  // First-touch UTM: stored once, never overwritten by a later signup call.
  const existingSnap = await fb.db.collection('users').doc(decoded.uid).get();
  const attribution = firstTouchAttribution(
    existingSnap.exists ? existingSnap.data().attribution : null, req.body,
  );
  // Optional user-selected location; omitted means none is stamped, and a
  // repeat signup call without one never erases a saved location.
  const location = normalizeUserLocation(req.body.location);
  // A returning user's saved name is never overwritten by the sign-in
  // form; the entered name only fills an empty name.
  const existingUser = existingSnap.exists ? existingSnap.data() : {};
  const savedFirst = String(existingUser.first_name || existingUser.firstName || '').trim();
  const savedLast = String(existingUser.last_name || existingUser.lastName || '').trim();
  await fb.db.collection('users').doc(decoded.uid).set({
    uid: decoded.uid,
    first_name: savedFirst || firstName,
    last_name: savedFirst ? savedLast : lastName,
    role,
    phone: decoded.phone_number || null, email: decoded.email || null, updatedAt: now(),
    ...(location ? { location } : {}),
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

/** Own location (user-selected city + area); null clears it. Never defaulted. */
router.patch('/me/location', requireAuth, asyncHandler(async (req, res) => {
  const location = normalizeUserLocation(req.body?.location ?? req.body);
  await fb.db.collection('users').doc(req.user.uid)
    .set({ location, updatedAt: now() }, { merge: true });
  const role = await deriveRole(req.user);
  const user = await userView(req.user, role || 'client');
  return res.json({ success: true, user, data: user });
}));

/** Own profile setup: names only. Phone sign-in identity and role are
 * server-derived and cannot be changed here. */
router.patch('/me/profile', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  await CustomerCore.updateProfile(req.user.uid, req.body || {});
  const role = await deriveRole(req.user);
  const user = await userView(req.user, role || 'client');
  return res.json({ success: true, user, data: user });
}));

router.post('/logout-all', requireAuth, authLimiter, asyncHandler(async (req, res) => {
  await fb.auth.revokeRefreshTokens(req.user.uid);
  Logger.info('User revoked all sessions', { uid: req.user.uid });
  return res.json({ success: true, message: 'All sessions signed out. Sign in again to continue.' });
}));

router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const invitedRoles = await AdminUsers.applyInviteOnLogin(req.user).catch(() => null);
  if (invitedRoles) { req.user.admin = true; req.user.adminRoles = invitedRoles; }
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
/** Pause/resume own account (client or artisan). Existing jobs continue. */
router.post('/me/pause', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const data = await AccountExtras.setPaused(req.user.uid, { paused: true, reason: req.body?.reason });
  return res.json({ success: true, message: data.note, data });
}));

router.post('/me/resume', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const data = await AccountExtras.setPaused(req.user.uid, { paused: false });
  return res.json({ success: true, message: data.note, data });
}));

router.post('/me/avatar', requireAuth, uploadImage('avatars'), asyncHandler(async (req, res) => {
  try {
    const data = await AccountExtras.storeAvatar(req.user.uid, req.uploadPath);
    return res.status(201).json({ success: true, message: 'Profile photo updated.', data });
  } catch (err) {
    removeUpload(req.uploadPath);
    throw err;
  }
}));

router.delete('/me/avatar', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const data = await AccountExtras.deleteAvatar(req.user.uid);
  return res.json({ success: true, message: 'Profile photo removed.', data });
}));

/* Batch 9: privacy, security summary, delete-account request.
 * Deletion is fail-closed with active jobs/held funds/open dispute/
 * wallet balance, then a 30-day grace period with cancel. */
router.get('/me/privacy', requireAuth, asyncHandler(async (req, res) => {
  const Batch9 = require('../services/batch9');
  return res.json({ success: true, data: { privacy: await Batch9.getPrivacy(req.user.uid) } });
}));
router.patch('/me/privacy', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const Batch9 = require('../services/batch9');
  return res.json({ success: true, data: { privacy: await Batch9.setPrivacy(req.user.uid, req.body || {}) } });
}));
router.get('/me/security', requireAuth, asyncHandler(async (req, res) => {
  const Batch9 = require('../services/batch9');
  return res.json({ success: true, data: { security: await Batch9.securityView(req.user.uid, req.user) } });
}));
router.get('/me/delete-request', requireAuth, asyncHandler(async (req, res) => {
  const Batch9 = require('../services/batch9');
  return res.json({ success: true, data: { deletion: await Batch9.getDeletion(req.user.uid) } });
}));
router.post('/me/delete-request', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const Batch9 = require('../services/batch9');
  const data = await Batch9.requestDeletion(req.user.uid, req.body || {});
  return res.status(201).json({ success: true, message: 'Account deletion scheduled after the grace period. You can cancel before then.', data: { deletion: data } });
}));
router.post('/me/delete-request/cancel', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const Batch9 = require('../services/batch9');
  return res.json({ success: true, message: 'Account deletion cancelled.', data: { deletion: await Batch9.cancelDeletion(req.user.uid) } });
}));

router.post('/reset-password', authLimiter, asyncHandler(async () => {
  throw new ApiError(501, 'Password reset is handled by Firebase in the app (sendPasswordResetEmail).', 'NOT_IMPLEMENTED');
}));

router.post('/bootstrap-admin', authLimiter, requireAuth, asyncHandler(async (req, res) => {
  if (!process.env.ADMIN_UID) throw new ApiError(500, 'ADMIN_UID environment variable is not configured');
  if (req.user.uid !== process.env.ADMIN_UID) throw new ApiError(403, 'Your UID does not match the configured ADMIN_UID');
  const existing = await fb.auth.getUser(req.user.uid);
  await fb.auth.setCustomUserClaims(req.user.uid, { ...(existing.customClaims || {}), admin: true, adminRoles: ['super_admin'] });
  // adminUsers is the authority record every route checks; keep it in sync.
  await fb.db.collection('adminUsers').doc(req.user.uid).set({
    uid: req.user.uid, email: existing.email || req.user.email || null,
    roles: ['super_admin'], status: 'active', updatedAt: now(),
  }, { merge: true });
  await fb.db.collection('users').doc(req.user.uid).set({ role: 'admin', isAdmin: true, adminRoles: ['super_admin'], updatedAt: now() }, { merge: true });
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
module.exports.normalizeUserLocation = normalizeUserLocation;
