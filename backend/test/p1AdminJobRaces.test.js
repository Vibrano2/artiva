process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'envsuper1';
process.env.FRONTEND_URL = 'https://artiva.example';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { PaystackService } = require('../src/services/paystack');
const { EscrowService } = require('../src/services/escrow');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-revoked': { uid: 'rev1', email: 'rev@example.com', admin: true, adminRoles: ['support', 'finance'] },
  'tok-demoted': { uid: 'dem1', email: 'dem@example.com', admin: true, adminRoles: ['support', 'finance'] },
  'tok-claimonly': { uid: 'claim1', email: 'claim@example.com', admin: true, adminRoles: ['super_admin'] },
  'tok-legacy': { uid: 'legacy1', email: 'legacy@example.com', admin: true },
};
let db; let server; let base; let refunds;

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  refunds = [];
  PaystackService.initializePayment = async (args) => ({
    authorization_url: 'https://checkout.paystack.com/fake', access_code: 'ac', reference: args.reference,
  });
  PaystackService.refundTransaction = async (args) => { refunds.push(args); return { status: true }; };
  db.seed('users/client1', { uid: 'client1', role: 'client', email: 'client@example.com' });
  db.seed('users/rev1', { uid: 'rev1', role: 'client', email: 'rev@example.com' });
  db.seed('users/dem1', { uid: 'dem1', role: 'admin', email: 'dem@example.com' });
  db.seed('users/claim1', { uid: 'claim1', role: 'client', email: 'claim@example.com' });
  db.seed('adminUsers/rev1', { uid: 'rev1', roles: [], status: 'revoked' });
  db.seed('adminUsers/dem1', { uid: 'dem1', roles: ['support'], status: 'active' });
  for (const uid of ['artisan1', 'artisan2']) {
    db.seed(`artisanProfiles/${uid}`, {
      uid, name: uid, trade: 'Electricians', isVerified: true, verified: true,
      available: true, is_available: true,
    });
  }
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'artisan1', artisan_id: 'artisan1',
    trade: 'Electricians', title: 'Fix wiring', budget: 10000, job_value: 10000,
    locked_job_value: 10000, status: 'matched', escrowStatus: 'unfunded',
    createdAt: new Date(),
  });
}
before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use('/api/auth', require('../src/routes/auth'));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use((err, req, res, _n) => res.status(err.status || 500)
    .json({ success: false, error: err.message, code: err.code, details: err.details }));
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
const initCheckout = () => EscrowService.initializeEscrow({
  jobId: 'job1', clientUid: 'client1', email: 'client@example.com',
});
const pay = (reference) => EscrowService.markPaymentPaid(reference, {
  status: 'success', amount: 1050000, currency: 'NGN', id: 42,
});

test('P1 revoked admin: stale claims grant nothing on requireAuth, profile or admin routes', async () => {
  seed();
  // Participant-bypass on an ordinary route must not use stale claims.
  assert.equal((await call('GET', '/api/jobs/job1', 'tok-revoked')).status, 403);
  const me = await call('GET', '/api/auth/me', 'tok-revoked');
  assert.equal(me.json.user.role, 'client');
  assert.deepEqual(me.json.user.admin_roles, []);
  const admin = await call('GET', '/api/admin/support', 'tok-revoked');
  assert.equal(admin.status, 403);
  assert.equal(admin.json.code, 'ADMIN_REVOKED');
});

test('P1 demoted admin: stored roles win over broader stale claims immediately', async () => {
  seed();
  const me = await call('GET', '/api/auth/me', 'tok-demoted');
  assert.equal(me.json.user.role, 'admin');
  assert.deepEqual(me.json.user.admin_roles, ['support']); // finance claim ignored
  assert.equal((await call('GET', '/api/admin/support', 'tok-demoted')).status, 200);
  assert.equal((await call('GET', '/api/admin/promos', 'tok-demoted')).status, 403); // finance section
});

test('P1 claim-only and legacy admin grant nothing without an adminUsers record', async () => {
  seed();
  for (const tok of ['tok-claimonly', 'tok-legacy']) {
    assert.equal((await call('GET', '/api/jobs/job1', tok)).status, 403, tok);
    assert.equal((await call('GET', '/api/admin/admins', tok)).status, 403, tok);
  }
  const me = await call('GET', '/api/auth/me', 'tok-claimonly');
  assert.equal(me.json.user.role, 'client');
  assert.deepEqual(me.json.user.admin_roles, []);
});

test('P1 artisan/price freeze at checkout init: select/reprice during pending 409s', async () => {
  seed();
  const init = await initCheckout();
  assert.equal(db.get('jobs/job1').escrowStatus, 'pending');
  assert.deepEqual(db.get('jobs/job1').paymentTermsFrozen, {
    artisanId: 'artisan1', jobValueKobo: 1000000, reference: init.reference,
  });
  const sel = await call('POST', '/api/jobs/job1/select-artisan', 'tok-client',
    { artisan_id: 'artisan2', agreed_price: 5000 });
  assert.equal(sel.status, 409);
  assert.equal(sel.json.code, 'JOB_LOCKED');
  assert.equal(db.get('jobs/job1').artisanId, 'artisan1');
  assert.equal(db.get('jobs/job1').locked_job_value, 10000);
  // Confirmation still funds exactly the frozen terms.
  const paid = await pay(init.reference);
  assert.equal(paid.escrowStatus, 'HELD');
  assert.equal(paid.artisanId, 'artisan1');
  assert.equal(db.get('jobs/job1').status, 'matched');
});

test('P1 concurrent select vs checkout init: exactly one terms set survives', async () => {
  seed();
  const [sel, init] = await Promise.allSettled([
    call('POST', '/api/jobs/job1/select-artisan', 'tok-client',
      { artisan_id: 'artisan2', agreed_price: 8000 }),
    initCheckout(),
  ]);
  const job = db.get('jobs/job1');
  if (init.status === 'fulfilled') {
    // Checkout claimed first (or select first and checkout froze new terms):
    // either way the payment terms must match the job exactly.
    const payment = db.get(`payments/${init.value.reference}`);
    assert.equal(payment.artisanId, job.artisanId);
    assert.equal(Math.round(payment.jobValue * 100), Math.round(job.locked_job_value * 100));
    const paid = await EscrowService.markPaymentPaid(init.value.reference, {
      status: 'success', amount: Math.round(payment.cashDueKobo), currency: 'NGN', id: 43,
    });
    assert.equal(paid.escrowStatus, 'HELD');
    assert.equal(db.get('jobs/job1').artisanId, payment.artisanId);
  } else {
    assert.equal(sel.status, 'fulfilled');
    assert.equal(job.artisanId, 'artisan2');
    assert.equal(job.locked_job_value, 8000);
  }
});

test('P1 cancel after payment confirmation: 409, escrow stays HELD, no paid-cancelled job', async () => {
  seed();
  const init = await initCheckout();
  await pay(init.reference);
  const cancel = await call('POST', '/api/jobs/job1/cancel', 'tok-client', { reason: 'changed mind' });
  assert.equal(cancel.status, 409);
  assert.equal(cancel.json.code, 'CANCEL_REQUIRES_REFUND_FLOW');
  assert.equal(db.get('jobs/job1').status, 'matched');
  assert.equal(db.get('jobs/job1').escrowStatus, 'HELD');
  assert.equal(refunds.length, 0);
});

test('P1 cancel before payment confirmation: checkout superseded, paid cash auto-refunded', async () => {
  seed();
  const init = await initCheckout();
  const cancel = await call('POST', '/api/jobs/job1/cancel', 'tok-client', { reason: 'changed mind' });
  assert.equal(cancel.status, 200);
  assert.equal(db.get('jobs/job1').status, 'cancelled');
  assert.equal(db.get(`payments/${init.reference}`).status, 'superseded');
  // Client had in fact paid Paystack before cancelling: webhook/verify
  // confirmation must not resurrect the job; cash is auto-refunded.
  const result = await pay(init.reference);
  assert.equal(result.reconciled, true);
  assert.equal(result.escrowStatus, 'REFUNDED');
  assert.equal(db.get('jobs/job1').status, 'cancelled');
  assert.notEqual(db.get('jobs/job1').escrowStatus, 'HELD');
  assert.equal(refunds.length, 1);
  assert.equal(refunds[0].amountInKobo, 1050000);
});

test('P1 concurrent cancel vs payment confirmation: exactly one wins, money never stranded', async () => {
  seed();
  const init = await initCheckout();
  const [cancel, paid] = await Promise.allSettled([
    call('POST', '/api/jobs/job1/cancel', 'tok-client', { reason: 'race' }),
    pay(init.reference),
  ]);
  const job = db.get('jobs/job1');
  const payment = db.get(`payments/${init.reference}`);
  if (job.status === 'cancelled') {
    assert.equal(cancel.status, 'fulfilled');
    assert.equal(cancel.value.status, 200);
    assert.notEqual(job.escrowStatus, 'HELD');
    assert.equal(payment.escrowStatus, 'REFUNDED'); // stranded cash refunded
    assert.equal(refunds.length, 1);
  } else {
    assert.equal(job.status, 'matched');
    assert.equal(job.escrowStatus, 'HELD');
    assert.equal(payment.escrowStatus, 'HELD');
    assert.equal(paid.status, 'fulfilled');
    assert.equal(cancel.value.status, 409);
    assert.equal(refunds.length, 0);
  }
  // Invariant in both orders: never cancelled with held escrow.
  assert.ok(!(job.status === 'cancelled' && job.escrowStatus === 'HELD'));
});
