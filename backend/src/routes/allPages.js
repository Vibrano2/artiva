const express = require('express');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { asyncHandler, ApiError } = require('../utils/errors');
const AllPages = require('../services/allPages');

/**
 * All-pages backend (mounted at /api/all-pages, docs/ALL_PAGES_BACKEND.md):
 * - GET    /discovery                       categories/subcategories/featured/
 *                                           recommended/nearby/popular/
 *                                           recently-viewed/suggestions
 * - POST   /discovery/recently-viewed       record a viewed artisan (alias:
 *                                           POST /recently-viewed)
 * - GET    /loyalty                         derived points + rewards history
 * - POST   /ai/assistant                    fail-closed without a provider
 * - POST   /ai/quotation-draft              artisan-only draft, never sent
 * - POST   /ai/recommendation-explanation   deterministic, no AI
 * - GET    /featured                        info + own eligibility
 * - GET    /subscriptions                   plans + current + manage info
 * - GET    /subscriptions/plans             plans only (public)
 * - GET    /subscriptions/manage            manage info (own)
 * - POST   /subscriptions/cancel            cancel Pro at period end
 * - GET    /business/:orgId/team-calendar
 * - POST   /business/:orgId/assign          assign org job to team artisan
 * - POST   /business/:orgId/reassign        reassign with reason
 * - GET|PUT|PATCH /business/:orgId/availability
 * - GET|POST /business/:orgId/locations, GET|PATCH|DELETE .../locations/:id
 * - GET|POST /business/:orgId/services,  GET|PATCH|DELETE .../services/:id
 * - GET|POST /calendar/holidays, PATCH|DELETE /calendar/holidays/:id
 * - GET|POST /calendar/block-ranges, PATCH|DELETE /calendar/block-ranges/:id
 * - GET    /wallet/statement
 * - GET    /payments/history, GET /payments/details/:reference
 * - GET    /matching/explanation/:jobId
 * Every authenticated route is scoped to req.user.uid; organisation
 * routes additionally enforce org membership + role permission.
 */

const router = express.Router();
const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });

/** BYOK headers, same contract as /api/job-helper: one request only,
 *  never stored/logged, HTTPS required outside local dev/test. */
function byokFrom(req) {
  const key = req.headers['x-artiva-ai-key'];
  if (!key) return null;
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const isHttps = req.secure || forwardedProto === 'https';
  const localEnv = ['test', 'development'].includes(process.env.NODE_ENV || 'development');
  if (!isHttps && !localEnv) {
    throw new ApiError(400, 'Bring-your-own AI key requires an HTTPS connection.', 'BYOK_REQUIRES_HTTPS');
  }
  return {
    provider: req.headers['x-artiva-ai-provider'],
    apiKey: key,
    model: req.headers['x-artiva-ai-model'],
  };
}

/* Discovery + recently viewed */
router.get('/discovery', optionalAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.discovery(req.user?.uid || null, req.query));
}));
const recordView = asyncHandler(async (req, res) => {
  return ok(res, await AllPages.recordRecentlyViewed(req.user.uid, req.body || {}), 201);
});
router.post('/discovery/recently-viewed', requireAuth, recordView);
router.post('/recently-viewed', requireAuth, recordView);

/* Loyalty */
router.get('/loyalty', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.loyalty(req.user.uid));
}));

/* AI */
router.post('/ai/assistant', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.aiAssistant(req.user.uid, req.body || {}, {
    byok: byokFrom(req), ip: req.ip,
  }));
}));
router.post('/ai/quotation-draft', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.aiQuotationDraft(req.user.uid, req.body || {}, {
    byok: byokFrom(req), ip: req.ip,
  }));
}));
router.post('/ai/recommendation-explanation', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.recommendationExplanation(req.user.uid, req.body || {}));
}));

/* Featured + subscriptions */
router.get('/featured', optionalAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.featuredInfo(req.user?.uid || null));
}));
router.get('/subscriptions/plans', optionalAuth, asyncHandler(async (req, res) => {
  return ok(res, AllPages.subscriptionPlans());
}));
router.get('/subscriptions', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.subscriptions(req.user.uid));
}));
router.get('/subscriptions/manage', requireAuth, asyncHandler(async (req, res) => {
  const data = await AllPages.subscriptions(req.user.uid);
  return ok(res, { current: data.current, manage: data.manage, plans: data.plans });
}));
router.post('/subscriptions/cancel', requireAuth, asyncHandler(async (req, res) => {
  const data = await AllPages.cancelSubscription(req.user.uid, req.body || {});
  return res.json({ success: true, message: data.message, data });
}));

/* Business (organisation) */
router.get('/business/:orgId/team-calendar', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.teamCalendar(req.params.orgId, req.user.uid, req.query));
}));
router.post('/business/:orgId/assign', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.assignOrgJob(req.params.orgId, req.user.uid, req.body || {}));
}));
router.post('/business/:orgId/reassign', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.assignOrgJob(
    req.params.orgId, req.user.uid, req.body || {}, { reassign: true },
  ));
}));
router.get('/business/:orgId/availability', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.getOrgAvailability(req.params.orgId, req.user.uid, req.query));
}));
const setAvailability = asyncHandler(async (req, res) => {
  return ok(res, await AllPages.setOrgAvailability(req.params.orgId, req.user.uid, req.body || {}));
});
router.put('/business/:orgId/availability', requireAuth, setAvailability);
router.patch('/business/:orgId/availability', requireAuth, setAvailability);

router.get('/business/:orgId/locations', requireAuth, asyncHandler(async (req, res) => {
  const data = await AllPages.listOrgLocations(req.params.orgId, req.user.uid, req.query);
  return res.json({ success: true, count: data.locations.length, data });
}));
router.post('/business/:orgId/locations', requireAuth, asyncHandler(async (req, res) => {
  const location = await AllPages.createOrgLocation(req.params.orgId, req.user.uid, req.body || {});
  return ok(res, { location }, 201);
}));
router.get('/business/:orgId/locations/:locationId', requireAuth, asyncHandler(async (req, res) => {
  const location = await AllPages.getOrgLocation(
    req.params.orgId, req.user.uid, req.params.locationId,
  );
  return ok(res, { location });
}));
router.patch('/business/:orgId/locations/:locationId', requireAuth, asyncHandler(async (req, res) => {
  const location = await AllPages.updateOrgLocation(
    req.params.orgId, req.user.uid, req.params.locationId, req.body || {},
  );
  return ok(res, { location });
}));
router.delete('/business/:orgId/locations/:locationId', requireAuth, asyncHandler(async (req, res) => {
  const location = await AllPages.deleteOrgLocation(
    req.params.orgId, req.user.uid, req.params.locationId,
  );
  return res.json({
    success: true,
    message: 'Location archived. Existing jobs keep their history.',
    data: { location },
  });
}));

router.get('/business/:orgId/services', requireAuth, asyncHandler(async (req, res) => {
  const data = await AllPages.listOrgServices(req.params.orgId, req.user.uid, req.query);
  return res.json({ success: true, count: data.services.length, data });
}));
router.post('/business/:orgId/services', requireAuth, asyncHandler(async (req, res) => {
  const service = await AllPages.createOrgService(req.params.orgId, req.user.uid, req.body || {});
  return ok(res, { service }, 201);
}));
router.get('/business/:orgId/services/:serviceId', requireAuth, asyncHandler(async (req, res) => {
  const service = await AllPages.getOrgService(
    req.params.orgId, req.user.uid, req.params.serviceId,
  );
  return ok(res, { service });
}));
router.patch('/business/:orgId/services/:serviceId', requireAuth, asyncHandler(async (req, res) => {
  const service = await AllPages.updateOrgService(
    req.params.orgId, req.user.uid, req.params.serviceId, req.body || {},
  );
  return ok(res, { service });
}));
router.delete('/business/:orgId/services/:serviceId', requireAuth, asyncHandler(async (req, res) => {
  const service = await AllPages.deleteOrgService(
    req.params.orgId, req.user.uid, req.params.serviceId,
  );
  return res.json({
    success: true,
    message: 'Service archived. Existing jobs keep their history.',
    data: { service },
  });
}));

/* Personal calendar */
router.get('/calendar/holidays', requireAuth, asyncHandler(async (req, res) => {
  const data = await AllPages.holidays(req.user.uid, req.query);
  return res.json({ success: true, count: data.holidays.length, data });
}));
router.post('/calendar/holidays', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, { holiday: await AllPages.createHoliday(req.user.uid, req.body || {}) }, 201);
}));
router.patch('/calendar/holidays/:id', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, { holiday: await AllPages.updateHoliday(req.user.uid, req.params.id, req.body || {}) });
}));
router.delete('/calendar/holidays/:id', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.deleteHoliday(req.user.uid, req.params.id));
}));
router.get('/calendar/block-ranges', requireAuth, asyncHandler(async (req, res) => {
  const blockRanges = await AllPages.listBlockRanges(req.user.uid, req.query);
  return res.json({
    success: true, count: blockRanges.length,
    data: { block_ranges: blockRanges },
  });
}));
router.post('/calendar/block-ranges', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, { block_range: await AllPages.createBlockRange(req.user.uid, req.body || {}) }, 201);
}));
router.patch('/calendar/block-ranges/:id', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, { block_range: await AllPages.updateBlockRange(req.user.uid, req.params.id, req.body || {}) });
}));
router.delete('/calendar/block-ranges/:id', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.deleteBlockRange(req.user.uid, req.params.id));
}));

/* Wallet + payments + matching */
router.get('/wallet/statement', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.walletStatement(req.user.uid, req.query));
}));
router.get('/payments/history', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.paymentsHistory(req.user.uid, req.query));
}));
router.get('/payments/details/:reference', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.paymentDetails(req.user.uid, req.params.reference));
}));
/* Compatibility aliases used by mobile pages for the same features. */
router.get('/calendar/blocks', requireAuth, asyncHandler(async (req, res) => {
  const blocks = await AllPages.listBlockRanges(req.user.uid, req.query);
  return res.json({ success: true, count: blocks.length, data: { blocks, block_ranges: blocks } });
}));
router.post('/calendar/blocks', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, { block: await AllPages.createBlockRange(req.user.uid, req.body || {}) }, 201);
}));
router.patch('/calendar/blocks/:id', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, { block: await AllPages.updateBlockRange(req.user.uid, req.params.id, req.body || {}) });
}));
router.delete('/calendar/blocks/:id', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.deleteBlockRange(req.user.uid, req.params.id));
}));

router.get('/payments', requireAuth, asyncHandler(async (req,res)=>ok(res,await AllPages.paymentsHistory(req.user.uid,req.query))));
router.post('/payments/method-preference', requireAuth, asyncHandler(async (req,res)=>ok(res,await AllPages.paymentMethodPreference(req.user.uid,req.body||{}))));
router.get('/legal', optionalAuth, asyncHandler(async (req,res)=>ok(res,await AllPages.legalInfo())));
router.get('/account-setup', requireAuth, asyncHandler(async (req,res)=>ok(res,await AllPages.accountSetup(req.user.uid))));
router.patch('/account-setup', requireAuth, asyncHandler(async (req,res)=>ok(res,await AllPages.accountSetup(req.user.uid,req.body||{}))));
router.post('/artisan/requests/:id/reject', requireAuth, asyncHandler(async (req,res)=>ok(res,await AllPages.artisanRejectInvite(req.user.uid,req.params.id,req.body||{}))));
router.post('/artisan/jobs/:id/submit', requireAuth, asyncHandler(async (req,res)=>ok(res,await AllPages.artisanSubmitJob(req.user.uid,req.params.id,req.body||{}))));
router.get('/payments/:reference', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.paymentDetails(req.user.uid, req.params.reference));
}));
const orgIdOf = (req) => req.query.orgId || req.query.org_id || req.body?.orgId || req.body?.org_id;
router.get('/business/calendar', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.teamCalendar(orgIdOf(req), req.user.uid, req.query));
}));
router.get('/business/assignments', requireAuth, asyncHandler(async (req, res) => {
  const data = await AllPages.teamCalendar(orgIdOf(req), req.user.uid, req.query);
  return ok(res, { org_id: data.org_id, assignments: data.events, jobs: data.unscheduled_jobs, team: data.team });
}));
router.post('/business/assign', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.assignOrgJob(orgIdOf(req), req.user.uid, req.body || {}));
}));
router.post('/business/reassign', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.assignOrgJob(orgIdOf(req), req.user.uid, req.body || {}, { reassign: true }));
}));
router.get('/business/availability', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.getOrgAvailability(orgIdOf(req), req.user.uid, req.query));
}));
router.put('/business/availability', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.setOrgAvailability(orgIdOf(req), req.user.uid, req.body || {}));
}));
router.get('/business/locations', requireAuth, asyncHandler(async (req, res) => {
  const data = await AllPages.listOrgLocations(orgIdOf(req), req.user.uid, req.query);
  return res.json({ success: true, count: data.locations.length, data });
}));
router.post('/business/locations', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, { location: await AllPages.createOrgLocation(orgIdOf(req), req.user.uid, req.body || {}) }, 201);
}));
router.get('/business/services', requireAuth, asyncHandler(async (req, res) => {
  const data = await AllPages.listOrgServices(orgIdOf(req), req.user.uid, req.query);
  return res.json({ success: true, count: data.services.length, data });
}));
router.post('/business/services', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, { service: await AllPages.createOrgService(orgIdOf(req), req.user.uid, req.body || {}) }, 201);
}));

router.get('/matching/explanation/:jobId', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, await AllPages.matchingExplanation(req.user.uid, req.params.jobId));
}));

module.exports = router;
