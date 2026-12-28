process.env.NODE_ENV = 'test';
process.env.FRONTEND_URL = 'https://artiva.example';

const { test, beforeEach, before, after } = require('node:test');
const express = require('express');
const assert = require('node:assert/strict');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const Catalogue = require('../src/services/catalogue');
const Materials = require('../src/services/materials');
const { publicArtisan, isListableArtisan, isSelectableArtisan } = require('../src/utils/helpers');

let db;

function seedDemoArtisan() {
  db.seed('artisanProfiles/demo-artisan-plumber', {
    name: 'Demo Artisan: Plumber', first_name: 'Demo', last_name: 'Artisan: Plumber',
    trade: 'Plumbers', isDemo: true, isVerified: true, verified: true,
    is_available: true, available: true, catalogueOptIn: true,
    reputation_score: 5, completed_jobs: 99, experience_years: 20,
    location: { area: 'Life Camp', city: 'Abuja' },
    serviceAreas: ['Life Camp'], publicSlug: 'demo-plumber',
  });
}

async function seedActiveService() {
  await Catalogue.seedExamples('admin1');
  const ref = fb.db.collection('catalogueServices').doc('leak-repair-visit');
  await ref.update({ active: true });
}

beforeEach(() => {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth({}), FieldValue: FakeFieldValue });
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada' });
});

test('demo artisan payload is labelled demo and never verified or rated', () => {
  const view = publicArtisan('demo-artisan-plumber', {
    name: 'Demo Artisan: Plumber', trade: 'Plumbers', isDemo: true,
    isVerified: true, reputation_score: 5, completed_jobs: 99, experience_years: 20,
  });
  assert.equal(view.is_demo, true);
  assert.equal(view.verified, false);
  assert.equal(view.is_verified, false);
  assert.equal(view.verification_status, 'demo');
  assert.equal(view.reputation_score, 0);
  assert.equal(view.completed_jobs, 0);
  assert.equal(view.experience_years, 0);
  assert.deepEqual(view.trust_badges, []);
});

test('catalogue booking auto-accepts demo artisan when no real artisan invited', async () => {
  seedDemoArtisan();
  await seedActiveService();
  const result = await Catalogue.bookService('leak-repair-visit', 'client1', {
    location: 'Life Camp (Abuja)', city: 'Abuja',
  });
  assert.equal(result.demo_auto_accepted, true);
  assert.equal(result.job.catalogue_status, 'accepted');
  assert.equal(result.job.artisan_id, 'demo-artisan-plumber');
  assert.equal(result.job.demo_artisan, true);
  assert.equal(result.job.demo_auto_accepted, true);
  assert.equal(result.demo_artisan.is_demo, true);
  assert.equal(result.demo_artisan.verified, false);
});

test('demo auto-accept never steals a booking a real artisan was invited to', async () => {
  seedDemoArtisan();
  db.seed('artisanProfiles/real1', {
    name: 'Real Plumber', first_name: 'Real', trade: 'Plumbers',
    isVerified: true, is_available: true, available: true, catalogueOptIn: true,
    location: { area: 'Life Camp', city: 'Abuja' }, serviceAreas: ['Life Camp'],
  });
  await seedActiveService();
  const result = await Catalogue.bookService('leak-repair-visit', 'client1', {
    location: 'Life Camp (Abuja)', city: 'Abuja',
  });
  assert.equal(result.demo_auto_accepted, false);
  assert.equal(result.job.catalogue_status, 'open');
  assert.equal(result.invited_count, 2);
});

test('client can build materials order only on a demo-artisan funded job', async () => {
  db.seed('materialSuppliers/demo-supplier-building', {
    name: 'DEMO Supplier: Building Materials', city: 'Abuja', areas: ['Life Camp'],
    active: true, isExample: true, isDemo: true,
    contact: { contactName: '', phone: '', email: '', address: '' },
  });
  db.seed('materialItems/cement-demo', {
    name: 'Cement (50kg bag)', category: 'Building', trade: 'Builders', unit: 'bag',
    priceKobo: 950000, supplierId: 'demo-supplier-building', stockStatus: 'unknown',
    active: true, isExample: true, isDemo: true, sortOrder: 10,
  });
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'demo-artisan-plumber', demoArtisan: true,
    status: 'matched', escrowStatus: 'HELD',
    location: 'Life Camp (Abuja)', location_details: 'Life Camp (Abuja)',
  });
  const order = await Materials.createOrder('client1', {
    job_id: 'job1',
    items: [{ item_id: 'cement-demo', quantity: 2 }],
  });
  assert.equal(order.demo_simulation, true);
  assert.equal(order.artisan_id, 'demo-artisan-plumber');
  assert.equal(order.lines[0].supplier_is_demo, true);
  assert.equal(order.total_kobo, 1900000);

  // Same client on a real-artisan job is still blocked.
  db.seed('jobs/job2', {
    clientId: 'client1', artisanId: 'real1', demoArtisan: false,
    status: 'matched', escrowStatus: 'HELD',
    location: 'Life Camp (Abuja)', location_details: 'Life Camp (Abuja)',
  });
  await assert.rejects(
    Materials.createOrder('client1', { job_id: 'job2', items: [{ item_id: 'cement-demo', quantity: 1 }] }),
    /Only the assigned artisan/,
  );
});

test('public artisan list includes demo, excludes unverified real artisans', () => {
  assert.equal(isListableArtisan({ isDemo: true, verified: false }), true);
  assert.equal(isListableArtisan({ is_demo: true, isVerified: false }), true);
  assert.equal(isListableArtisan({ isVerified: true }), true);
  assert.equal(isListableArtisan({ verified: true }), true);
  assert.equal(isListableArtisan({ isVerified: false, verified: false }), false);
  assert.equal(isListableArtisan({}), false);
});


// Select-artisan route: demo allowed for payment testing, unverified real blocked.
let server; let base;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code,
  }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function selectArtisan(jobId, artisanId) {
  const res = await fetch(`${base}/api/jobs/${jobId}/select-artisan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-client' },
    body: JSON.stringify({ artisan_id: artisanId }),
  });
  return { status: res.status, json: await res.json() };
}

test('client can select demo artisan for payment testing, job stamped demo', async () => {
  fb._setForTests({
    db, FieldValue: FakeFieldValue,
    auth: makeFakeAuth({ 'tok-client': { uid: 'client1', email: 'client@example.com' } }),
  });
  // Live demo shape: verified false.
  db.seed('artisanProfiles/demo-artisan-electrician', {
    name: 'Demo Artisan: Electrician', trade: 'Electricians',
    isDemo: true, isVerified: false, verified: false,
    is_available: true, available: true,
    location: { area: 'Life Camp', city: 'Abuja' },
  });
  db.seed('jobs/job-demo', {
    clientId: 'client1', trade: 'Electricians', status: 'open',
    escrowStatus: 'unfunded', budget: 25000, job_value: 25000,
  });
  const res = await selectArtisan('job-demo', 'demo-artisan-electrician');
  assert.equal(res.status, 200);
  assert.equal(res.json.data.is_demo, true);
  assert.equal(db.get('jobs/job-demo').artisanId, 'demo-artisan-electrician');
  assert.equal(db.get('jobs/job-demo').demoArtisan, true);
  assert.equal(db.get('jobs/job-demo').status, 'matched');
});

test('unverified real artisan select still blocked 409', async () => {
  fb._setForTests({
    db, FieldValue: FakeFieldValue,
    auth: makeFakeAuth({ 'tok-client': { uid: 'client1', email: 'client@example.com' } }),
  });
  db.seed('artisanProfiles/real-unverified', {
    name: 'Real Unverified', trade: 'Electricians',
    isVerified: false, verified: false, is_available: true, available: true,
  });
  db.seed('jobs/job-real', {
    clientId: 'client1', trade: 'Electricians', status: 'open',
    escrowStatus: 'unfunded', budget: 25000, job_value: 25000,
  });
  const res = await selectArtisan('job-real', 'real-unverified');
  assert.equal(res.status, 409);
  assert.equal(res.json.code, 'ARTISAN_NOT_VERIFIED');
  assert.equal(isSelectableArtisan({ isDemo: true, verified: false }), true);
  assert.equal(isSelectableArtisan({ verified: false }), false);
});
