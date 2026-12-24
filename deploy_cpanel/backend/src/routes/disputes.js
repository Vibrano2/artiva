const express = require('express');
const router = express.Router();
const fb = require('../config/firebase');
const { requireAuth, requireRole } = require('../middleware/auth');
const { uploadImage, removeUpload, serveUpload } = require('../middleware/upload');
const { DisputeService } = require('../services/disputes');
const { ApiError, asyncHandler } = require('../utils/errors');
const { hasAdminRole } = require('../utils/helpers');
const isAdminUser = (u) => hasAdminRole(u, 'disputes');
const { verifyFileLink } = require('../utils/fileLinks');

const now = () => fb.FieldValue.serverTimestamp();

/** Evidence upload: job participants only, private storage, images only. */
router.post('/evidence/:jobId', requireAuth, uploadImage('dispute-evidence'), asyncHandler(async (req, res) => {
  const { jobId } = req.params;
  try {
    const jobSnap = await fb.db.collection('jobs').doc(jobId).get();
    if (!jobSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
    const job = jobSnap.data();
    if (job.clientId !== req.user.uid && job.artisanId !== req.user.uid && !isAdminUser(req.user)) {
      throw new ApiError(403, 'Only job participants can upload dispute evidence.', 'PERMISSION_DENIED');
    }
    await fb.db.collection('uploads').add({
      path: req.uploadPath, uid: req.user.uid, jobId, kind: 'dispute-evidence', createdAt: now(),
    });
    return res.status(201).json({ success: true, data: { path: req.uploadPath } });
  } catch (err) {
    removeUpload(req.uploadPath);
    throw err;
  }
}));

/** Admin queue, oldest first, with money/job/proforma context. */
router.get('/admin/queue', requireRole('disputes'), asyncHandler(async (req, res) => {
  const queue = await DisputeService.adminQueue();
  return res.json({ success: true, count: queue.length, data: { queue, disputes: queue } });
}));

router.post('/', requireAuth, asyncHandler(async (req, res) => {
  const jobId = req.body.job_id || req.body.jobId;
  if (!jobId) throw new ApiError(400, 'job_id is required');
  const dispute = await DisputeService.open({
    jobId, uid: req.user.uid, isAdmin: isAdminUser(req.user), body: req.body || {},
  });
  return res.status(201).json({ success: true, message: 'Dispute opened. Funds are frozen until review.', data: { dispute } });
}));

router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const disputes = await DisputeService.listMine(req.user);
  return res.json({ success: true, count: disputes.length, data: { disputes } });
}));

router.get('/job/:jobId', requireAuth, asyncHandler(async (req, res) => {
  const disputes = await DisputeService.forJob(req.params.jobId, req.user, isAdminUser(req.user));
  return res.json({ success: true, count: disputes.length, data: { disputes } });
}));

/** Evidence file: participant/admin Bearer, or short-lived signed link. */
router.get('/:id/evidence/:index', asyncHandler(async (req, res, next) => {
  const signed = verifyFileLink(req);
  const serve = async () => {
    const path = await DisputeService.evidencePath(
      req.params.id, req.params.index, req.user || {}, isAdminUser(req.user), signed,
    );
    return serveUpload(res, path, ['dispute-evidence']);
  };
  if (signed) return serve();
  return requireAuth(req, res, (err) => (err ? next(err) : serve().catch(next)));
}));

router.get('/:id', requireAuth, asyncHandler(async (req, res) => {
  const dispute = await DisputeService.get(req.params.id, req.user, isAdminUser(req.user));
  return res.json({ success: true, data: { dispute } });
}));

router.post('/:id/respond', requireAuth, asyncHandler(async (req, res) => {
  const dispute = await DisputeService.respond(req.params.id, req.user, isAdminUser(req.user), req.body || {});
  return res.json({ success: true, message: 'Response recorded', data: { dispute } });
}));

router.post('/:id/withdraw', requireAuth, asyncHandler(async (req, res) => {
  const dispute = await DisputeService.withdraw(req.params.id, req.user);
  return res.json({ success: true, message: 'Dispute withdrawn. Funds unfrozen.', data: { dispute } });
}));

router.post('/:id/review', requireRole('disputes'), asyncHandler(async (req, res) => {
  const dispute = await DisputeService.review(req.params.id, req.user.uid);
  return res.json({ success: true, message: 'Dispute under review', data: { dispute } });
}));

router.post('/:id/reject', requireRole('disputes'), asyncHandler(async (req, res) => {
  const dispute = await DisputeService.reject(req.params.id, req.user.uid, req.body.reason || '');
  return res.json({ success: true, message: 'Dispute dismissed. Funds unfrozen.', data: { dispute } });
}));

router.post('/:id/decide', requireRole('disputes'), asyncHandler(async (req, res) => {
  const dispute = await DisputeService.decide(req.params.id, req.user.uid, req.body || {});
  return res.json({ success: true, message: 'Dispute decision executed', data: { dispute } });
}));

module.exports = router;
