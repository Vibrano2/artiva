const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/errors');
const Academy = require('../services/academy');

/**
 * Artisan Academy (mounted at /api/academy). Every endpoint is own-only:
 * the artisan is always req.user.uid, never a path/body parameter, so one
 * artisan cannot read or write another's progress, attempts or certificate.
 * Admin module/lesson/question CRUD + stats live under /api/admin/academy.
 * Quiz questions in these responses never include correct answers.
 */
const router = express.Router();

router.use(requireAuth);

router.get('/checklist', asyncHandler(async (req, res) => {
  const checklist = await Academy.getChecklist(req.user.uid);
  return res.json({ success: true, data: { checklist } });
}));

router.get('/', asyncHandler(async (req, res) => {
  const data = await Academy.getAcademy(req.user.uid);
  return res.json({ success: true, data });
}));

router.post('/modules/:moduleId/lessons/:lessonId/complete', asyncHandler(async (req, res) => {
  const data = await Academy.completeLesson(
    req.user.uid, req.params.moduleId, req.params.lessonId,
  );
  return res.json({ success: true, message: 'Lesson marked complete.', data });
}));

router.post('/modules/:moduleId/quiz', asyncHandler(async (req, res) => {
  const data = await Academy.submitQuiz(req.user.uid, req.params.moduleId, req.body || {});
  return res.json({
    success: true,
    message: data.passed
      ? `Passed with ${data.score_percent}%.`
      : `Scored ${data.score_percent}% — pass mark is ${data.pass_mark}%. Review the lessons and retake after the cooldown.`,
    data,
  });
}));

router.get('/certificate', asyncHandler(async (req, res) => {
  const certificate = await Academy.getCertificate(req.user.uid);
  return res.json({ success: true, data: { certificate } });
}));

module.exports = router;
