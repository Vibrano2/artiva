/**
 * Service-worker cache rules (pure, unit-tested by scripts/check-pwa.mjs).
 *
 * Privacy contract:
 * - Only GET requests are ever cached.
 * - API responses are NEVER cached when the request carries an
 *   Authorization header, and only an explicit allowlist of public
 *   catalogue/profile GETs is cached at all (stale-while-revalidate).
 * - Auth, payment, chat, wallet, safety, admin and every other API path
 *   is network-only.
 */

const PUBLIC_API_PATTERNS = [
  /^\/api\/catalogue\/?$/,
  /^\/api\/catalogue\/[^/]+\/?$/, // service detail by slug (not inbox/preferences/jobs)
  /^\/api\/public\/artisans\/?$/,
  /^\/api\/public\/artisans\/[^/]+\/?$/,
  /^\/api\/public\/services\/[^/]+\/[^/]+\/?$/,
];

const PRIVATE_CATALOGUE_SEGMENTS = new Set(['inbox', 'preferences', 'jobs']);

export function isApiPath(pathname) {
  return pathname === '/api' || pathname.startsWith('/api/');
}

export function isCacheablePublicApi({ pathname, method, hasAuthorization }) {
  if (method !== 'GET') return false;
  if (hasAuthorization) return false;
  if (!isApiPath(pathname)) return false;
  const catalogueSegment = pathname.match(/^\/api\/catalogue\/([^/]+)\/?$/)?.[1];
  if (catalogueSegment && PRIVATE_CATALOGUE_SEGMENTS.has(catalogueSegment)) return false;
  if (pathname.startsWith('/api/public/me')) return false;
  return PUBLIC_API_PATTERNS.some((pattern) => pattern.test(pathname));
}

export function isStaticAssetPath(pathname) {
  return pathname.startsWith('/assets/')
    || pathname.startsWith('/icons/')
    || /\.(?:js|css|png|jpg|jpeg|gif|svg|webp|ico|woff2?|ttf)$/.test(pathname);
}
