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
  if (!isProduction()) return;
  const missing = [];
  if (!process.env.PAYSTACK_SECRET_KEY) missing.push('PAYSTACK_SECRET_KEY');
  if (!firebaseCredentialsPresent()) missing.push('Firebase credentials (FIREBASE_SERVICE_ACCOUNT_KEY or FIREBASE_SERVICE_ACCOUNT_PATH)');
  if (!process.env.FIREBASE_PROJECT_ID && !process.env.FIREBASE_SERVICE_ACCOUNT_KEY) missing.push('FIREBASE_PROJECT_ID');
  if (missing.length) {
    throw new Error(`Refusing to start in production: missing required configuration: ${missing.join(', ')}`);
  }
}

module.exports = { isProduction, firebaseCredentialsPresent, validateConfig };
