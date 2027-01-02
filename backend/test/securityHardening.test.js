process.env.NODE_ENV = 'test';
process.env.ADMIN_MFA_PEPPER = 'unit-test-mfa-pepper-0123456789abcdef';
process.env.FILE_LINK_SECRET = 'unit-test-file-link-secret-0123456789';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const security = require('../src/middleware/security');
const { requireAuth, optionalAuth } = require('../src/middleware/auth');
const AdminMfa = require('../src/services/adminMfa');
const { validateSubscription } = require('../src/services/push');
const { scrubText, scrubMeta } = require('../src/utils/logger');
const { signFilePath, verifyFileLink } = require('../src/utils/fileLinks');
const { jobViewRedacted } = require('../src/utils/helpers');
const { validateConfig } = require('../src/config/env');
const { hashIp } = require('../src/utils/requestContext');

function seed(users = {}) {
  const db = new FakeDb();
  const auth = makeFakeAuth(users);
  fb._setForTests({ db, auth, FieldValue: FakeFieldValue });
  return { db, auth };
}
const runMw = (mw, req) => new Promise((resolve) => {
  mw(req, { on() {}, setHeader() {} }, (err) => resolve(err || null));
});
const reqFor = (token, method = 'GET', url = '/api/jobs') => ({
  method, originalUrl: url, path: url,
  headers: token ? { authorization: `Bearer ${token}` } : {},
});

test('hardening: revoked token rejected on ordinary route', async () => {
  seed({ 'tok-revoked': { uid: 'u1', revoked: true, auth_time: 1 } });
  const err = await runMw(requireAuth, reqFor('tok-revoked'));
  assert.equal(err.status, 401);
});

test('hardening: admin claim without MFA loses admin bypass, keeps participant access', async () => {
  const { db } = seed({ 'tok-admin': { uid: 'a1', email: 'a@example.com', admin: true, adminRoles: ['finance'], auth_time: 1767225600 } });
  db.seed('adminUsers/a1', { uid: 'a1', roles: ['finance'], status: 'active' });
  db.seed('users/a1', { uid: 'a1', role: 'client' });
  const req = reqFor('tok-admin', 'POST', '/api/jobs/j1/cancel');
  const err = await runMw(requireAuth, req);
  assert.equal(err, null);
  assert.equal(req.user.admin, false);
  assert.deepEqual(req.user.adminRoles, []);
  assert.equal(req.adminMfaRequired, true);
});

test('hardening: optionalAuth invalid presented token is 401, no token anonymous', async () => {
  seed({});
  assert.equal((await runMw(optionalAuth, reqFor('bad-token'))).status, 401);
  const req = reqFor(null);
  assert.equal(await runMw(optionalAuth, req), null);
  assert.ok(!req.user);
});

test('hardening: MFA sensitive classification defaults to step-up for admin mutations', () => {
  assert.equal(AdminMfa.isSensitivePath('/api/admin/wallet/grant'), true);
  assert.equal(AdminMfa.isSensitivePath('/api/auth/set-admin-claim'), true);
  assert.equal(AdminMfa.isSensitivePath('/api/disputes/d1/decide'), true);
  assert.equal(AdminMfa.isSensitivePath('/api/payments/refund'), true);
  assert.equal(AdminMfa.isSensitivePath('/api/admin/support/t1/reply'), false);
  assert.equal(AdminMfa.isSensitivePath('/api/admin/help/articles'), false);
});

test('hardening: dangerous keys rejected, dollar values allowed', async () => {
  const bad = { body: JSON.parse('{"a":{"__proto__":{"x":1}}}'), query: {} };
  assert.equal((await runMw(security.rejectDangerousKeys, bad)).code, 'INVALID_INPUT');
  const bad2 = { body: { price: { '$gt': 0 } }, query: {} };
  assert.equal((await runMw(security.rejectDangerousKeys, bad2)).code, 'INVALID_INPUT');
  const ok = { body: { note: 'costs $50', amount: 50 }, query: { q: '$x' } };
  assert.equal(await runMw(security.rejectDangerousKeys, ok), null);
});

test('hardening: request id sanitized', async () => {
  const headers = {};
  const req = { headers: { 'x-request-id': 'bad id with spaces and/slash' } };
  await runMw(security.requestId, req);
  assert.match(req.id, /^[0-9a-f-]{36}$/);
  const req2 = { headers: { 'x-request-id': 'valid-id-123' } };
  await runMw(security.requestId, req2);
  assert.equal(req2.id, 'valid-id-123');
  assert.equal(headers.x, undefined);
});

test('hardening: push endpoint allowlist blocks SSRF targets', () => {
  const keys = { p256dh: 'A'.repeat(88), auth: 'B'.repeat(24) };
  assert.ok(validateSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys }));
  assert.ok(validateSubscription({ endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/x', keys }));
  for (const endpoint of [
    'https://169.254.169.254/latest/meta-data',
    'https://localhost/admin',
    'https://evil.example.com/push',
    'https://fcm.googleapis.com:8443/x',
    'https://user:pass@fcm.googleapis.com/x',
    'http://fcm.googleapis.com/x',
  ]) {
    assert.throws(() => validateSubscription({ endpoint, keys }), /push endpoint/);
  }
});

test('hardening: logger scrubbing removes tokens and signed-link sig', () => {
  const fakeKey = 'sk_live_' + '1234567890abcdef';
  const out = scrubText(`GET /api/files/x?exp=1&sig=abc123 Bearer tok.en ${fakeKey}`);
  assert.doesNotMatch(out, /abc123|tok\.en|1234567890abcdef/);
  assert.deepEqual(scrubMeta({ token: 'x', nested: { password: 'y' }, ok: 'z' }),
    { token: '[redacted]', nested: { password: '[redacted]' }, ok: 'z' });
});

test('hardening: signed file links require iat and bounded TTL', () => {
  const signed = signFilePath('/api/admin/proforma/p1/invoice');
  const asReq = (url) => { const u = new URL(url, 'http://x'); return { path: u.pathname, baseUrl: '', originalUrl: url, query: Object.fromEntries(u.searchParams) }; };
  assert.equal(verifyFileLink(asReq(signed)), true);
  assert.equal(verifyFileLink(asReq(signed.replace(/&iat=\d+/, ''))), false);
  assert.equal(verifyFileLink(asReq(signed.replace(/sig=[a-f0-9]+/, 'sig=' + '0'.repeat(64)))), false);
});

test('hardening: redacted job view strips ids, exact location, payment, history', () => {
  const view = jobViewRedacted('j1', {
    clientId: 'c1', artisanId: 'a1', trade: 'plumber', title: 'Fix',
    location_details: { area: 'Life Camp', city: 'Abuja', address: '12 Secret Street' },
    paymentReference: 'ref123', editHistory: [{ x: 1 }], variationHistory: [{ y: 2 }],
    photoUploads: [{ path: 'uploads/job-photos/0123456789abcdef.jpg', photo_id: 'p1' }],
  });
  assert.equal(view.client_id, null);
  assert.equal(view.payment_reference, null);
  assert.deepEqual(view.location, { area: 'Life Camp', city: 'Abuja', state: null });
  assert.deepEqual(view.edit_history, []);
  assert.deepEqual(view.photos, []);
});

test('hardening: production config validation fails closed', () => {
  const saved = { ...process.env };
  try {
    process.env.NODE_ENV = 'production';
    process.env.PAYSTACK_SECRET_KEY = 'sk_live_' + 'a'.repeat(24);
    delete process.env.FIREBASE_WEB_API_KEY;
    assert.throws(() => validateConfig(), /FIREBASE_WEB_API_KEY/);
    process.env.NODE_ENV = 'development';
    assert.throws(() => validateConfig(), /NODE_ENV is not production/);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});

test('hardening: ip hash is keyed, never plain sha256', () => {
  const crypto = require('crypto');
  const plain = crypto.createHash('sha256').update('artiva-ip:1.2.3.4').digest('hex');
  assert.notEqual(hashIp('1.2.3.4'), plain);
  assert.equal(hashIp(''), null);
});

test('hardening: search, cron and promo limiters exported', () => {
  assert.equal(typeof security.searchLimiter, 'function');
  assert.equal(typeof security.cronLimiter, 'function');
  assert.equal(typeof security.promoLimiter, 'function');
});
