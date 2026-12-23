const crypto = require('crypto');

/**
 * Short-lived signed links for private files (ID documents, proforma
 * invoices) that an admin opens via a plain browser navigation, where no
 * Authorization header is sent. A link grants access to exactly one path
 * for FILE_LINK_TTL_MS. Set FILE_LINK_SECRET in production so links survive
 * restarts; without it a per-boot random secret is used (links die on
 * restart, which fails closed).
 */
const TTL_MS = 10 * 60 * 1000;
const secret = process.env.FILE_LINK_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.FILE_LINK_SECRET && process.env.NODE_ENV === 'production') {
  console.warn('[fileLinks] FILE_LINK_SECRET not set; signed file links will break on restart.');
}

function signature(pathname, exp) {
  return crypto.createHmac('sha256', secret).update(`${pathname}.${exp}`).digest('hex');
}

function signFilePath(pathname) {
  const exp = Date.now() + TTL_MS;
  return `${pathname}?exp=${exp}&sig=${signature(pathname, exp)}`;
}

function verifyFileLink(req) {
  const exp = Number(req.query.exp || 0);
  const sig = String(req.query.sig || '');
  if (!exp || exp < Date.now() || !sig) return false;
  const expected = signature(req.path === '/' ? req.originalUrl.split('?')[0] : `${req.baseUrl}${req.path}`, exp);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { signFilePath, verifyFileLink };
