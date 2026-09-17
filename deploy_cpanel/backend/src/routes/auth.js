const express = require('express');
const router = express.Router();
const { auth, db, FieldValue } = require('../config/firebase');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { otpLimiter } = require('../middleware/security');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');

/**
 * PRD Section 7.1 & 9.1: Phone OTP Simulation / Verification
 */
router.post('/phone/send-otp', otpLimiter, asyncHandler(async (req, res) => {
  const { phone } = req.body;
  if (!phone) {
    throw new ApiError(400, 'Phone number is required');
  }

  // In production with Firebase Auth, SMS OTP is sent client-side via Firebase SDK
  // This endpoint serves as the backend verification and rate-limit guard
  Logger.info(`OTP requested for phone: ${phone}`);
  return res.json({
    success: true,
    message: 'OTP dispatch initiated'
  });
}));

router.post('/phone/verify-otp', asyncHandler(async (req, res) => {
  const { idToken, role = 'client' } = req.body;
  if (!idToken) {
    throw new ApiError(400, 'Firebase ID token is required');
  }

  const decoded = await auth.verifyIdToken(idToken);
  const userRef = db.collection('users').doc(decoded.uid);
  const userSnap = await userRef.get();

  let user = null;
  if (!userSnap.exists) {
    user = {
      uid: decoded.uid,
      phone: decoded.phone_number || null,
      email: decoded.email || null,
      role,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    };
    await userRef.set(user);
  } else {
    user = userSnap.data();
  }

  return res.json({
    token: idToken,
    user: {
      uid: decoded.uid,
      phone: decoded.phone_number,
      role: user.role
    }
  });
}));

/**
 * PRD Section 6.3 & 7.1: Bootstrap Admin
 */
router.post('/bootstrap-admin', requireAuth, asyncHandler(async (req, res) => {
  const adminUid = process.env.ADMIN_UID || '';
  if (!adminUid) {
    throw new ApiError(500, 'ADMIN_UID environment variable is not configured');
  }

  if (req.user.uid !== adminUid) {
    throw new ApiError(403, 'Your UID does not match the configured ADMIN_UID');
  }

  await auth.setCustomUserClaims(req.user.uid, { admin: true });
  await db.collection('users').doc(req.user.uid).set({
    role: 'admin',
    isAdmin: true,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  Logger.info(`Admin custom claim granted to UID: ${req.user.uid}`);
  return res.json({
    success: true,
    message: 'Admin claim set. Please refresh token or re-login.'
  });
}));

/**
 * Grant admin claim to another user
 */
router.post('/set-admin-claim', requireAdmin, asyncHandler(async (req, res) => {
  const { targetUid, isAdmin } = req.body;
  if (!targetUid) throw new ApiError(400, 'targetUid is required');

  await auth.setCustomUserClaims(targetUid, { admin: Boolean(isAdmin) });
  await db.collection('users').doc(targetUid).set({
    role: isAdmin ? 'admin' : 'client',
    isAdmin: Boolean(isAdmin),
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  return res.json({
    success: true,
    message: `Admin claim updated for ${targetUid}`
  });
}));

module.exports = router;
