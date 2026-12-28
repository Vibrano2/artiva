process.env.NODE_ENV = 'test';
process.env.ADMIN_UID = 'admin1';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');

const USERS = {
  'tok-pilot': { uid: 'pilot1', email: 'pilot@example.com', email_verified: true },
  'tok-admin': { uid: 'admin1', email: 'admin@example.com' },
  'tok-client': { uid: 'client1', email: 'client@example.com' },
};
let db; let server; let base;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/artisans', require('../src/routes/artisans'));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({ success: false, error: err.message, code: err.code }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  db.seed('users/client1', { uid: 'client1', role: 'client' });
});

async function call(method, path, token, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const pilotBody = {
  first_name: 'Pilot', last_name: 'Artisan', trade: 'Electricians',
  services: ['Ceiling fan installation'], experience_years: 3,
  location: 'Life Camp (Abuja)', phone: '+2348000000010',
  nin: '12345678901', ndpr_consent: true, registration_method: 'manual_pilot',
};

test('pilot registration without SMS lands pending and unverified; non-pilot still blocked', async () => {
  const blocked = await call('POST', '/api/artisans', 'tok-pilot', { ...pilotBody, registration_method: undefined });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.json.code, 'PHONE_VERIFICATION_REQUIRED');

  const ok = await call('POST', '/api/artisans', 'tok-pilot', pilotBody);
  assert.equal(ok.status, 201);
  const profile = db.get('artisanProfiles/pilot1');
  assert.equal(profile.registrationMethod, 'manual_pilot');
  assert.equal(profile.phoneVerification, 'manual_pending');
  assert.equal(profile.verificationStatus, 'pending');
  assert.equal(profile.isVerified, false);
  assert.equal(db.get('privateArtisans/pilot1').phone, '+2348000000010');
});

test('pilot approval requires attestation, no self-approval, audit recorded', async () => {
  await call('POST', '/api/artisans', 'tok-pilot', pilotBody);

  const noAttest = await call('POST', '/api/admin/verify/pilot1', 'tok-admin', {});
  assert.equal(noAttest.status, 400);
  assert.equal(noAttest.json.code, 'MANUAL_ATTESTATION_REQUIRED');
  assert.equal(db.get('artisanProfiles/pilot1').isVerified, false);

  db.seed('artisanProfiles/admin1', { uid: 'admin1', registrationMethod: 'manual_pilot', isVerified: false, verificationStatus: 'pending' });
  const self = await call('POST', '/api/admin/verify/admin1', 'tok-admin', {
    attestation: { method: 'manual_pilot', phone_checked: true, id_checked: true },
  });
  assert.equal(self.status, 403);
  assert.equal(self.json.code, 'SELF_APPROVAL_BLOCKED');

  const ok = await call('POST', '/api/admin/verify/pilot1', 'tok-admin', {
    attestation: { method: 'manual_pilot', phone_checked: true, id_checked: true },
  });
  assert.equal(ok.status, 200);
  const profile = db.get('artisanProfiles/pilot1');
  assert.equal(profile.isVerified, true);
  assert.equal(profile.verificationMethod, 'manual_pilot');
  assert.equal(profile.phoneVerification, 'manual_checked');
  assert.equal(profile.manualAttestation.approvedBy, 'admin1');
  const audits = [...db.store.entries()].filter(([k]) => k.startsWith('adminAuditLog/'));
  assert.ok(audits.some(([, v]) => v.action === 'artisan_verification_approved' && v.method === 'manual_pilot' && v.artisanUid === 'pilot1'));
});

test('unverified pilot artisan cannot be selected by a client', async () => {
  await call('POST', '/api/artisans', 'tok-pilot', pilotBody);
  db.seed('jobs/job1', {
    clientId: 'client1', status: 'open', escrowStatus: 'unfunded', budget: 8000,
    trade: 'Electricians', location: 'Life Camp (Abuja)',
  });
  const res = await call('POST', '/api/jobs/job1/select-artisan', 'tok-client', { artisan_id: 'pilot1' });
  assert.equal(res.status, 409);
  assert.equal(res.json.code, 'ARTISAN_NOT_VERIFIED');
});
