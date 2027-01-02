/**
 * Structured Logger for Artiva Backend
 */
function scrubText(value) {
  return String(value ?? '')
    .replace(/\bBearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [redacted]')
    .replace(/([?&](?:sig|token|code|otp|password|secret)=)[^&\s]+/gi, '$1[redacted]')
    .replace(/\bsk_(live|test)_[A-Za-z0-9]+/g, 'sk_$1_[redacted]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email redacted]')
    .slice(0, 4000);
}
function scrubMeta(meta) {
  if (!meta || typeof meta !== 'object') return scrubText(meta);
  const out = {};
  for (const [k,v] of Object.entries(meta)) {
    out[k] = /token|password|secret|authorization|otp|sig|code/i.test(k) ? '[redacted]'
      : (v && typeof v === 'object' ? scrubMeta(v) : (typeof v === 'string' ? scrubText(v) : v));
  }
  return out;
}
const Logger = {
  info: (msg, meta = {}) => {
    console.log(`[INFO] [${new Date().toISOString()}] ${scrubText(msg)}`, Object.keys(meta).length ? JSON.stringify(scrubMeta(meta)) : '');
  },
  warn: (msg, meta = {}) => {
    console.warn(`[WARN] [${new Date().toISOString()}] ${scrubText(msg)}`, Object.keys(meta).length ? JSON.stringify(scrubMeta(meta)) : '');
  },
  error: (msg, err = {}) => {
    console.error(`[ERROR] [${new Date().toISOString()}] ${scrubText(msg)}`, scrubText(err.stack || err.message || err));
  },
  debug: (msg, meta = {}) => {
    if (process.env.NODE_ENV !== 'production') {
      console.debug(`[DEBUG] [${new Date().toISOString()}] ${scrubText(msg)}`, Object.keys(meta).length ? JSON.stringify(scrubMeta(meta)) : '');
    }
  }
};

module.exports = { Logger, scrubText, scrubMeta };
