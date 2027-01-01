process.env.NODE_ENV = 'test';
process.env.ADMIN_UID = 'admin1';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.REFERRAL_REWARD_KOBO = '100000';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { PaystackService } = require('../src/services/paystack');
const Batch11 = require('../src/services/batch11');

const USERS = {
  'tok-client': { uid: 'client1' }, 'tok-a1': { uid: 'a1' }, 'tok-other': { uid: 'other1' },
};
let db; let server; let base;
const paystackCalls = [];
PaystackService.initializePayment = async (args) => {
  paystackCalls.push(args);
  return { authorization_url: `https://checkout.paystack.test/${args.reference}`, access_code: 'ac_test' };
};
PaystackService.verifyTransaction = async (reference) => ({
  status: 'success', reference, currency: 'NGN', amount: 500000, id: 4242,
});

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  db.seed('users/client1', { uid: 'client1', role: 'client', email: 'client@example.com' });
  db.seed('users/other1', { uid: 'other1', role: 'client', email: 'other@example.com' });
  db.seed('users/invited1', {
    uid: 'invited1', referredByUid: 'client1', referredAt: new Date(),
    referralQualifiedAt: new Date(), referralRewardKobo: 100000, referralRewardStatus: 'credited',
    email: 'secret@example.com', phone_number: '+2348000000099',
  });
  db.seed('artisanProfiles/a1', {
    uid: 'a1', name: 'A1 Plumber', trade: 'Plumbers', isVerified: true,
    location: { city: 'Abuja', area: 'Life Camp' },
  });
  db.seed('jobs/j1', {
    clientId: 'client1', artisanId: 'a1', trade: 'Plumbers', title: 'Leak',
    status: 'in_progress', escrowStatus: 'HELD', budget: 20000, locked_job_value: 20000,
    paymentReference: 'pay1', createdAt: new Date(),
  });
  db.seed('payments/pay1', {
    jobId: 'j1', clientId: 'client1', artisanId: 'a1', status: 'paid',
    escrowStatus: 'HELD', amount: 20700, commissionPercent: 10,
  });
  db.seed('jobVariations/var1', {
    jobId: 'j1', clientId: 'client1', artisanId: 'a1', title: 'Extra sockets',
    description: 'Two more sockets', amountKobo: 500000, status: 'pending',
    paymentStatus: 'awaiting_topup', createdAt: new Date(),
  });
}
before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use('/api/enquiries', require('../src/routes/enquiries'));
  app.use('/api/referrals', require('../src/routes/referrals'));
  app.use('/api/payments', require('../src/routes/payments'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({ success: false, error: err.message, code: err.code }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
async function call(method, p, token, body) {
  const res = await fetch(`${base}${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

let topupRef;
test('top-up initialize is separate, idempotent, owner only', async () => {
  const denied = await call('POST', '/api/jobs/j1/variations/var1/topup', 'tok-other', {});
  assert.equal(denied.status, 403);
  const r = await call('POST', '/api/jobs/j1/variations/var1/topup', 'tok-client', {});
  assert.equal(r.status, 201);
  const topup = r.json.data.topup;
  topupRef = topup.reference;
  assert.ok(topupRef.startsWith('artiva_topup_'));
  assert.equal(topup.amount_kobo, 500000);
  assert.equal(topup.commission_kobo, 50000);
  assert.equal(topup.artisan_share_kobo, 450000);
  assert.ok(topup.authorization_url.includes(topupRef));
  const again = await call('POST', '/api/jobs/j1/variations/var1/topup', 'tok-client', {});
  assert.equal(again.json.data.topup.reference, topupRef);
  assert.equal(again.json.data.topup.reused, true);
  // Nothing approved yet, held main payment untouched.
  const job = (await db.collection('jobs').doc('j1').get()).data();
  assert.equal(job.budget, 20000);
  assert.equal(job.topupHeldKobo || 0, 0);
  const variation = (await db.collection('jobVariations').doc('var1').get()).data();
  assert.equal(variation.status, 'pending');
});

test('top-up confirm needs exact backend amount, approves once', async () => {
  await assert.rejects(
    Batch11.confirmVariationTopup(topupRef, { status: 'success', reference: topupRef, currency: 'NGN', amount: 499999 }),
    (e) => e.code === 'AMOUNT_MISMATCH',
  );
  const v = await call('GET', `/api/payments/verify/${topupRef}`, 'tok-client');
  assert.equal(v.status, 200);
  assert.equal(v.json.data.status, 'success');
  assert.equal(v.json.data.topup.status, 'paid');
  assert.equal(v.json.data.topup.escrow_status, 'HELD');
  const job = (await db.collection('jobs').doc('j1').get()).data();
  assert.equal(job.budget, 20000); // locked value never silently raised
  assert.equal(job.topupHeldKobo, 500000);
  assert.equal(job.approvedVariationsKobo, 500000);
  const variation = (await db.collection('jobVariations').doc('var1').get()).data();
  assert.equal(variation.status, 'approved');
  assert.equal(variation.paymentStatus, 'topup_held');
  const main = (await db.collection('payments').doc('pay1').get()).data();
  assert.equal(main.amount, 20700);
  // Replay is idempotent, no double count.
  const replay = await Batch11.confirmVariationTopup(topupRef, { status: 'success', reference: topupRef, currency: 'NGN', amount: 500000 });
  assert.equal(replay.already_paid, true);
  const job2 = (await db.collection('jobs').doc('j1').get()).data();
  assert.equal(job2.topupHeldKobo, 500000);
  const list = await call('GET', '/api/jobs/j1/topups', 'tok-a1');
  assert.equal(list.json.data.topups.length, 1);
  const denied = await call('GET', '/api/jobs/j1/topups', 'tok-other');
  assert.equal(denied.status, 403);
});

test('enquiry chat blocks contact details, artisan replies, close works', async () => {
  const bad = await call('POST', '/api/enquiries/a1/messages', 'tok-client', { text: 'Call me on 08031234567' });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.code, 'CONTACT_DETAILS_BLOCKED');
  const ok = await call('POST', '/api/enquiries/a1/messages', 'tok-client', { text: 'Can you fix a leaking tap this week?' });
  assert.equal(ok.status, 201);
  const id = ok.json.data.enquiry.id;
  const reply = await call('POST', `/api/enquiries/thread/${id}/messages`, 'tok-a1', { text: 'Yes, post a job and I will quote.' });
  assert.equal(reply.status, 201);
  const thread = await call('GET', `/api/enquiries/thread/${id}`, 'tok-client');
  assert.equal(thread.json.data.enquiry.messages.length, 2);
  const denied = await call('GET', `/api/enquiries/thread/${id}`, 'tok-other');
  assert.equal(denied.status, 403);
  const closed = await call('POST', `/api/enquiries/thread/${id}/close`, 'tok-a1', {});
  assert.equal(closed.json.data.enquiry.status, 'closed');
  const after = await call('POST', '/api/enquiries/a1/messages', 'tok-client', { text: 'Hello again' });
  assert.equal(after.status, 409);
});

test('referral detail shows real reward, no invited PII', async () => {
  const r = await call('GET', '/api/referrals/me/detail', 'tok-client');
  assert.equal(r.status, 200);
  const referral = r.json.data.referral;
  assert.equal(referral.reward.kobo, 100000);
  assert.equal(referral.credited_kobo, 100000);
  assert.equal(referral.invites[0].status, 'qualified');
  const raw = JSON.stringify(r.json);
  assert.ok(!raw.includes('secret@example.com'));
  assert.ok(!raw.includes('8000000099'));
});
