const express = require('express');
const router = express.Router();
const { CronService } = require('../services/cron');
const { requireCronOrAdmin } = require('../middleware/security');
const { asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');

/** cPanel cron / scheduler triggers. Admin token or x-cron-secret required. */
const checkNoResponse = asyncHandler(async (req, res) => {
  Logger.info('Cron trigger: checkNoResponseTimers');
  const result = await CronService.checkNoResponseTimers();
  return res.json({ success: true, data: result, ...result });
});
const dailyMaintenance = asyncHandler(async (req, res) => {
  Logger.info('Cron trigger: dailyMaintenance');
  const result = await CronService.runDailyMaintenance();
  return res.json({ success: true, message: 'Maintenance executed', data: result });
});

router.get('/check-no-response', requireCronOrAdmin, checkNoResponse);
router.post('/check-no-response', requireCronOrAdmin, checkNoResponse);
const scheduling = asyncHandler(async (req, res) => {
  Logger.info('Cron trigger: runSchedulingTasks');
  const result = await CronService.runSchedulingTasks();
  return res.json({ success: true, data: result, ...result });
});
router.get('/scheduling', requireCronOrAdmin, scheduling);
router.post('/scheduling', requireCronOrAdmin, scheduling);
const quotes = asyncHandler(async (req, res) => {
  Logger.info('Cron trigger: runQuoteTasks');
  const result = await CronService.runQuoteTasks();
  return res.json({ success: true, data: result, ...result });
});
router.get('/quotes', requireCronOrAdmin, quotes);
router.post('/quotes', requireCronOrAdmin, quotes);
router.get('/daily-maintenance', requireCronOrAdmin, dailyMaintenance);
router.post('/daily-maintenance', requireCronOrAdmin, dailyMaintenance);

module.exports = router;
