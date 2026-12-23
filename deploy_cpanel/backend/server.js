require('dotenv').config({ quiet: true });
const express = require('express');
const { validateConfig } = require('./src/config/env');
const { helmetMiddleware, corsMiddleware, requestId, apiLimiter } = require('./src/middleware/security');
const { CronService } = require('./src/services/cron');
const { Logger } = require('./src/utils/logger');

validateConfig(); // fail closed in production

const app = express();
app.disable('x-powered-by');
app.use(helmetMiddleware);
app.use(corsMiddleware);
app.use(requestId);
app.use(apiLimiter);

// 1mb JSON; file uploads go through multer with their own limits.
// rawBody captured for Paystack webhook HMAC verification.
app.use(express.json({
  limit: '1mb',
  verify: (req, _res, buf) => { req.rawBody = buf; },
}));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

app.get(['/health', '/api/health'], (req, res) => {
  res.json({
    status: 'healthy',
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    service: 'Artiva Backend API',
    environment: process.env.NODE_ENV || 'development',
  });
});

// Paystack root webhook convenience route
const paymentRoutes = require('./src/routes/payments');
app.post('/paystackWebhook', (req, res, next) => {
  req.url = '/webhook';
  paymentRoutes(req, res, next);
});

app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/artisans', require('./src/routes/artisans'));
app.use('/api/jobs', require('./src/routes/jobs'));
app.use('/api/jobs', require('./src/routes/quotes').jobQuotesRouter);
app.use('/api/quotes', require('./src/routes/quotes').quotesRouter);
app.use('/api/payments', paymentRoutes);
app.use('/api/proforma', require('./src/routes/proforma'));
app.use('/api/chat', require('./src/routes/chat'));
app.use('/api/admin', require('./src/routes/admin'));
app.use('/api/cron', require('./src/routes/cron'));
app.use('/api/notifications', require('./src/routes/notifications'));
app.use('/api/disputes', require('./src/routes/disputes'));
app.use('/api/clients', require('./src/routes/clients'));
app.use('/api/favorites', require('./src/routes/favorites'));
app.use('/api/referrals', require('./src/routes/referrals'));
app.use('/api/recurring-plans', require('./src/routes/recurring'));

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
  if (status >= 500) Logger.error(`Unhandled server error on ${req.method} ${req.url}: ${err.stack || err.message}`);
  res.status(status).json({
    success: false, status, error: message, message,
    code: err.code || 'INTERNAL_ERROR', requestId: req.id,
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
