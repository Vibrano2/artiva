const fs = require('fs');
const path = require('path');

function isProduction() { return process.env.NODE_ENV === 'production'; }

function firebaseCredentialsPresent() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) return true;
  const p = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (p) {
    const resolved = path.isAbsolute(p) ? p : path.resolve(process.cwd(), p);
    if (fs.existsSync(resolved)) return true;
  }
  return false;
}

/** Fail closed in production: refuse to start without payment + Firebase config. */
function validateConfig() {
  // A live-looking payment key with NODE_ENV unset/mistyped must not
  // silently run with development error/debug/HTTPS behaviour.
  if (!isProduction()) {
    if (/^sk_live_/.test(process.env.PAYSTACK_SECRET_KEY || '')) {
      throw new Error('Refusing to start: live Paystack key present but NODE_ENV is not production.');
    }
    return;
  }
  const missing = [];
  const paystack = process.env.PAYSTACK_SECRET_KEY || '';
  if (!/^sk_(live|test)_[A-Za-z0-9]{16,}$/.test(paystack)) missing.push('PAYSTACK_SECRET_KEY (valid sk_live_/sk_test_ format)');
  if (!firebaseCredentialsPresent()) missing.push('Firebase credentials (FIREBASE_SERVICE_ACCOUNT_KEY or FIREBASE_SERVICE_ACCOUNT_PATH)');
  if (!process.env.FIREBASE_PROJECT_ID && !process.env.FIREBASE_SERVICE_ACCOUNT_KEY) missing.push('FIREBASE_PROJECT_ID');
  if (!process.env.FIREBASE_WEB_API_KEY) missing.push('FIREBASE_WEB_API_KEY');
  if (!process.env.FILE_LINK_SECRET || process.env.FILE_LINK_SECRET.length < 32) missing.push('FILE_LINK_SECRET (>=32 chars)');
  if (!process.env.CRON_SECRET || process.env.CRON_SECRET.length < 24) missing.push('CRON_SECRET (>=24 chars)');
  if (!process.env.ADMIN_UID) missing.push('ADMIN_UID');
  if (!process.env.TRUST_PROXY) missing.push('TRUST_PROXY');
  const pepper = process.env.SECURITY_HASH_PEPPER || process.env.OTP_PEPPER
    || process.env.ADMIN_MFA_PEPPER || process.env.FILE_LINK_SECRET;
  if (!pepper || pepper.length < 32) missing.push('security pepper (>=32 chars)');
  try {
    const frontend = new URL(process.env.FRONTEND_URL || '');
    if (frontend.protocol !== 'https:') missing.push('FRONTEND_URL (https)');
  } catch { missing.push('FRONTEND_URL (https)'); }
  for (const origin of (process.env.CORS_ORIGINS || '').split(',').map((s)=>s.trim()).filter(Boolean)) {
    try {
      const u = new URL(origin);
      if (u.protocol !== 'https:' || u.pathname !== '/' || origin.endsWith('/')) missing.push(`CORS_ORIGINS entry ${origin} (https origin, no path)`);
    } catch { missing.push(`CORS_ORIGINS entry ${origin} (invalid)`); }
  }
  if (missing.length) {
    throw new Error(`Refusing to start in production: missing/invalid configuration: ${missing.join(', ')}`);
  }
}

module.exports = { isProduction, firebaseCredentialsPresent, validateConfig };
