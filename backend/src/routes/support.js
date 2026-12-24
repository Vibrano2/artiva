const express = require('express');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { supportGuestLimiter, shareLinkLimiter } = require('../middleware/security');
const { verifyTurnstile } = require('../middleware/turnstile');
const { asyncHandler } = require('../utils/errors');
const Support = require('../services/support');

/**
 * Support tickets (mounted at /api/support) + help centre (/api/help).
 * - POST   /api/support/tickets            guest or signed-in creation
 * - GET    /api/support/tickets            own tickets (signed-in)
 * - GET    /api/support/tickets/:id        own thread
 * - POST   /api/support/tickets/:id/reply|close|reopen
 * - GET    /api/support/guest/:token       guest thread via signed link
 * - POST   /api/support/guest/:token/reply|close|reopen
 * - GET    /api/help/articles?search&category&lang   public, published
 * - GET    /api/help/articles/:slug?lang             public detail
 * - GET    /api/help/categories                      public categories
 * Admin queue + article manager live under /api/admin (routes/admin.js).
 */

const supportRouter = express.Router();

// Guest ticket creation is a public form: Turnstile-checked for guests
// when configured (env-gated; signed-in users skip, see item 5).
supportRouter.post('/tickets', optionalAuth, supportGuestLimiter, verifyTurnstile({ guestOnly: true }), asyncHandler(async (req, res) => {
  const result = await Support.createTicket({
    uid: req.user?.uid || null,
    body: req.body || {},
    ip: req.ip,
  });
  return res.status(201).json({
    success: true,
    message: `Support ticket ${result.ticket.reference} created. Keep your reference code.`,
    data: result,
  });
}));

supportRouter.get('/tickets', requireAuth, asyncHandler(async (req, res) => {
  const tickets = await Support.listUserTickets(req.user.uid, { status: req.query.status || null });
  return res.json({ success: true, count: tickets.length, data: { tickets } });
}));

supportRouter.get('/tickets/:id', requireAuth, asyncHandler(async (req, res) => {
  const data = await Support.getUserTicket(req.params.id, req.user.uid);
  return res.json({ success: true, data });
}));

supportRouter.post('/tickets/:id/reply', requireAuth, asyncHandler(async (req, res) => {
  const data = await Support.replyAsUser(req.params.id, req.user.uid, req.body || {});
  return res.json({ success: true, message: 'Reply sent to support.', data });
}));

supportRouter.post('/tickets/:id/close', requireAuth, asyncHandler(async (req, res) => {
  const data = await Support.closeAsUser(req.params.id, req.user.uid);
  return res.json({ success: true, message: 'Ticket closed. You can reopen it if you need more help.', data });
}));

supportRouter.post('/tickets/:id/reopen', requireAuth, asyncHandler(async (req, res) => {
  const data = await Support.reopenAsUser(req.params.id, req.user.uid);
  return res.json({ success: true, message: 'Ticket reopened.', data });
}));

/* Guest signed-link access (token is the only credential for that ticket). */
supportRouter.get('/guest/:token', shareLinkLimiter, asyncHandler(async (req, res) => {
  const data = await Support.getGuestTicket(req.params.token);
  return res.json({ success: true, data });
}));

supportRouter.post('/guest/:token/reply', shareLinkLimiter, asyncHandler(async (req, res) => {
  const data = await Support.replyAsGuest(req.params.token, req.body || {});
  return res.json({ success: true, message: 'Reply sent to support.', data });
}));

supportRouter.post('/guest/:token/close', shareLinkLimiter, asyncHandler(async (req, res) => {
  const data = await Support.closeAsGuest(req.params.token);
  return res.json({ success: true, message: 'Ticket closed. You can reopen it if you need more help.', data });
}));

supportRouter.post('/guest/:token/reopen', shareLinkLimiter, asyncHandler(async (req, res) => {
  const data = await Support.reopenAsGuest(req.params.token);
  return res.json({ success: true, message: 'Ticket reopened.', data });
}));

const helpRouter = express.Router();

helpRouter.get('/categories', asyncHandler(async (req, res) => {
  const categories = await Support.listCategories({ lang: req.query.lang || 'en' });
  return res.json({ success: true, count: categories.length, data: { categories } });
}));

helpRouter.get('/articles', asyncHandler(async (req, res) => {
  const articles = await Support.listArticles({
    search: req.query.search || req.query.q || null,
    category: req.query.category || null,
    lang: req.query.lang || 'en',
  });
  return res.json({ success: true, count: articles.length, data: { articles } });
}));

helpRouter.get('/articles/:slug', asyncHandler(async (req, res) => {
  const article = await Support.getArticle(req.params.slug, { lang: req.query.lang || 'en' });
  return res.json({ success: true, data: { article } });
}));

module.exports = { supportRouter, helpRouter };
