process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.FRONTEND_URL = 'https://artiva.example';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');

const USERS = {
  'tok-client': { uid: 'client1', phone_number: '+2348099999999' },
  'tok-client2': { uid: 'client2' },
  'tok-a1': { uid: 'a1' },
  'tok-a2': { uid: 'a2' },
};
let db; let server; let base;

function addArtisan(uid, extra = {}) {
  db.seed(`users/${uid}`, { uid, role: 'artisan', first_name: uid.toUpperCase() });
  db.seed(`artisanProfiles/${uid}`, {
    uid, name: `${uid.toUpperCase()} Artisan`, trade: 'Electricians',
    isVerified: true, is_available: true, available: true,
    reputation_score: 4.5, completed_jobs: 12, hourly_rate: 5000,
    location: { area: 'Life Camp', city: 'Abuja' }, ...extra,
  });
}
function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada', phone: '+2348099999999' });
  db.seed('users/client2', { uid: 'client2', role: 'client', first_name: 'Grace' });
  addArtisan('a1', { hourly_rate: 7000 });
  addArtisan('a2', { hourly_rate: 3000, name: 'Bala Wiring' });
  addArtisan('demo1', { isDemo: true, isVerified: false, hourly_rate: 1000 });
  addArtisan('unv1', { isVerified: false });
}
before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/auth', require('../src/routes/auth'));
  app.use('/api/clients', require('../src/routes/clients'));
  app.use('/api/artisans', require('../src/routes/artisans'));
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use('/api/jobs', require('../src/routes/quotes').jobQuotesRouter);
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
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
const fav = (artisanId) => db.seed(`favorites/client1_${artisanId}`, {
  clientId: 'client1', artisanId, createdAt: new Date(),
});

test('profile setup: names only, phone and role cannot be changed', async () => {
  seed();
  const r = await call('PATCH', '/api/auth/me/profile', 'tok-client', {
    first_name: 'Adaeze', last_name: 'Okafor', role: 'admin', phone: '+2348000000000',
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.user.first_name, 'Adaeze');
  assert.equal(r.json.user.role, 'client');
  assert.equal(db.get('users/client1').role, 'client');
  assert.equal(db.get('users/client1').phone, '+2348099999999');
  assert.equal((await call('PATCH', '/api/auth/me/profile', 'tok-client', { first_name: '' })).status, 400);
  assert.equal((await call('PATCH', '/api/auth/me/profile', null, { first_name: 'X' })).status, 401);
});

test('addresses: CRUD, default handling, ownership, validation', async () => {
  seed();
  const a = await call('POST', '/api/clients/me/addresses', 'tok-client', {
    label: 'Home', address: '12 Example Street', area: 'Life Camp', city: 'Abuja',
  });
  assert.equal(a.status, 201, JSON.stringify(a.json));
  assert.equal(a.json.data.address.is_default, true, 'first address becomes default');
  const b = await call('POST', '/api/clients/me/addresses', 'tok-client', {
    label: 'Office', address: '4 Work Road', area: 'Wuse', city: 'Abuja', is_default: true,
  });
  const list = await call('GET', '/api/clients/me/addresses', 'tok-client');
  assert.equal(list.json.count, 2);
  assert.equal(list.json.data.addresses[0].label, 'Office', 'default first');
  assert.equal(list.json.data.addresses.filter((x) => x.is_default).length, 1);
  // Another client cannot see, edit or delete it.
  assert.equal((await call('GET', '/api/clients/me/addresses', 'tok-client2')).json.count, 0);
  assert.equal((await call('PATCH', `/api/clients/me/addresses/${a.json.data.address.id}`, 'tok-client2', { label: 'X' })).status, 404);
  assert.equal((await call('DELETE', `/api/clients/me/addresses/${a.json.data.address.id}`, 'tok-client2')).status, 404);
  assert.equal((await call('POST', '/api/clients/me/addresses', 'tok-client', { address: 'x' })).status, 400);
  const upd = await call('PATCH', `/api/clients/me/addresses/${a.json.data.address.id}`, 'tok-client', { area: 'Gwarinpa' });
  assert.equal(upd.json.data.address.area, 'Gwarinpa');
  assert.equal(upd.json.data.address.address, '12 Example Street', 'partial edit keeps other fields');
  await call('DELETE', `/api/clients/me/addresses/${b.json.data.address.id}`, 'tok-client');
  const after2 = await call('GET', '/api/clients/me/addresses', 'tok-client');
  assert.equal(after2.json.data.addresses[0].is_default, true, 'default promoted after delete');
});

test('preferences and recently viewed are own-account only and honest', async () => {
  seed();
  const p = await call('PATCH', '/api/clients/me/preferences', 'tok-client', {
    preferred_trades: ['Plumbers', 'Plumbers', 'Electricians'], preferred_time: 'morning', access_notes: 'Gate code at arrival',
  });
  assert.deepEqual(p.json.data.preferences.preferred_trades, ['Plumbers', 'Electricians']);
  assert.equal((await call('PATCH', '/api/clients/me/preferences', 'tok-client', { preferred_time: 'midnight' })).status, 400);
  assert.equal((await call('GET', '/api/clients/me/preferences', 'tok-client2')).json.data.preferences.preferred_time, 'flexible');

  assert.equal((await call('POST', '/api/clients/me/recently-viewed', 'tok-client', { artisan_id: 'a1' })).status, 201);
  assert.equal((await call('POST', '/api/clients/me/recently-viewed', 'tok-client', { artisan_id: 'a2' })).status, 201);
  assert.equal((await call('POST', '/api/clients/me/recently-viewed', 'tok-client', { artisan_id: 'unv1' })).status, 404, 'unverified never listed');
  const recent = await call('GET', '/api/clients/me/recently-viewed', 'tok-client');
  assert.equal(recent.json.count, 2);
  assert.equal((await call('GET', '/api/clients/me/recently-viewed', 'tok-client2')).json.count, 0);
  await call('DELETE', '/api/clients/me/recently-viewed', 'tok-client');
  assert.equal((await call('GET', '/api/clients/me/recently-viewed', 'tok-client')).json.count, 0);
});

test('discovery: search, verified-only excludes DEMO, price sort with unpriced last', async () => {
  seed();
  addArtisan('a9', { hourly_rate: 0, name: 'No Rate' });
  const search = await call('GET', '/api/artisans?search=wiring', null);
  assert.deepEqual(search.json.data.artisans.map((x) => x.id), ['a2']);
  const verified = await call('GET', '/api/artisans?verified_only=true', null);
  assert.ok(!verified.json.data.artisans.some((x) => x.id === 'demo1'));
  const all = await call('GET', '/api/artisans', null);
  assert.ok(all.json.data.artisans.some((x) => x.id === 'demo1' && x.is_demo), 'DEMO labelled, not hidden');
  const price = await call('GET', '/api/artisans?sort=price_low&verified_only=true', null);
  assert.deepEqual(price.json.data.artisans.map((x) => x.id), ['a2', 'a1', 'a9']);
  assert.equal((await call('GET', '/api/artisans?sort=nearest', null)).status, 400, 'no fake distance sort');
});

test('request edit: owner only, recorded, budget blocked with active quotes, price locked after match', async () => {
  seed(); fav('a1');
  const created = await call('POST', '/api/jobs', 'tok-client', {
    trade_needed: 'Electricians', description: 'Rewire kitchen', budget: 20000,
    location: { city: 'Abuja', area: 'Life Camp' }, mode: 'quotes', quote_deadline_hours: 24,
    invite_artisan_ids: ['a1'],
  });
  const jobId = created.json.data.job.job_id;
  assert.equal((await call('PATCH', `/api/jobs/${jobId}`, 'tok-client2', { title: 'Hijack' })).status, 403);
  const edited = await call('PATCH', `/api/jobs/${jobId}`, 'tok-client', { description: 'Rewire kitchen and add sockets' });
  assert.equal(edited.status, 200);
  assert.deepEqual(edited.json.data.changed, ['description']);
  assert.equal(edited.json.data.job.edit_history.length, 1);
  await call('POST', `/api/jobs/${jobId}/quotes`, 'tok-a1', { price: 15000, message: 'Quality materials included.' });
  const budgetEdit = await call('PATCH', `/api/jobs/${jobId}`, 'tok-client', { budget: 30000 });
  assert.equal(budgetEdit.status, 409);
  assert.equal(budgetEdit.json.code, 'BUDGET_HAS_QUOTES');
});

test('quote revision discussion, revision history and accepted snapshot preserved', async () => {
  seed(); fav('a1'); fav('a2');
  const created = await call('POST', '/api/jobs', 'tok-client', {
    trade_needed: 'Electricians', description: 'Rewire kitchen', budget: 20000,
    location: { city: 'Abuja', area: 'Life Camp' }, mode: 'quotes', quote_deadline_hours: 24,
    invite_artisan_ids: ['a1', 'a2'],
  });
  const jobId = created.json.data.job.job_id;
  await call('POST', `/api/jobs/${jobId}/quotes`, 'tok-a1', { price: 18000, message: 'First offer with materials.' });
  assert.equal((await call('POST', `/api/jobs/${jobId}/quotes/${jobId}_a1/request-revision`, 'tok-client2', { note: 'Lower please' })).status, 403);
  assert.equal((await call('POST', `/api/jobs/${jobId}/quotes/${jobId}_a1/request-revision`, 'tok-client', { note: 'call me on 08031234567' })).status, 400, 'contact info blocked');
  const req = await call('POST', `/api/jobs/${jobId}/quotes/${jobId}_a1/request-revision`, 'tok-client', { note: 'Can you include the sockets?' });
  assert.equal(req.status, 200);
  assert.equal(req.json.data.quote.revision_requests.length, 1);
  const revised = await call('PATCH', `/api/jobs/${jobId}/quotes/mine`, 'tok-a1', { price: 17000, message: 'Sockets included now.' });
  assert.equal(revised.json.data.quote.revision_count, 2, 'edit appends a revision');
  assert.equal(revised.json.data.quote.revisions[0].price_kobo, 1800000, 'original preserved');
  const accepted = await call('POST', `/api/jobs/${jobId}/quotes/${jobId}_a1/accept`, 'tok-client');
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));
  const job = await call('GET', `/api/jobs/${jobId}`, 'tok-client');
  assert.equal(job.json.data.job.accepted_quote_snapshot.price_kobo, 1700000);
  assert.equal(job.json.data.job.accepted_quote_snapshot.revisions.length, 2);
  assert.equal(job.json.data.job.budget, 17000);
});

test('variations: propose, approve before payment adds a recorded line, held escrow fails closed', async () => {
  seed();
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'a1', trade: 'Electricians', title: 'Rewire',
    description: 'Kitchen', status: 'matched', budget: 17000, job_value: 17000,
    locked_job_value: 17000, escrowStatus: 'unfunded',
    acceptedQuoteSnapshot: { quote_id: 'q1', price_kobo: 1700000 },
    createdAt: new Date(),
  });
  assert.equal((await call('POST', '/api/jobs/job1/variations', 'tok-client', { title: 'X', description: 'Y', amount: 1000 })).status, 403, 'client cannot propose own extra charge');
  const proposed = await call('POST', '/api/jobs/job1/variations', 'tok-a1', {
    title: 'Extra sockets', description: 'Two more sockets', amount: 3000,
  });
  assert.equal(proposed.status, 201, JSON.stringify(proposed.json));
  const vid = proposed.json.data.variation.id;
  assert.equal(db.get('jobs/job1').budget, 17000, 'proposal alone changes nothing');
  assert.equal((await call('POST', `/api/jobs/job1/variations/${vid}/respond`, 'tok-a1', { accept: true })).status, 403);
  const approved = await call('POST', `/api/jobs/job1/variations/${vid}/respond`, 'tok-client', { accept: true });
  assert.equal(approved.json.data.variation.status, 'approved');
  assert.equal(db.get('jobs/job1').budget, 20000);
  assert.equal(db.get('jobs/job1').acceptedQuoteSnapshot.price_kobo, 1700000, 'accepted quote preserved');
  assert.equal(db.get('jobs/job1').approvedVariationsKobo, 300000);
  assert.equal((await call('POST', `/api/jobs/job1/variations/${vid}/respond`, 'tok-client', { accept: true })).status, 409, 'no double approval');

  // Held escrow: approval must fail closed, never silently raise held money.
  db.seed('jobs/job2', {
    clientId: 'client1', artisanId: 'a1', trade: 'Electricians', status: 'in_progress',
    budget: 20000, job_value: 20000, locked_job_value: 20000, escrowStatus: 'HELD', createdAt: new Date(),
  });
  const p2 = await call('POST', '/api/jobs/job2/variations', 'tok-a1', { title: 'More', description: 'Extra work', amount: 5000 });
  const blocked = await call('POST', `/api/jobs/job2/variations/${p2.json.data.variation.id}/respond`, 'tok-client', { accept: true });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.json.code, 'VARIATION_TOPUP_REQUIRED');
  assert.equal(db.get('jobs/job2').budget, 20000);
  const declined = await call('POST', `/api/jobs/job2/variations/${p2.json.data.variation.id}/respond`, 'tok-client', { accept: false });
  assert.equal(declined.json.data.variation.payment_status, 'not_charged');
});

test('completion PIN: client creates, artisan confirms, wrong PIN and roles blocked', async () => {
  seed();
  db.seed('jobs/job3', {
    clientId: 'client1', artisanId: 'a1', trade: 'Electricians', status: 'in_progress',
    budget: 20000, escrowStatus: 'HELD', paymentReference: 'pay1', createdAt: new Date(),
  });
  db.seed('payments/pay1', { jobId: 'job3', status: 'paid', escrowStatus: 'RELEASED', artisanNetLabor: 18000, commission: 2000 });
  assert.equal((await call('POST', '/api/jobs/job3/completion-pin', 'tok-a1')).status, 403);
  const made = await call('POST', '/api/jobs/job3/completion-pin', 'tok-client');
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const pin = made.json.data.pin;
  assert.match(pin, /^\d{6}$/);
  const view = await call('GET', '/api/jobs/job3', 'tok-client');
  assert.equal(view.json.data.job.completion_pin_active, true);
  assert.ok(!JSON.stringify(view.json).includes(pin), 'PIN never in job view');
  assert.equal((await call('POST', '/api/jobs/job3/completion-pin/confirm', 'tok-client', { pin })).status, 403);
  const wrong = pin === '111111' ? '222222' : '111111';
  assert.equal((await call('POST', '/api/jobs/job3/completion-pin/confirm', 'tok-a1', { pin: wrong })).status, 400);
  const ok = await call('POST', '/api/jobs/job3/completion-pin/confirm', 'tok-a1', { pin });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.data.alreadyReleased, true);
  assert.equal(db.get('jobs/job3').completionPinHash, null, 'PIN consumed');
});

test('report incomplete: client only, payment stays held, reason validated', async () => {
  seed();
  db.seed('jobs/job4', {
    clientId: 'client1', artisanId: 'a1', trade: 'Plumbers', status: 'in_progress',
    budget: 15000, escrowStatus: 'HELD', progressStatus: 'work_done', createdAt: new Date(),
  });
  assert.equal((await call('POST', '/api/jobs/job4/report-incomplete', 'tok-a1', { reason: 'partly_done' })).status, 403);
  assert.equal((await call('POST', '/api/jobs/job4/report-incomplete', 'tok-client', { reason: 'angry' })).status, 400);
  const r = await call('POST', '/api/jobs/job4/report-incomplete', 'tok-client', {
    reason: 'partly_done', detail: 'Bathroom tap still leaking',
  });
  assert.equal(r.status, 200);
  assert.equal(db.get('jobs/job4').escrowStatus, 'HELD', 'no release or refund');
  assert.equal(db.get('jobs/job4').incompleteReport.reason, 'partly_done');
  assert.equal(db.get('jobs/job4').status, 'in_progress');
});
