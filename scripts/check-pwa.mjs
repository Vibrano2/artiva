/**
 * PWA checks: SW cache rules (never cache authorized/API/payment traffic),
 * manifest + icon validity, production-only registration, prompt update.
 * Run: npm run test:pwa   (after a build, also validates dist output)
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { isApiPath, isCacheablePublicApi, isStaticAssetPath } from '../src/pwa/cacheRules.js';

const pub = (pathname, extra = {}) => isCacheablePublicApi({
  pathname, method: 'GET', hasAuthorization: false, ...extra,
});

// Public catalogue/profile GETs: cacheable only without Authorization.
assert.equal(pub('/api/catalogue'), true);
assert.equal(pub('/api/catalogue/ac-servicing'), true);
assert.equal(pub('/api/public/artisans'), true);
assert.equal(pub('/api/public/artisans/adaeze-plumbing'), true);
assert.equal(pub('/api/public/services/plumbing/abuja'), true);
assert.equal(pub('/api/catalogue', { hasAuthorization: true }), false, 'authorized never cached');
assert.equal(pub('/api/catalogue', { method: 'POST' }), false, 'non-GET never cached');

// Private/auth/payment/admin API: never cacheable.
for (const path of [
  '/api/auth/me', '/api/payments/initialize', '/api/payments/verify/ref',
  '/api/jobs', '/api/chat/job1/messages', '/api/wallet/me', '/api/admin/ops',
  '/api/notifications/preferences', '/api/catalogue/inbox',
  '/api/catalogue/preferences', '/api/catalogue/jobs/job1/accept',
  '/api/public/me', '/api/safety/sos', '/api/disputes', '/api/favorites',
]) {
  assert.equal(pub(path), false, `${path} must never be cached`);
  assert.equal(isApiPath(path), true);
}
assert.equal(isStaticAssetPath('/assets/index-abc123.js'), true);
assert.equal(isStaticAssetPath('/icons/pwa/icon-192.png'), true);
assert.equal(isStaticAssetPath('/api/catalogue'), false);

// SW source contract
const sw = readFileSync('src/sw.js', 'utf8');
assert.match(sw, /__WB_MANIFEST/, 'precache manifest injected');
assert.match(sw, /request\.method !== 'GET'/, 'non-GET bypasses cache');
assert.match(sw, /isCacheablePublicApi/, 'API caching gated by cacheRules');
assert.match(sw, /offline\.html/, 'offline fallback present');
assert.match(sw, /SKIP_WAITING/, 'update only on explicit message');
assert.equal((sw.match(/skipWaiting/g) || []).length, 1, 'skipWaiting only in the message handler');

const register = readFileSync('src/pwa/registerServiceWorker.js', 'utf8');
assert.match(register, /import\.meta\.env\.PROD/, 'registration is production-only');
assert.match(register, /artiva:sw-update/, 'update prompt event dispatched');

const vite = readFileSync('vite.config.js', 'utf8');
assert.match(vite, /registerType: 'prompt'/, 'prompt update flow');
assert.match(vite, /display: 'standalone'/);
assert.match(vite, /start_url: '\/'/);
assert.match(vite, /maskable-512\.png/);

// Icons: real PNGs at declared sizes (IHDR width/height)
function pngSize(path) {
  const buf = readFileSync(path);
  assert.equal(buf.subarray(1, 4).toString(), 'PNG', `${path} is a PNG`);
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}
assert.deepEqual(pngSize('public/icons/pwa/icon-192.png'), [192, 192]);
assert.deepEqual(pngSize('public/icons/pwa/icon-512.png'), [512, 512]);
assert.deepEqual(pngSize('public/icons/pwa/maskable-512.png'), [512, 512]);
assert.deepEqual(pngSize('public/favicon/apple-touch-icon.png'), [180, 180]);
assert.ok(existsSync('public/offline.html'), 'offline page exists');

// Built output, when present
if (existsSync('dist/manifest.webmanifest')) {
  const manifest = JSON.parse(readFileSync('dist/manifest.webmanifest', 'utf8'));
  assert.equal(manifest.short_name, 'Artiva');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.ok(manifest.theme_color && manifest.background_color);
  const sizes = manifest.icons.map((i) => `${i.sizes}:${i.purpose || 'any'}`);
  assert.ok(sizes.includes('192x192:any'), '192 icon in manifest');
  assert.ok(sizes.includes('512x512:any'), '512 icon in manifest');
  assert.ok(sizes.includes('512x512:maskable'), 'maskable icon in manifest');
  assert.ok(existsSync('dist/sw.js'), 'dist sw.js built');
  assert.ok(existsSync('dist/offline.html'), 'dist offline.html built');
  // P3: dead multi-MB brand SVGs stay in repo, never ship in dist;
  // referenced logo.svg stays small (was 182KB embedded 512px raster).
  for (const dead of [
    'dist/logo/artiva-logo.svg', 'dist/logo/artiva-logo-white.svg',
    'dist/logo/artiva-logo-mark.svg', 'dist/logo/SVG', 'dist/favicon/favicon.svg',
  ]) {
    assert.equal(existsSync(dead), false, `${dead} must not ship`);
  }
  assert.ok(statSync('dist/logo.svg').size < 64 * 1024, 'dist logo.svg under 64KB');
  console.log('PWA OK: cache rules, icons, manifest + dist output valid');
} else {
  console.log('PWA OK: cache rules + icons valid (no dist build to validate)');
}
