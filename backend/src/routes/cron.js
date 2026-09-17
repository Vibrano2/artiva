const express = require('express');
const router = express.Router();
const { CronService } = require('../services/cron');
const { asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');

/**
 * Triggered by cPanel Scheduled Tasks (Cron Jobs) or internal ping
 */
router.get('/check-no-response', asyncHandler(async (req, res) => {
  Logger.info('Manual/cPanel trigger: checkNoResponseTimers');
  const result = await CronService.checkNoResponseTimers();
  return res.json({ success: true, ...result });
}));

router.get('/daily-maintenance', asyncHandler(async (req, res) => {
  Logger.info('Manual/cPanel trigger: dailyMaintenance');
  await CronService.runDailyMaintenance();
  return res.json({ success: true, message: 'Maintenance executed' });
}));

module.exports = router;
