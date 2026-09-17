require('dotenv').config();
const express = require('express');
const { helmetMiddleware, corsMiddleware, requestId, apiLimiter } = require('./src/middleware/security');
const { CronService } = require('./src/services/cron');
const { Logger } = require('./src/utils/logger');

// Import routes
const authRoutes = require('./src/routes/auth');
const artisanRoutes = require('./src/routes/artisans');
const jobRoutes = require('./src/routes/jobs');
const paymentRoutes = require('./src/routes/payments');
const proformaRoutes = require('./src/routes/proforma');
const chatRoutes = require('./src/routes/chat');
const adminRoutes = require('./src/routes/admin');
const cronRoutes = require('./src/routes/cron');
const callableRoutes = require('./src/routes/callableRoutes');

const app = express();

// Security & utility middleware
app.use(helmetMiddleware);
app.use(corsMiddleware);
app.use(requestId);
app.use(apiLimiter);

// Body parser with rawBody capture for Paystack webhook HMAC verification
app.use(express.json({
  limit: '10mb',
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Health Check Endpoint (cPanel monitoring & load balancers)
app.get(['/health', '/api/health'], (req, res) => {
  res.json({
    status: 'healthy',
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    service: 'Artiva Backend API',
    version: '1.9.0',
    environment: process.env.NODE_ENV || 'production'
  });
});

// Paystack root webhook convenience route
app.post('/paystackWebhook', (req, res, next) => {
  req.url = '/webhook';
  paymentRoutes(req, res, next);
});

// REST API routes per PRD Section 9
app.use('/api/auth', authRoutes);
app.use('/api/artisans', artisanRoutes);
app.use('/api/jobs', jobRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/proforma', proformaRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/cron', cronRoutes);

// Firebase Callable Compatibility Layer (handles /initializePayment, /completeJob, etc.)
app.use(callableRoutes);

// 404 Handler
app.use((req, res) => {
  res.status(404).json({
    status: 404,
    message: `Cannot ${req.method} ${req.url}`,
    code: 'NOT_FOUND'
  });
});

// Global Error Handler
app.use((err, req, res, _next) => {
  const status = err.status || 500;
  const message = err.message || 'Internal Server Error';
  const code = err.code || 'INTERNAL_ERROR';

  if (status >= 500) {
    Logger.error(`Unhandled server error on ${req.method} ${req.url}:`, err);
  }

  res.status(status).json({
    status,
    message,
    code,
    requestId: req.id
  });
});

// Start background cron jobs (4-hour no-response refunds & daily maintenance)
CronService.startSchedulers();

// Start HTTP server if run directly
const PORT = process.env.PORT || 5000;
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    Logger.info(`Artiva API Server running on port ${PORT} (Node ${process.version})`);
  });
}

module.exports = app;
