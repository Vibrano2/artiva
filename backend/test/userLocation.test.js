process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const authRouter = require('../src/routes/auth');

const USERS = {
  'tok-new': { uid: 'newclient', email: 'new@example.com' },
  'tok-lagos': { uid: 'lagosclient', email: 'lagos@example.com' },
  'tok-client': { uid: 'client1', email: 'client@example.com' },
};

let db; let server; let base;

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada' });
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code,
  }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(method, path, token, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

test('signup without location stamps no city or area (never Life Camp Abuja)', async () => {
  seed();
  const res = await call('POST', '/api/auth/register/client', 'tok-new', {
    first_name: 'New', last_name: 'Client',
  });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  assert.equal(res.json.user.location, null);
  assert.equal(db.get('users/newclient').location, undefined);
});

test('signup with user-selected location stores exactly that', async () => {
  seed();
  const res = await call('POST', '/api/auth/register/client', 'tok-lagos', {
    first_name: 'Lagos', last_name: 'Client',
    location: { city: 'Lagos', area: 'Ikeja' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  assert.deepEqual(res.json.user.location, { city: 'Lagos', area: 'Ikeja', source: 'user_selected' });
  assert.equal(db.get('users/lagosclient').location.city, 'Lagos');
});

test('area without city is rejected; normalize never invents a city', async () => {
  seed();
  const res = await call('POST', '/api/auth/register/client', 'tok-new', {
    first_name: 'New', last_name: 'Client', location: { area: 'Life Camp' },
  });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'LOCATION_CITY_REQUIRED');
  assert.equal(authRouter.normalizeUserLocation(null), null);
  assert.equal(authRouter.normalizeUserLocation({ city: '', area: '' }), null);
});

test('PATCH /me/location sets and clears own location', async () => {
  seed();
  const set = await call('PATCH', '/api/auth/me/location', 'tok-client', {
    location: { city: 'Enugu', area: 'Independence Layout' },
  });
  assert.equal(set.status, 200, JSON.stringify(set.json));
  assert.equal(set.json.user.location.city, 'Enugu');
  const cleared = await call('PATCH', '/api/auth/me/location', 'tok-client', { location: null });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.json.user.location, null);
});

test('posting a job without a location is rejected, not defaulted', async () => {
  seed();
  const res = await call('POST', '/api/jobs', 'tok-client', {
    trade_needed: 'Plumbers', description: 'Fix the leaking tap', budget: 15000,
  });
  assert.equal(res.status, 400, JSON.stringify(res.json));
  assert.equal(res.json.code, 'LOCATION_REQUIRED');
  const ok = await call('POST', '/api/jobs', 'tok-client', {
    trade_needed: 'Plumbers', description: 'Fix the leaking tap', budget: 15000,
    location: { city: 'Lagos', area: 'Ikeja' },
  });
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  assert.equal(ok.json.data.job.location.city, 'Lagos');
});

test('register/client requires a name of at least 3 characters', async () => {
  seed();
  const missing = await call('POST', '/api/auth/register/client', 'tok-new', {});
  assert.equal(missing.status, 400);
  assert.equal(missing.json.code, 'NAME_REQUIRED');
  const short = await call('POST', '/api/auth/register/client', 'tok-new', { first_name: 'Al' });
  assert.equal(short.status, 400);
  assert.equal(short.json.code, 'NAME_REQUIRED');
  const full = await call('POST', '/api/auth/register/client', 'tok-new', { full_name: 'Adaeze Okafor' });
  assert.equal(full.status, 201, JSON.stringify(full.json));
  assert.equal(db.get('users/newclient').first_name, 'Adaeze');
  assert.equal(db.get('users/newclient').last_name, 'Okafor');
});

test('register/client never overwrites a returning user saved name', async () => {
  seed();
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada', last_name: 'Bello' });
  const res = await call('POST', '/api/auth/register/client', 'tok-client', {
    first_name: 'Different', last_name: 'Person',
  });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(db.get('users/client1').first_name, 'Ada');
  assert.equal(db.get('users/client1').last_name, 'Bello');
});
