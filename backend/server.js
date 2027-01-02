require('dotenv').config({ quiet: true });
const express = require('express');
const { validateConfig } = require('./src/config/env');
const { helmetMiddleware, corsMiddleware, requestId, apiLimiter, httpsRedirect, trustProxySetting, rejectDangerousKeys } = require('./src/middleware/security');
const { captureException } = require('./src/utils/errorTracking');
const { CronService } = require('./src/services/cron');
const { Logger } = require('./src/utils/logger');

validateConfig(); // fail closed in production

const app = express();
app.disable('x-powered-by');
// Behind cPanel/LiteSpeed set TRUST_PROXY=1 so req.ip (rate limiting) and
// x-forwarded-proto (HTTPS redirect) reflect the real client. Unset =
// no proxy trust (safe default for direct exposure).
app.set('trust proxy', trustProxySetting());
app.use(helmetMiddleware);
app.use(httpsRedirect);
app.use(corsMiddleware);
app.use(requestId);
// Security context (hashed IP/UA/request id for audit) + bounded
// aggregate event capture; before apiLimiter so 429s are captured.
app.use(require('./src/utils/requestContext').requestContextMiddleware);
app.use(require('./src/services/securityDetection').securityEventCapture);
app.use(apiLimiter);

// Robase webhook BEFORE the JSON parser: signature is HMAC over the raw
// bytes (docs/OTP_SMS.md). 256kb is generous for a status event.
app.post('/api/webhooks/robase',
  express.raw({ type: '*/*', limit: '256kb' }),
  require('./src/routes/webhooks').robaseWebhookHandler);

// 1mb JSON; file uploads go through multer with their own limits.
// rawBody captured for Paystack webhook HMAC verification.
app.use(express.json({
  limit: '1mb',
  verify: (req, _res, buf) => { req.rawBody = buf; },
}));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(rejectDangerousKeys);

app.get(['/health', '/api/health'], (req, res) => {
  res.json({ status: 'healthy', timestamp: new Date().toISOString() });
});

// Paystack root webhook convenience route
const paymentRoutes = require('./src/routes/payments');
app.post('/paystackWebhook', (req, res, next) => {
  req.url = '/webhook';
  paymentRoutes(req, res, next);
});

app.use('/api/app', require('./src/routes/app'));
app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/artisans', require('./src/routes/artisans'));
app.use('/api/jobs', require('./src/routes/jobs'));
app.use('/api/jobs', require('./src/routes/quotes').jobQuotesRouter);
app.use('/api/quotes', require('./src/routes/quotes').quotesRouter);
app.use('/api/payments', paymentRoutes);
app.use('/api/proforma', require('./src/routes/proforma'));
app.use('/api/chat', require('./src/routes/chat'));
app.use('/api/enquiries', require('./src/routes/enquiries'));
app.use('/api/admin', require('./src/routes/admin'));
app.use('/api/cron', require('./src/routes/cron'));
app.use('/api/notifications', require('./src/routes/notifications'));
app.use('/api/disputes', require('./src/routes/disputes'));
app.use('/api/clients', require('./src/routes/clients'));
app.use('/api/favorites', require('./src/routes/favorites'));
app.use('/api/referrals', require('./src/routes/referrals'));
app.use('/api/recurring-plans', require('./src/routes/recurring'));
app.use('/api/wallet', require('./src/routes/wallet'));
app.use('/api/promos', require('./src/routes/promos'));
app.use('/api/catalogue', require('./src/routes/catalogue'));
app.use('/api/artisan-services', require('./src/routes/artisanServices'));
app.use('/api/public', require('./src/routes/public'));
app.use('/api/safety', require('./src/routes/safety'));
app.use('/api/pro', require('./src/routes/pro'));
app.use('/api/organizations', require('./src/routes/organizations'));
app.use('/api/materials', require('./src/routes/materials'));
app.use('/api/support', require('./src/routes/support').supportRouter);
app.use('/api/guarantee', require('./src/routes/guarantee'));
app.use('/api/help', require('./src/routes/support').helpRouter);
app.use('/api/job-helper', require('./src/routes/jobHelper'));
app.use('/api/academy', require('./src/routes/academy'));
app.use('/api/all-pages', require('./src/routes/allPages'));
app.use('/api/admin/email-campaigns', require('./src/routes/emailCampaigns'));

// SEO endpoints for crawlers (the frontend .htaccess routes bots here and
// everyone else to the SPA; canonical URLs come from FRONTEND_URL).
const PublicProfiles = require('./src/services/publicProfiles');
const seoHtml = (render) => async (req, res, next) => {
  try {
    const result = await render(req);
    if (result.redirect) return res.redirect(result.status || 301, result.redirect);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.status(result.status || 200).send(result.html);
  } catch (err) { return next(err); }
};
app.get('/sitemap.xml', async (req, res, next) => {
  try {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(await PublicProfiles.sitemapXml());
  } catch (err) { return next(err); }
});
app.get('/robots.txt', (req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  return res.send(PublicProfiles.robotsTxt());
});
app.get(['/seo/artisan/:slug', '/artisan/:slug'],
  seoHtml((req) => PublicProfiles.renderArtisanHtml(req.params.slug)));
app.get(['/seo/services/:trade/:city', '/services/:trade/:city'],
  seoHtml((req) => PublicProfiles.renderLandingHtml(req.params.trade, req.params.city)));
app.get(['/seo/catalogue/:slug', '/catalogue/:slug'],
  seoHtml((req) => PublicProfiles.renderCatalogueHtml(req.params.slug)));

app.use((req, res) => {
  res.status(404).json({
    success: false, status: 404,
    error: `Cannot ${req.method} ${req.path}`,
    message: `Cannot ${req.method} ${req.path}`,
    code: 'NOT_FOUND',
  });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
  const message = status >= 500 && process.env.NODE_ENV === 'production'
    ? 'Internal Server Error'
    : (err.message || 'Internal Server Error');
  if (status >= 500) {
    Logger.error(`Unhandled server error on ${req.method} ${req.path} requestId=${req.id || ''}: ${err.stack || err.message}`);
    // Structured, PII-scrubbed error tracking; Sentry envelope only when
    // SENTRY_DSN is configured. Never blocks or alters the response.
    captureException(err, {
      route: req.path, method: req.method, status, requestId: req.id,
    });
  }
  res.status(status).json({
    success: false, status, error: message, message,
    code: err.code || 'INTERNAL_ERROR', requestId: req.id,
    ...(Number.isFinite(err.details?.retry_after) ? { retry_after: err.details.retry_after } : {}),
    ...(err.details ? { details: err.details } : {}),
  });
});

CronService.startSchedulers();

const PORT = process.env.PORT || 5000;
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    Logger.info(`Artiva API Server running on port ${PORT} (Node ${process.version})`);
  });
}

module.exports = app;
