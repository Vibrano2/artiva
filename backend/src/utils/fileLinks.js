const crypto = require('crypto');

/**
 * Short-lived signed links for private files (ID documents, proforma
 * invoices) that an admin opens via a plain browser navigation, where no
 * Authorization header is sent. A link grants access to exactly one path
 * for FILE_LINK_TTL_MS. Set FILE_LINK_SECRET in production so links survive
 * restarts; without it a per-boot random secret is used (links die on
 * restart, which fails closed).
 */
const TTL_MS = 5 * 60 * 1000;
const secret = process.env.FILE_LINK_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.FILE_LINK_SECRET && process.env.NODE_ENV === 'production') {
  console.warn('[fileLinks] FILE_LINK_SECRET not set; signed file links will break on restart.');
}

function signature(pathname, exp) {
  return crypto.createHmac('sha256', secret).update(`${pathname}.${exp}`).digest('hex');
}

function signFilePath(pathname) {
  const iat = Date.now();
  const exp = iat + TTL_MS;
  return `${pathname}?exp=${exp}&iat=${iat}&sig=${signature(pathname, `${exp}.${iat}`)}`;
}

function verifyFileLink(req) {
  const exp = Number(req.query.exp || 0);
  const iat = Number(req.query.iat || 0);
  const sig = String(req.query.sig || '');
  if (!exp || exp < Date.now() || !sig) return false;
  // Emergency revocation: set FILE_LINK_REVOKED_BEFORE=<epoch ms> to kill
  // every link issued before that instant (leaked-link response).
  const revokedBefore = Number(process.env.FILE_LINK_REVOKED_BEFORE || 0);
  if (revokedBefore && (!iat || iat < revokedBefore)) return false;
  const pathname = req.path === '/' ? req.originalUrl.split('?')[0] : `${req.baseUrl}${req.path}`;
  const expected = iat ? signature(pathname, `${exp}.${iat}`) : signature(pathname, exp);
  if (iat && exp - iat > TTL_MS + 60000) return false;
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (ok) console.info(`[fileLinks] signed file access ${pathname} at ${new Date().toISOString()}`);
  return ok;
}

module.exports = { signFilePath, verifyFileLink };
