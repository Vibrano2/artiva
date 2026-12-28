process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.CRON_SECRET = 'test-cron-secret';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { PaystackService } = require('../src/services/paystack');
const { CronService } = require('../src/services/cron');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-client2': { uid: 'client2', email: 'other@example.com' },
  'tok-artisan': { uid: 'artisan1', phone_number: '+2348000000001' },
  'tok-admin': { uid: 'admin1', email: 'admin@example.com' },
};

let db; let transfers; let refunds; let server; let base;

function stubPaystack() {
  transfers = []; refunds = [];
  PaystackService.initiateTransfer = async (args) => {
    transfers.push(args);
    return { status: 'success', transfer_code: `TRF_${transfers.length}` };
  };
  PaystackService.refundTransaction = async (args) => { refunds.push(args); return { status: true }; };
  PaystackService.resolveAccount = async ({ accountNumber }) => ({ account_number: accountNumber, account_name: 'Resolved Name' });
  PaystackService.createTransferRecipient = async () => ({ recipient_code: 'RCP_fake' });
}

function seedBase() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  stubPaystack();
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada' });
  db.seed('users/artisan1', { uid: 'artisan1', role: 'artisan' });
  db.seed('artisanProfiles/artisan1', {
    uid: 'artisan1', first_name: 'Bola', trade: 'Electricians', isVerified: true, verified: true,
  });
  db.seed('privateArtisans/artisan1', {
    uid: 'artisan1', phone: '+2348000000001',
    bankDetails: { accountNumber: '0123456789', bankCode: '001', recipientCode: 'RCP_secret' },
  });
  // Job value ₦10,000, paid ₦10,500 (incl ₦500 fee), commission ₦1,000,
  // artisanLabor ₦9,000. With ₦2,000 proforma disbursed: distributable ₦7,000.
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electrical',
    description: 'Fix wiring', budget: 10000, locked_job_value: 10000,
    status: 'in_progress', escrowStatus: 'HELD', paymentReference: 'ref1',
    noResponseDeadline: new Date(Date.now() - 3600e3),
  });
  db.seed('payments/ref1', {
    reference: 'ref1', jobId: 'job1', clientId: 'client1', artisanId: 'artisan1',
    jobValue: 10000, platformFee: 500, commission: 1000, artisanLabor: 9000,
    amount: 10500, currency: 'NGN', status: 'paid', escrowStatus: 'HELD',
    proformaDisbursedTotal: 2000,
  });
}

before(async () => {
  seedBase();
  const app = express();
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use('/api/payments', require('../src/routes/payments'));
  app.use('/api/proforma', require('../src/routes/proforma'));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use('/api/disputes', require('../src/routes/disputes'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({ success: false, error: err.message, code: err.code }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function openDispute(token = 'tok-client') {
  const res = await call('POST', '/api/disputes', {
    token,
    body: { job_id: 'job1', reason_category: 'work_quality', description: 'The wiring was left unfinished and unsafe.' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  return res.json.data.dispute;
}

test('open: participant on HELD job only; duplicate open 409; counterparty notified', async () => {
  seedBase();
  const stranger = await call('POST', '/api/disputes', {
    token: 'tok-client2',
    body: { job_id: 'job1', reason_category: 'other', description: 'Not my job at all, honestly.' },
  });
  assert.equal(stranger.status, 403);

  const dispute = await openDispute();
  assert.equal(dispute.status, 'open');
  assert.equal(dispute.money.distributable, 7000);
  assert.equal(dispute.money.maxRefund, 8500);
  assert.equal(db.get('jobs/job1').openDisputeId, dispute.id);

  const dup = await call('POST', '/api/disputes', {
    token: 'tok-artisan',
    body: { job_id: 'job1', reason_category: 'other', description: 'Second dispute attempt here.' },
  });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.code, 'DISPUTE_ALREADY_OPEN');

  const notifications = [...db.store.entries()]
    .filter(([p, d]) => p.startsWith('notifications/') && d.type === 'dispute_opened');
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0][1].recipient_uid, 'artisan1');

  // Not held -> cannot open.
  seedBase();
  db.seed('payments/ref1', { ...db.get('payments/ref1'), escrowStatus: 'RELEASED' });
  const notHeld = await call('POST', '/api/disputes', {
    token: 'tok-client',
    body: { job_id: 'job1', reason_category: 'other', description: 'Too late to dispute this.' },
  });
  assert.equal(notHeld.status, 409);
});

test('freeze: release, refund, proforma approval, completion and cron all blocked', async () => {
  seedBase();
  await openDispute();
  db.seed('proformas/pro1', {
    jobId: 'job1', artisanId: 'artisan1', supplier_name: 'Supplier', total_amount: 500,
    status: 'pending', payoutStatus: 'pending',
  });

  const release = await call('POST', '/api/payments/release', { token: 'tok-client', body: { job_id: 'job1' } });
  assert.equal(release.status, 409);
  assert.equal(release.json.code, 'DISPUTE_FROZEN');

  const refund = await call('POST', '/api/payments/refund', { token: 'tok-admin', body: { job_id: 'job1' } });
  assert.equal(refund.status, 409);
  assert.equal(refund.json.code, 'DISPUTE_FROZEN');

  const approve = await call('POST', '/api/admin/proforma/pro1/approve', {
    token: 'tok-admin', body: { supplier_recipient_code: 'RCP_supplier' },
  });
  assert.equal(approve.status, 409);
  assert.equal(approve.json.code, 'DISPUTE_FROZEN');

  const complete = await call('POST', '/api/jobs/job1/complete', { token: 'tok-client', body: { rating: 5 } });
  assert.equal(complete.status, 409);
  assert.equal(complete.json.code, 'DISPUTE_FROZEN');

  const cron = await CronService.checkNoResponseTimers();
  assert.equal(cron.processed, 0);
  assert.equal(db.get('payments/ref1').escrowStatus, 'HELD');
  assert.equal(transfers.length, 0);
  assert.equal(refunds.length, 0);
});

test('split: exact kobo math, bounds, double-decide never double-pays', async () => {
  seedBase();
  const dispute = await openDispute();

  const tooMuch = await call('POST', `/api/disputes/${dispute.id}/decide`, {
    token: 'tok-admin', body: { outcome: 'split', reason: 'x', artisan_amount: 7000.01 },
  });
  assert.equal(tooMuch.status, 400);
  const both = await call('POST', `/api/disputes/${dispute.id}/decide`, {
    token: 'tok-admin', body: { outcome: 'split', reason: 'x', artisan_amount: 100, artisan_percent: 10 },
  });
  assert.equal(both.status, 400);
  const noReason = await call('POST', `/api/disputes/${dispute.id}/decide`, {
    token: 'tok-admin', body: { outcome: 'split', artisan_percent: 30 },
  });
  assert.equal(noReason.status, 400);
  const nonAdmin = await call('POST', `/api/disputes/${dispute.id}/decide`, {
    token: 'tok-client', body: { outcome: 'split', reason: 'x', artisan_percent: 30 },
  });
  assert.equal(nonAdmin.status, 403);

  // 30% of distributable ₦7,000 = ₦2,100 artisan / ₦4,900 client.
  const decided = await call('POST', `/api/disputes/${dispute.id}/decide`, {
    token: 'tok-admin', body: { outcome: 'split', reason: 'Partial work done', artisan_percent: 30 },
  });
  assert.equal(decided.status, 200, JSON.stringify(decided.json));
  assert.equal(decided.json.data.dispute.status, 'resolved_split');
  assert.equal(decided.json.data.dispute.decision.artisanAmountKobo, 210000);
  assert.equal(decided.json.data.dispute.decision.clientAmountKobo, 490000);
  assert.equal(transfers.length, 1);
  assert.equal(transfers[0].amountInKobo, 210000);
  assert.equal(transfers[0].reference, `dispute_${dispute.id}_release`);
  assert.equal(refunds.length, 1);
  assert.equal(refunds[0].amountInKobo, 490000);
  assert.equal(db.get('payments/ref1').escrowStatus, 'SPLIT_SETTLED');
  assert.equal(db.get('jobs/job1').openDisputeId, undefined);

  const again = await call('POST', `/api/disputes/${dispute.id}/decide`, {
    token: 'tok-admin', body: { outcome: 'split', reason: 'again', artisan_percent: 30 },
  });
  assert.equal(again.status, 200);
  assert.equal(transfers.length, 1);
  assert.equal(refunds.length, 1);
});

test('provider failure: pending_execution, outcome locked, retry pays once', async () => {
  seedBase();
  const dispute = await openDispute();
  let attempts = 0;
  PaystackService.initiateTransfer = async (args) => {
    attempts++;
    if (attempts === 1) throw new Error('transfer rail down');
    transfers.push(args);
    return { status: 'success', transfer_code: 'TRF_retry' };
  };

  const failed = await call('POST', `/api/disputes/${dispute.id}/decide`, {
    token: 'tok-admin', body: { outcome: 'release', reason: 'Work verified done' },
  });
  assert.equal(failed.status, 502);
  assert.equal(db.get(`disputes/${dispute.id}`).status, 'pending_execution');
  assert.equal(db.get('jobs/job1').openDisputeId, dispute.id); // still frozen

  const changed = await call('POST', `/api/disputes/${dispute.id}/decide`, {
    token: 'tok-admin', body: { outcome: 'refund', reason: 'changed my mind' },
  });
  assert.equal(changed.status, 409);
  assert.equal(changed.json.code, 'DECISION_LOCKED');

  const retried = await call('POST', `/api/disputes/${dispute.id}/decide`, {
    token: 'tok-admin', body: { outcome: 'release', reason: 'Work verified done' },
  });
  assert.equal(retried.status, 200);
  assert.equal(retried.json.data.dispute.status, 'resolved_release');
  assert.equal(transfers.length, 1);
  assert.equal(transfers[0].amountInKobo, 700000); // distributable
  assert.equal(refunds.length, 0);
  assert.equal(db.get('payments/ref1').escrowStatus, 'RELEASED');
});

test('refund decision returns total minus disbursed; no artisan transfer', async () => {
  seedBase();
  const dispute = await openDispute('tok-artisan');
  const decided = await call('POST', `/api/disputes/${dispute.id}/decide`, {
    token: 'tok-admin', body: { outcome: 'refund', reason: 'Artisan never showed' },
  });
  assert.equal(decided.status, 200);
  assert.equal(decided.json.data.dispute.decision.clientAmount, 8500);
  assert.equal(transfers.length, 0);
  assert.equal(refunds.length, 1);
  assert.equal(refunds[0].amountInKobo, 850000);
  assert.equal(db.get('payments/ref1').escrowStatus, 'REFUNDED');
  assert.equal(db.get('jobs/job1').status, 'refunded');
});

test('reject and withdraw unfreeze without moving money; deadline restarted', async () => {
  seedBase();
  const dispute = await openDispute();
  const reviewed = await call('POST', `/api/disputes/${dispute.id}/review`, { token: 'tok-admin' });
  assert.equal(reviewed.json.data.dispute.status, 'under_review');

  const rejected = await call('POST', `/api/disputes/${dispute.id}/reject`, {
    token: 'tok-admin', body: { reason: 'Work was completed as agreed' },
  });
  assert.equal(rejected.json.data.dispute.status, 'rejected');
  assert.equal(db.get('jobs/job1').openDisputeId, undefined);
  assert.ok(new Date(db.get('jobs/job1').noResponseDeadline) > new Date());
  assert.equal(transfers.length + refunds.length, 0);

  // Release works again after unfreeze (job completed first via complete endpoint).
  const completed = await call('POST', '/api/jobs/job1/complete', { token: 'tok-client', body: {} });
  assert.equal(completed.status, 200);
  assert.equal(transfers.length, 1);

  seedBase();
  const second = await openDispute();
  const wrongWithdraw = await call('POST', `/api/disputes/${second.id}/withdraw`, { token: 'tok-artisan' });
  assert.equal(wrongWithdraw.status, 403);
  const withdrawn = await call('POST', `/api/disputes/${second.id}/withdraw`, { token: 'tok-client' });
  assert.equal(withdrawn.json.data.dispute.status, 'withdrawn');
  assert.equal(db.get('jobs/job1').openDisputeId, undefined);
});

test('admin cannot decide a dispute on their own job; queue oldest first', async () => {
  seedBase();
  db.seed('jobs/job1', { ...db.get('jobs/job1'), clientId: 'admin1' });
  db.seed('payments/ref1', { ...db.get('payments/ref1'), clientId: 'admin1' });
  const dispute = await openDispute('tok-artisan');
  const decide = await call('POST', `/api/disputes/${dispute.id}/decide`, {
    token: 'tok-admin', body: { outcome: 'refund', reason: 'my own job' },
  });
  assert.equal(decide.status, 403);

  const queue = await call('GET', '/api/disputes/admin/queue', { token: 'tok-admin' });
  assert.equal(queue.status, 200);
  assert.equal(queue.json.data.queue[0].id, dispute.id);
  assert.equal(queue.json.data.queue[0].money.distributable, 7000);
  assert.equal((await call('GET', '/api/disputes/admin/queue', { token: 'tok-client' })).status, 403);
});

test('evidence: participant upload, signed link, stranger blocked; respond flow', async () => {
  seedBase();
  const png = new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: 'image/png' });
  const upload = async (token) => {
    const form = new FormData();
    form.append('file', png, 'evidence.png');
    const res = await fetch(`${base}/api/disputes/evidence/job1`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form,
    });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  };
  assert.equal((await upload('tok-client2')).status, 403);
  const uploaded = await upload('tok-client');
  assert.equal(uploaded.status, 201);
  assert.match(uploaded.json.data.path, /^uploads\/dispute-evidence\/[a-f0-9]+\.png$/);

  const opened = await call('POST', '/api/disputes', {
    token: 'tok-client',
    body: {
      job_id: 'job1', reason_category: 'work_quality',
      description: 'Photos show the unfinished wiring clearly.',
      evidence_paths: [uploaded.json.data.path],
    },
  });
  assert.equal(opened.status, 201);
  const dispute = opened.json.data.dispute;
  assert.equal(dispute.evidence.length, 1);
  assert.match(dispute.evidence[0].url, /\/api\/disputes\/.+\/evidence\/0\?exp=/);

  // Signed link works without auth; bare path needs participant auth.
  const signed = await fetch(`${base}${dispute.evidence[0].url}`);
  assert.equal(signed.status, 200);
  const bare = await fetch(`${base}/api/disputes/${dispute.id}/evidence/0`, {
    headers: { Authorization: 'Bearer tok-client2' },
  });
  assert.equal(bare.status, 403);
  const participant = await fetch(`${base}/api/disputes/${dispute.id}/evidence/0`, {
    headers: { Authorization: 'Bearer tok-artisan' },
  });
  assert.equal(participant.status, 200);

  const responded = await call('POST', `/api/disputes/${dispute.id}/respond`, {
    token: 'tok-artisan', body: { message: 'I returned and finished the wiring yesterday.' },
  });
  assert.equal(responded.status, 200);
  assert.equal(responded.json.data.dispute.responses.length, 1);
  assert.equal(responded.json.data.dispute.responses[0].role, 'artisan');
  assert.ok(responded.json.data.dispute.audit.length >= 2);
});
