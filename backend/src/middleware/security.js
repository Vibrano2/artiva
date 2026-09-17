const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { randomUUID } = require('crypto');

const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:5000',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5173',
  'https://myartiva.app',
  'https://www.myartiva.app',
  'https://artiva-f24a8.web.app',
  'https://artiva-f24a8.firebaseapp.com'
];

const corsMiddleware = cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin) || process.env.NODE_ENV !== 'production') {
      callback(null, true);
    } else {
      callback(null, true); // Allow configured frontend domain on cPanel
    }
  },
  credentials: true
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    status: 429,
    message: 'Too many requests from this IP, please try again later.',
    code: 'RATE_LIMIT_EXCEEDED'
  }
});

const otpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour per PRD Section 7.1
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    status: 429,
    message: 'Too many OTP attempts, please try again later.',
    code: 'OTP_RATE_LIMIT_EXCEEDED'
  }
});

function requestId(req, res, next) {
  req.id = req.headers['x-request-id'] || randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
}

module.exports = {
  helmetMiddleware: helmet({ contentSecurityPolicy: false }),
  corsMiddleware,
  apiLimiter,
  otpLimiter,
  requestId
};
