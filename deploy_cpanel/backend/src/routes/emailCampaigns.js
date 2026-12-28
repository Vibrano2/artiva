const express = require('express');
const router = express.Router();
const { requireRole } = require('../middleware/auth');
const Campaigns = require('../services/emailCampaigns');
const Mailer = require('../services/mailer');
const { auditAdmin } = require('../services/adminAudit');
const { asyncHandler } = require('../utils/errors');

/**
 * Email campaigns (docs/EMAIL_CAMPAIGNS.md). Scoped admins only:
 * finance or support (super_admin passes all). Analytics and other scopes
 * get 403 ADMIN_ROLE_REQUIRED, campaign sending is a write with real
 * deliverability/legal consequences, not a read.
 */
const campaignAdmin = requireRole('finance', 'support');
const campaignSender = requireRole('finance'); // queue/process = actual send: finance/super only, support drafts only

router.get('/', campaignAdmin, asyncHandler(async (req, res) => {
  const campaigns = await Campaigns.listCampaigns();
  return res.json({
    success: true,
    data: { campaigns, smtpConfigured: Mailer.isConfigured(), ratePerMinute: Campaigns.ratePerMinute() },
  });
}));

router.post('/', campaignAdmin, asyncHandler(async (req, res) => {
  const campaign = await Campaigns.createCampaign(req.user, req.body || {});
  return res.status(201).json({ success: true, data: campaign });
}));

router.get('/audience/:segment', campaignAdmin, asyncHandler(async (req, res) => {
  return res.json({ success: true, data: await Campaigns.audiencePreview(req.params.segment) });
}));

router.get('/:id/preview', campaignAdmin, asyncHandler(async (req, res) => {
  return res.json({ success: true, data: await Campaigns.previewCampaign(req.params.id) });
}));

router.patch('/:id', campaignAdmin, asyncHandler(async (req, res) => {
  const campaign = await Campaigns.updateCampaign(req.user, req.params.id, req.body || {});
  return res.json({ success: true, data: campaign });
}));

/** Test-send goes only to the requesting admin's own inbox. */
router.post('/:id/test-send', campaignAdmin, asyncHandler(async (req, res) => {
  return res.json({ success: true, data: await Campaigns.testSend(req.user, req.params.id) });
}));

router.post('/:id/queue', campaignSender, asyncHandler(async (req, res) => {
  return res.json({ success: true, data: await Campaigns.queueCampaign(req.user, req.params.id) });
}));

/** Process one rate-limited batch now (cron also processes every minute). */
router.post('/:id/process', campaignSender, asyncHandler(async (req, res) => {
  const result = await Campaigns.processQueue({ campaignId: req.params.id });
  await auditAdmin(req.user, 'email_campaign_process', { campaignId: req.params.id, ...result });
  return res.json({ success: true, data: result });
}));

module.exports = router;
