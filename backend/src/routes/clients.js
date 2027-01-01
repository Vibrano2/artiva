const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { EarningsService } = require('../services/earnings');
const { asyncHandler } = require('../utils/errors');
const CustomerCore = require('../services/customerCore');
const Batch8 = require('../services/batch8');

/** Client's own payment history (newest first, paginated). */
router.get('/me/payments', requireAuth, asyncHandler(async (req, res) => {
  const data = await EarningsService.clientPayments(req.user.uid, req.query);
  return res.json({ success: true, data });
}));

/** Printable receipt payload for one of the client's own jobs. */
router.get('/me/payments/:jobId/receipt', requireAuth, asyncHandler(async (req, res) => {
  const receipt = await EarningsService.clientReceipt(req.user.uid, req.params.jobId);
  return res.json({ success: true, data: { receipt } });
}));

/** Refund request: records the request for admin finance review.
 * No money moves here; approval executes the escrow refund. */
router.post('/me/payments/:jobId/refund-request', requireAuth, asyncHandler(async (req, res) => {
  const request = await Batch8.createRefundRequest(req.user.uid, req.params.jobId, req.body || {});
  return res.status(201).json({
    success: true,
    message: 'Refund request sent for Artiva review. No money has moved yet; the held payment stays held until a decision.',
    data: { request },
  });
}));

router.get('/me/payments/:jobId/refund-requests', requireAuth, asyncHandler(async (req, res) => {
  const requests = await Batch8.myRefundRequests(req.user.uid, req.params.jobId);
  return res.json({ success: true, count: requests.length, data: { requests } });
}));

/* Customer core: saved addresses, preferences, recently viewed.
 * Every route is scoped to req.user.uid from the token; an address id
 * belonging to someone else reads as not found. */
router.get('/me/addresses', requireAuth, asyncHandler(async (req, res) => {
  const addresses = await CustomerCore.listAddresses(req.user.uid);
  return res.json({ success: true, count: addresses.length, data: { addresses } });
}));

router.post('/me/addresses', requireAuth, asyncHandler(async (req, res) => {
  const address = await CustomerCore.createAddress(req.user.uid, req.body || {});
  return res.status(201).json({ success: true, data: { address } });
}));

router.patch('/me/addresses/:id', requireAuth, asyncHandler(async (req, res) => {
  const address = await CustomerCore.updateAddress(req.user.uid, req.params.id, req.body || {});
  return res.json({ success: true, data: { address } });
}));

router.delete('/me/addresses/:id', requireAuth, asyncHandler(async (req, res) => {
  const data = await CustomerCore.deleteAddress(req.user.uid, req.params.id);
  return res.json({ success: true, data });
}));

router.get('/me/preferences', requireAuth, asyncHandler(async (req, res) => {
  const preferences = await CustomerCore.getPreferences(req.user.uid);
  return res.json({ success: true, data: { preferences } });
}));

router.patch('/me/preferences', requireAuth, asyncHandler(async (req, res) => {
  const preferences = await CustomerCore.setPreferences(req.user.uid, req.body || {});
  return res.json({ success: true, data: { preferences } });
}));

router.get('/me/recently-viewed', requireAuth, asyncHandler(async (req, res) => {
  const artisans = await CustomerCore.listRecentlyViewed(req.user.uid);
  return res.json({ success: true, count: artisans.length, data: { artisans } });
}));

router.post('/me/recently-viewed', requireAuth, asyncHandler(async (req, res) => {
  const data = await CustomerCore.recordRecentlyViewed(
    req.user.uid, req.body?.artisan_id ?? req.body?.artisanId,
  );
  return res.status(201).json({ success: true, data });
}));

router.delete('/me/recently-viewed', requireAuth, asyncHandler(async (req, res) => {
  const data = await CustomerCore.clearRecentlyViewed(req.user.uid);
  return res.json({ success: true, data });
}));

module.exports = router;
