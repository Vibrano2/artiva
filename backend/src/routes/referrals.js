const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const ReferralsService = require('../services/referrals');
const { asyncHandler } = require('../utils/errors');

/** Own referral code, share link and tracking counts. */
router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const referral = await ReferralsService.referralSummary(req.user.uid);
  return res.json({ success: true, data: { referral } });
}));

/** Own referral detail: invite statuses and credited total, no PII. */
router.get('/me/detail', requireAuth, asyncHandler(async (req, res) => {
  const Batch11 = require('../services/batch11');
  const referral = await Batch11.referralDetail(req.user.uid);
  return res.json({ success: true, data: { referral } });
}));

/** Admin: qualified referrals awaiting manual payout decisions. */
router.get('/admin/qualified', requireRole('finance', 'analytics'), asyncHandler(async (req, res) => {
  const referrals = await ReferralsService.adminQualifiedReferrals();
  return res.json({ success: true, count: referrals.length, data: { referrals } });
}));

module.exports = router;
