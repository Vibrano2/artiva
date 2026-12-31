process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'super1';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { publicArtisan } = require('../src/utils/helpers');
const { PaystackService } = require('../src/services/paystack');
const { EscrowService } = require('../src/services/escrow');
const { signFilePath, verifyFileLink } = require('../src/utils/fileLinks');

const USERS = {
  'tok-super': { uid: 'super1', email: 's@example.com', admin: true, adminRoles: ['super_admin'] },
  'tok-support': { uid: 'sup1', email: 'sup@example.com', admin: true, adminRoles: ['support'] },
  'tok-client': { uid: 'client1', email: 'c@example.com', email_verified: true },
  'tok-pilot': { uid: 'pilot1', email: 'p@example.com', email_verified: false },
};
let db; let server; let base;
function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  PaystackService.resolveAccount = async () => ({ account_number: '0123456789', account_name: 'Name' });
  db.seed('users/client1', { uid: 'client1', role: 'client' });
  db.seed('adminUsers/sup1', { uid: 'sup1', roles: ['support'], status: 'active' });
  db.seed('artisanProfiles/unverified1', { uid: 'unverified1', name: 'Un Verified', trade: 'Plumbers', isVerified: false, verified: false, verificationStatus: 'pending' });
  db.seed('privateArtisans/unverified1', { uid: 'unverified1', nin: '12345678901', phone: '+2348000000000' });
  db.seed('artisanProfiles/suspended1', { uid: 'suspended1', name: 'Sus Pended', trade: 'Plumbers', isVerified: true, verified: true, suspended: true, is_available: true });
  db.seed('artisanProfiles/demo1', { uid: 'demo1', name: 'Demo', trade: 'Plumbers', isDemo: true, verified: false, is_available: true });
}
before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/artisans', require('../src/routes/artisans'));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use('/api/payments', require('../src/routes/payments'));
  app.use('/api/favorites', require('../src/routes/favorites'));
  app.use('/api/admin/email-campaigns', require('../src/routes/emailCampaigns'));
  app.use((err, req, res, _n) => res.status(err.status || 500).json({ success: false, error: err.message, code: err.code }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
async function call(method, path, token, body) {
  const res = await fetch(`${base}${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

test('publicArtisan scrubs contact/location and drops internal scores', () => {
  const v = publicArtisan('a1', {
    name: 'A B', trade: 'Plumbers', tagline: 'Call 08031234567 or a@b.com fast',
    location: { area: 'Life Camp', city: 'Abuja', address: '12 Secret St', lat: 9.1 },
    priority_score: 99, no_response_flags: 3, isVerified: true,
  });
  assert.equal(v.priority_score, undefined);
  assert.equal(v.no_response_flags, undefined);
  assert.deepEqual(v.location, { area: 'Life Camp', city: 'Abuja' });
  assert.ok(!v.tagline.includes('0803') && !v.tagline.includes('@'));
});

test('unverified artisan hidden by direct ID/reviews/favorite; suspended hidden; demo visible', async () => {
  seed();
  assert.equal((await call('GET', '/api/artisans/unverified1')).status, 404);
  assert.equal((await call('GET', '/api/artisans/unverified1/reviews')).status, 404);
  assert.equal((await call('POST', '/api/favorites/unverified1', 'tok-client')).status, 404);
  assert.equal((await call('GET', '/api/artisans/suspended1')).status, 404);
  const list = await call('GET', '/api/artisans?available=true');
  const ids = list.json.data.artisans.map((a) => a.id);
  assert.ok(ids.includes('demo1') && !ids.includes('suspended1') && !ids.includes('unverified1'));
});

test('pilot registration requires verified email', async () => {
  seed();
  const r = await call('POST', '/api/artisans', 'tok-pilot', {
    first_name: 'P', last_name: 'Q', trade: 'Plumbers', registration_method: 'manual_pilot',
    phone: '08031234567', nin: '12345678901', ndpr_consent: true, location: { city: 'Lagos', area: 'Ikeja' },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.code, 'PILOT_EMAIL_NOT_VERIFIED');
});

test('NIN masked for support, full for superadmin; bank resolve signed-in wallet users; campaign send finance/super only', async () => {
  seed();
  const sup = await call('GET', '/api/admin/verification-queue', 'tok-support');
  const row = sup.json.data.artisans.find((a) => a.id === 'unverified1');
  assert.equal(row.verification.nin, '*******8901');
  const sup2 = await call('GET', '/api/admin/verification-queue', 'tok-super');
  assert.equal(sup2.json.data.artisans.find((a) => a.id === 'unverified1').verification.nin, '12345678901');
  const resolve = await call('POST', '/api/payments/resolve-account', 'tok-client', { account_number: '0123456789', bank_code: '001' });
  assert.equal(resolve.status, 200); // clients resolve withdrawal account name, rate-limited
  assert.equal((await call('POST', '/api/admin/email-campaigns/x/queue', 'tok-support', {})).status, 403);
});

test('demo checkout blocked in live mode, allowed gate in test mode; reference mismatch rejected', async () => {
  seed();
  db.seed('jobs/job1', { clientId: 'client1', artisanId: 'demo1', trade: 'Plumbing', budget: 10000, job_value: 10000, status: 'matched', escrowStatus: 'unfunded', demoArtisan: true });
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_unit_test_only';
  try {
    assert.equal(PaystackService.isLiveMode(), true);
    await assert.rejects(
      EscrowService.initializeEscrow({ jobId: 'job1', clientUid: 'client1', email: 'c@example.com' }),
      (e) => e.code === 'DEMO_PAYMENT_BLOCKED_LIVE',
    );
  } finally { process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only'; }
  assert.equal(PaystackService.isLiveMode(), false);
  await assert.rejects(
    EscrowService.markPaymentPaid('refX', { status: 'success', currency: 'NGN', amount: 100, reference: 'other' }),
    (e) => e.code === 'REFERENCE_MISMATCH',
  );
});

test('signed file link revocation cutoff kills older links', () => {
  const url = signFilePath('/api/admin/artisans/a1/id-document');
  const u = new URL(url, 'http://x');
  const req = { query: Object.fromEntries(u.searchParams), path: '/artisans/a1/id-document', baseUrl: '/api/admin', originalUrl: url };
  assert.equal(verifyFileLink(req), true);
  process.env.FILE_LINK_REVOKED_BEFORE = String(Date.now() + 1000);
  try { assert.equal(verifyFileLink(req), false); } finally { delete process.env.FILE_LINK_REVOKED_BEFORE; }
});

test('upload magic-byte sniff rejects text declared as png', async () => {
  seed();
  db.seed('artisanProfiles/client1', { uid: 'client1', name: 'C', trade: 'Plumbers', isVerified: true });
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('not a png at all')], { type: 'image/png' }), 'x.png');
  const res = await fetch(`${base}/api/artisans/client1/photo`, { method: 'POST', headers: { Authorization: 'Bearer tok-client' }, body: form });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'INVALID_FILE_CONTENT');
});
