/**
 * Validate the TWA config before a Bubblewrap build (docs/ANDROID_TWA.md).
 * Run: node android-twa/validate.mjs
 * Fails on structural problems; WARNS (does not fail) while the
 * assetlinks fingerprint is still the owner-to-fill placeholder, because
 * that is the correct state until the keystore / Play signing key exists.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const twa = JSON.parse(readFileSync(join(root, 'android-twa/twa-manifest.json'), 'utf8'));
const assetlinks = JSON.parse(
  readFileSync(join(root, 'public/.well-known/assetlinks.json'), 'utf8'),
);

assert.match(twa.packageId, /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/, 'packageId is a valid Android package name');
assert.equal(twa.host, 'myartiva.app');
assert.equal(twa.startUrl, '/');
assert.ok(twa.iconUrl.startsWith('https://myartiva.app/'), 'iconUrl on production origin');
assert.ok(twa.maskableIconUrl.startsWith('https://myartiva.app/'), 'maskableIconUrl on production origin');
assert.equal(twa.webManifestUrl, 'https://myartiva.app/manifest.webmanifest');
assert.ok(Number.isInteger(twa.appVersionCode) && twa.appVersionCode >= 1, 'appVersionCode >= 1');
assert.ok(!JSON.stringify(twa).includes('BEGIN'), 'no key material in twa-manifest');

// Icons the manifest points at must exist in public/ at declared sizes.
for (const [file, size] of [
  ['public/icons/pwa/icon-192.png', 192],
  ['public/icons/pwa/icon-512.png', 512],
  ['public/icons/pwa/maskable-512.png', 512],
]) {
  const buf = readFileSync(join(root, file));
  assert.equal(buf.readUInt32BE(16), size, `${file} width`);
  assert.equal(buf.readUInt32BE(20), size, `${file} height`);
}

// assetlinks: one statement delegating all URLs to the same package.
assert.ok(Array.isArray(assetlinks) && assetlinks.length === 1, 'one assetlinks statement');
const [statement] = assetlinks;
assert.deepEqual(statement.relation, ['delegate_permission/common.handle_all_urls']);
assert.equal(statement.target.namespace, 'android_app');
assert.equal(statement.target.package_name, twa.packageId, 'assetlinks package matches twa-manifest');
const fingerprints = statement.target.sha256_cert_fingerprints;
assert.ok(Array.isArray(fingerprints) && fingerprints.length >= 1, 'at least one fingerprint entry');
const fingerprintPattern = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
let placeholder = false;
for (const fp of fingerprints) {
  if (fp.startsWith('REPLACE_WITH_')) placeholder = true;
  else assert.match(fp, fingerprintPattern, 'fingerprint is colon-separated SHA-256 hex');
}

// Keystore must never be committed.
const gitignore = readFileSync(join(root, 'android-twa/.gitignore'), 'utf8');
assert.match(gitignore, /\*\.keystore/, 'keystore gitignored');
assert.ok(!existsSync(join(root, 'android-twa/android.keystore'))
  || gitignore.includes('*.keystore'), 'keystore present only as a local, ignored file');

console.log('TWA config OK: package, host, icons, assetlinks structure valid.');
if (placeholder) {
  console.log('WARNING: assetlinks fingerprint is still the placeholder.');
  console.log('The TWA will show the browser URL bar until the owner fills in the');
  console.log('real SHA-256 fingerprint (docs/ANDROID_TWA.md step 4) and deploys.');
}
