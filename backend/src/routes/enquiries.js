const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const Batch11 = require('../services/batch11');
const { asyncHandler } = require('../utils/errors');

/** Free pre-acceptance enquiry chat. Contact details are blocked and
 * sending is rate limited in services/batch11.js. No booking or money. */
router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const enquiries = await Batch11.listEnquiries(req.user.uid);
  return res.json({ success: true, count: enquiries.length, data: { enquiries } });
}));

router.post('/:artisanId/messages', requireAuth, asyncHandler(async (req, res) => {
  const data = await Batch11.sendEnquiryMessage(req.user.uid, req.params.artisanId, req.body || {});
  return res.status(201).json({
    success: true,
    message: 'Enquiry sent. The artisan can reply here before you book. Keep contact details inside Artiva.',
    data,
  });
}));

router.get('/thread/:id', requireAuth, asyncHandler(async (req, res) => {
  const enquiry = await Batch11.getEnquiry(req.user.uid, req.params.id);
  return res.json({ success: true, data: { enquiry } });
}));

router.post('/thread/:id/messages', requireAuth, asyncHandler(async (req, res) => {
  const data = await Batch11.replyEnquiry(req.user.uid, req.params.id, req.body || {});
  return res.status(201).json({ success: true, message: 'Message sent.', data });
}));

router.post('/thread/:id/close', requireAuth, asyncHandler(async (req, res) => {
  const enquiry = await Batch11.closeEnquiry(req.user.uid, req.params.id);
  return res.json({ success: true, message: 'Enquiry closed.', data: { enquiry } });
}));

module.exports = router;
