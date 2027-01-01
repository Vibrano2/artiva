const express = require('express');
const router = express.Router();
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { ApiError, asyncHandler } = require('../utils/errors');
const { profileLimiter, jobCreateLimiter } = require('../middleware/security');
const ArtisanServices = require('../services/artisanServices');
const Batch8 = require('../services/batch8');
const { uploadImage, removeUpload, serveUpload } = require('../middleware/upload');
const { verifyFileLink } = require('../utils/fileLinks');
const { requireAuth: requireAuthMw, optionalAuth: optionalAuthMw } = require('../middleware/auth');
const { hasAdminRole } = require('../utils/helpers');

/** Artisan own fixed-price services. Contract: docs/ARTISAN_SERVICES.md. */

router.get('/', optionalAuth, asyncHandler(async (req, res) => {
  const data = await ArtisanServices.listPublic(req.query);
  return res.json({ success: true, count: data.services.length, data });
}));

/** Upload one service photo before create/edit (upload-then-attach,
 * private, EXIF stripped). Pass the returned media_id in media_ids[]. */
router.post('/media', requireAuth, uploadImage('service-media'), asyncHandler(async (req, res) => {
  try {
    const data = await Batch8.registerServiceMedia(req.user.uid, req.uploadPath);
    return res.status(201).json({ success: true, data });
  } catch (err) {
    removeUpload(req.uploadPath);
    throw err;
  }
}));

router.get('/mine', requireAuth, asyncHandler(async (req, res) => {
  const data = await ArtisanServices.listMine(req.user.uid);
  return res.json({ success: true, count: data.services.length, data });
}));

router.post('/', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const service = await ArtisanServices.createService(req.user.uid, req.body || {});
  return res.status(201).json({
    success: true,
    message: service.status === 'pending_review'
      ? 'Service submitted for Artiva review. It goes public after approval.'
      : 'Service draft saved. Submit it for review when ready.',
    data: { service },
  });
}));

/** Service photo: public only while the service is approved and
 * bookable; owner/admin or a signed link otherwise. */
router.get('/:id/media/:index', asyncHandler(async (req, res, next) => {
  const serve = async (uid, admin, signed) => {
    const path = await ArtisanServices.serviceMediaEntry(
      req.params.id, req.params.index, uid, { admin, signed },
    );
    return serveUpload(res, path, ['service-media']);
  };
  if (verifyFileLink(req)) return serve(null, false, true);
  return optionalAuthMw(req, res, (err) => {
    if (err) return next(err);
    const admin = Boolean(req.user && hasAdminRole(req.user, 'catalogue', 'support'));
    return serve(req.user?.uid || null, admin, false).catch(next);
  });
}));

router.get('/:id', optionalAuth, asyncHandler(async (req, res) => {
  const service = await ArtisanServices.getService(req.params.id, req.user?.uid || null);
  return res.json({ success: true, data: { service } });
}));

router.patch('/:id', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const service = await ArtisanServices.updateService(req.user.uid, req.params.id, req.body || {});
  return res.json({
    success: true,
    message: service.status === 'pending_review'
      ? 'Service updated and sent for Artiva review. It is not public until approved.'
      : 'Service draft saved.',
    data: { service },
  });
}));

router.post('/:id/submit', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const service = await ArtisanServices.submitService(req.user.uid, req.params.id);
  return res.json({ success: true, message: 'Service submitted for Artiva review.', data: { service } });
}));

router.post('/:id/deactivate', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const service = await ArtisanServices.deactivateService(req.user.uid, req.params.id);
  return res.json({ success: true, message: 'Service deactivated. Existing bookings are not affected.', data: { service } });
}));

router.delete('/:id', requireAuth, profileLimiter, asyncHandler(async (req, res) => {
  const service = await ArtisanServices.deactivateService(req.user.uid, req.params.id);
  return res.json({ success: true, message: 'Service deactivated. Existing bookings are not affected.', data: { service } });
}));

router.post('/:id/book', requireAuth, jobCreateLimiter, asyncHandler(async (req, res) => {
  const data = await ArtisanServices.bookService(req.params.id, req.user.uid, req.body || {});
  return res.status(201).json({
    success: true,
    message: 'Booking created at the fixed price. Pay through Artiva escrow to confirm.',
    data,
  });
}));

module.exports = router;
