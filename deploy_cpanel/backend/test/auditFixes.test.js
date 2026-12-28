process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'super1';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const express = require('express');
const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { PaystackService } = require('../src/services/paystack');
const { EscrowService } = require('../src/services/escrow');
const { ProformaService } = require('../src/services/proforma');
const AdminUsers = require('../src/services/adminUsers');

const USERS = {
  'tok-super': { uid: 'super1', email: 'super@example.com', admin: true, adminRoles: ['super_admin'] },
  'tok-support': { uid: 'sup1', email: 'sup@example.com', admin: true, adminRoles: ['support'] },
  'tok-revoked': { uid: 'rev1', email: 'rev@example.com', admin: true, adminRoles: ['support'], revoked: true },
  'tok-client': { uid: 'client1', email: 'client@example.com' },
};
let db; let auth; let transfers; let refunds; let server; let base;

function stubPaystack() {
  transfers = []; refunds = [];
  PaystackService.initializePayment = async ({ reference }) => ({
    authorization_url: 'https://checkout.paystack.com/fake', access_code: 'ac', reference,
  });
  PaystackService.initiateTransfer = async (args) => {
    transfers.push(args);
    return { status: 'success', transfer_code: `TRF_${transfers.length}` };
  };
  PaystackService.verifyTransfer = async () => ({ status: 'pending', transfer_code: 'TRF_p' });
  PaystackService.refundTransaction = async (args) => { refunds.push(args); return { status: true, data: { id: refunds.length } }; };
  PaystackService.listRefunds = async () => [];
  PaystackService.resolveAccount = async ({ accountNumber }) => ({ account_number: accountNumber, account_name: 'Name', bank_id: 1 });
  PaystackService.createTransferRecipient = async () => ({ recipient_code: 'RCP_fake' });
}
function seed() {
  db = new FakeDb(); auth = makeFakeAuth(USERS);
  fb._setForTests({ db, auth, FieldValue: FakeFieldValue });
  stubPaystack();
  db.seed('users/client1', { uid: 'client1', role: 'client', email: 'client@example.com' });
  db.seed('artisanProfiles/artisan1', {
    uid: 'artisan1', name: 'Bola Fix', trade: 'Electricians', isVerified: true, verified: true,
    bankDetails: { accountNumber: '0123456789', bankCode: '001', recipientCode: 'RCP_secret' },
  });
  db.seed('privateArtisans/artisan1', {
    uid: 'artisan1',
    bankDetails: { accountNumber: '0123456789', bankCode: '001', recipientCode: 'RCP_secret', bankVerified: true },
  });
}
function seedJob(overrides = {}) {
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electrical',
    budget: 10000, job_value: 10000, locked_job_value: 10000,
    status: 'matched', escrowStatus: 'HELD', paymentReference: 'ref1', ...overrides,
  });
}
function seedPayment(overrides = {}) {
  db.seed('payments/ref1', {
    reference: 'ref1', jobId: 'job1', clientId: 'client1', artisanId: 'artisan1',
    jobValue: 10000, platformFee: 500, commission: 1000, artisanLabor: 9000,
    amount: 10500, currency: 'NGN', status: 'paid', escrowStatus: 'HELD',
    proformaDisbursedTotal: 0, ...overrides,
  });
}
before(async () => {
  seed();
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use('/api/payments', require('../src/routes/payments'));
  app.use('/api/auth', require('../src/routes/auth'));
  app.use((err, req, res, _n) => res.status(err.status || 500).json({ success: false, error: err.message, code: err.code }));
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
function webhook(payload) {
  const raw = JSON.stringify(payload);
  const signature = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(raw).digest('hex');
  return fetch(`${base}/api/payments/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-paystack-signature': signature },
    body: raw,
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
}

/* Critical: admin invite requires verified email */
test('critical: unverified email cannot claim admin invite; verified can', async () => {
  seed();
  db.seed('adminInvites/boss@example.com', { email: 'boss@example.com', roles: ['super_admin'], invitedBy: 'super1' });
  const denied = await AdminUsers.applyInviteOnLogin({ uid: 'attacker1', email: 'boss@example.com', email_verified: false });
  assert.equal(denied, null);
  assert.equal(auth._claims.attacker1, undefined);
  assert.ok(db.store.has('adminInvites/boss@example.com')); // invite survives for real invitee
  const audits = [...db.store.entries()].filter(([p]) => p.startsWith('adminAuditLog/')).map(([, v]) => v);
  assert.ok(audits.some((a) => a.action === 'admin_invite_denied_unverified'));
  const granted = await AdminUsers.applyInviteOnLogin({ uid: 'boss1', email: 'boss@example.com', email_verified: true });
  assert.deepEqual(granted, ['super_admin']);
  assert.deepEqual(auth._claims.boss1, { admin: true, adminRoles: ['super_admin'] });
});

test('critical: assign roles by email to unverified existing account blocked', async () => {
  seed();
  USERS['tok-squat'] = { uid: 'squat1', email: 'squat@example.com', email_verified: false };
  auth = makeFakeAuth(USERS); fb._setForTests({ db, auth, FieldValue: FakeFieldValue });
  await assert.rejects(
    AdminUsers.assignRoles({ uid: 'super1' }, { email: 'squat@example.com', roles: ['finance'] }),
    (err) => err.code === 'EMAIL_NOT_VERIFIED',
  );
  assert.equal(auth._claims.squat1, undefined);
});

/* High 6: revoked admin loses access immediately */
test('high: revoked stored admin blocked despite stale claims; revoked token 401', async () => {
  seed();
  db.seed('adminUsers/sup1', { uid: 'sup1', roles: [], status: 'revoked' });
  const r = await call('GET', '/api/admin/support', 'tok-support');
  assert.equal(r.status, 403);
  assert.equal(r.json.code, 'ADMIN_REVOKED');
  // Demotion in stored doc overrides broader stale claims.
  db.seed('adminUsers/sup1', { uid: 'sup1', roles: ['analytics'], status: 'active' });
  assert.equal((await call('GET', '/api/admin/support', 'tok-support')).status, 403);
  // checkRevoked on admin routes.
  db.seed('adminUsers/rev1', { uid: 'rev1', roles: ['support'], status: 'active' });
  assert.equal((await call('GET', '/api/admin/support', 'tok-revoked')).status, 401);
});

/* High 2: refund idempotency under ambiguous failure */
test('high: ambiguous refund stays REFUNDING, retry reconciles, never double-refunds', async () => {
  seed(); seedJob(); seedPayment();
  let calls = 0;
  PaystackService.refundTransaction = async () => {
    calls += 1;
    const err = new Error('timeout'); err.paystackAmbiguous = true; throw err;
  };
  await assert.rejects(EscrowService.refundPayment('job1', 'test'), (err) => err.code === 'REFUND_AMBIGUOUS');
  assert.equal(db.get('payments/ref1').escrowStatus, 'REFUNDING'); // not reset to HELD
  // Paystack actually processed it: reconciliation finds it, no re-send.
  PaystackService.listRefunds = async () => [{ id: 99, amount: 1050000, status: 'pending', transaction: { reference: 'ref1' } }];
  const result = await EscrowService.refundPayment('job1', 'test');
  assert.equal(result.escrowStatus, 'REFUNDED');
  assert.equal(calls, 1);
  assert.equal(db.get('refundClaims/escrow_refund_ref1').status, 'sent');
});

test('high: definitive refund rejection resets to HELD and retry succeeds once', async () => {
  seed(); seedJob(); seedPayment();
  PaystackService.refundTransaction = async () => {
    const err = new Error('insufficient balance'); err.paystackDefinitive = true; throw err;
  };
  await assert.rejects(EscrowService.refundPayment('job1', 'test'));
  assert.equal(db.get('payments/ref1').escrowStatus, 'HELD');
  stubPaystack();
  const result = await EscrowService.refundPayment('job1', 'test');
  assert.equal(result.escrowStatus, 'REFUNDED');
  assert.equal(refunds.length, 1);
  const again = await EscrowService.refundPayment('job1', 'test');
  assert.equal(again.alreadyRefunded, true);
  assert.equal(refunds.length, 1);
});

/* High 3: proforma in-flight blocks release/refund/other proforma */
test('high: disbursement in flight blocks release, refund and second proforma', async () => {
  seed(); seedJob({ status: 'completed' });
  seedPayment({ disbursementInFlight: 'pro1', disbursementClaimedAtMs: Date.now() });
  await assert.rejects(
    EscrowService.releaseEscrowPayout('job1', { uid: 'client1' }),
    (err) => err.code === 'DISBURSEMENT_IN_FLIGHT',
  );
  seed(); seedJob();
  seedPayment({ disbursementInFlight: 'pro1', disbursementClaimedAtMs: Date.now() });
  await assert.rejects(EscrowService.refundPayment('job1'), (err) => err.code === 'DISBURSEMENT_IN_FLIGHT');
  db.seed('proformas/pro2', {
    jobId: 'job1', artisanId: 'artisan1', supplier_name: 'S', total_amount: 100,
    status: 'pending', payoutStatus: 'pending',
  });
  await assert.rejects(
    ProformaService.approve('pro2', { supplierRecipientCode: 'RCP_s' }),
    (err) => err.code === 'DISBURSEMENT_IN_FLIGHT',
  );
  assert.equal(transfers.length, 0);
});

/* High 4: paid superseded checkout auto-refunded with reconciliation */
test('high: paid superseded checkout auto-refunds, reconciliation recorded', async () => {
  seed(); seedJob({ escrowStatus: 'pending', paymentReference: null });
  seedPayment({ status: 'superseded', escrowStatus: 'superseded' });
  const result = await EscrowService.markPaymentPaid('ref1', {
    status: 'success', amount: 1050000, currency: 'NGN', id: 123,
  });
  assert.equal(result.reconciled, true);
  assert.equal(result.escrowStatus, 'REFUNDED');
  assert.equal(refunds.length, 1);
  assert.equal(refunds[0].amountInKobo, 1050000);
  assert.equal(db.get('paymentReconciliations/ref1').status, 'refunded');
  assert.equal(db.get('payments/ref1').status, 'refunded');
  // Webhook replay after reconciliation does not refund again.
  const replay = await webhook({ event: 'charge.success', data: { reference: 'ref1', amount: 1050000, currency: 'NGN', status: 'success' } });
  assert.equal(replay.json.processed, false);
  assert.equal(refunds.length, 1);
});

/* High 5: pending transfers not settled until webhook/verify */
test('high: pending release transfer stays RELEASE_PENDING, webhook success settles', async () => {
  seed(); seedJob({ status: 'completed' }); seedPayment();
  PaystackService.initiateTransfer = async (args) => {
    transfers.push(args);
    return { status: 'pending', transfer_code: 'TRF_pending' };
  };
  const result = await EscrowService.releaseEscrowPayout('job1', { uid: 'client1' });
  assert.equal(result.escrowStatus, 'RELEASE_PENDING');
  assert.equal(db.get('payments/ref1').escrowStatus, 'RELEASE_PENDING');
  assert.equal(db.get('jobs/job1').escrowStatus, 'RELEASE_PENDING');
  const hook = await webhook({
    event: 'transfer.success',
    data: { reference: 'escrow_release_job1', status: 'success', transfer_code: 'TRF_pending' },
  });
  assert.equal(hook.json.processed, true);
  assert.equal(db.get('payments/ref1').escrowStatus, 'RELEASED');
  assert.equal(db.get('jobs/job1').status, 'completed');
});

test('high: failed release transfer reverts escrow to HELD for retry', async () => {
  seed(); seedJob({ status: 'completed' }); seedPayment();
  PaystackService.initiateTransfer = async (args) => {
    transfers.push(args);
    return { status: 'processing', transfer_code: 'TRF_p' };
  };
  const result = await EscrowService.releaseEscrowPayout('job1', { uid: 'client1' });
  assert.equal(result.escrowStatus, 'RELEASE_PENDING');
  const hook = await webhook({
    event: 'transfer.failed',
    data: { reference: 'escrow_release_job1', status: 'failed', transfer_code: 'TRF_p' },
  });
  assert.equal(hook.json.processed, true);
  assert.equal(db.get('payments/ref1').escrowStatus, 'HELD');
  // Retry uses a fresh transfer reference and can settle.
  stubPaystack();
  const retry = await EscrowService.releaseEscrowPayout('job1', { uid: 'client1' });
  assert.equal(retry.escrowStatus, 'RELEASED');
  assert.equal(transfers[0].reference, 'escrow_release_job1_2');
});

test('high: pending proforma transfer counted but not disbursed until webhook', async () => {
  seed(); seedJob(); seedPayment();
  db.seed('proformas/pro1', {
    jobId: 'job1', artisanId: 'artisan1', supplier_name: 'S', total_amount: 2000,
    status: 'pending', payoutStatus: 'pending',
  });
  PaystackService.initiateTransfer = async (args) => {
    transfers.push(args);
    return { status: 'pending', transfer_code: 'TRF_p' };
  };
  const result = await ProformaService.approve('pro1', { supplierRecipientCode: 'RCP_s' });
  assert.equal(result.payoutStatus, 'transfer_pending');
  assert.equal(db.get('proformas/pro1').payoutStatus, 'transfer_pending');
  assert.equal(db.get('payments/ref1').proformaDisbursedTotal, 2000); // committed, cap-safe
  const hook = await webhook({
    event: 'transfer.success',
    data: { reference: 'proforma_pro1', status: 'success', transfer_code: 'TRF_p' },
  });
  assert.equal(hook.json.processed, true);
  assert.equal(db.get('proformas/pro1').payoutStatus, 'disbursed');
  assert.equal(db.get('payments/ref1').proformaDisbursedTotal, 2000); // not double-counted
});

test('high: failed proforma transfer un-counts and reopens proforma', async () => {
  seed(); seedJob(); seedPayment();
  db.seed('proformas/pro1', {
    jobId: 'job1', artisanId: 'artisan1', supplier_name: 'S', total_amount: 2000,
    status: 'pending', payoutStatus: 'pending',
  });
  PaystackService.initiateTransfer = async () => ({ status: 'pending', transfer_code: 'TRF_p' });
  await ProformaService.approve('pro1', { supplierRecipientCode: 'RCP_s' });
  await webhook({
    event: 'transfer.reversed',
    data: { reference: 'proforma_pro1', status: 'reversed', transfer_code: 'TRF_p' },
  });
  assert.equal(db.get('proformas/pro1').status, 'pending');
  assert.equal(db.get('payments/ref1').proformaDisbursedTotal, 0);
});

test('high: pending dispute transfer stays pending_execution until confirmed', async () => {
  seed(); seedJob({ status: 'in_progress', openDisputeId: 'disp1' }); seedPayment();
  db.seed('disputes/disp1', {
    jobId: 'job1', clientId: 'client1', artisanId: 'artisan1', paymentReference: 'ref1',
    status: 'open', category: 'work_quality', description: 'Unfinished', audit: [],
  });
  const { DisputeService } = require('../src/services/disputes');
  PaystackService.initiateTransfer = async (args) => {
    transfers.push(args);
    return { status: 'pending', transfer_code: 'TRF_p' };
  };
  await assert.rejects(
    DisputeService.decide('disp1', 'super1', { outcome: 'release', reason: 'Work verified' }),
    (err) => err.code === 'TRANSFER_PENDING',
  );
  assert.equal(db.get('disputes/disp1').status, 'pending_execution');
  assert.equal(db.get('payments/ref1').escrowStatus, 'HELD'); // not settled
  // Webhook confirms; admin retry finalizes without a second transfer.
  await webhook({
    event: 'transfer.success',
    data: { reference: 'dispute_disp1_release', status: 'success', transfer_code: 'TRF_p' },
  });
  PaystackService.verifyTransfer = async () => ({ status: 'success', transfer_code: 'TRF_p' });
  const decided = await DisputeService.decide('disp1', 'super1', { outcome: 'release', reason: 'Work verified' });
  assert.equal(decided.status, 'resolved_release');
  assert.equal(transfers.length, 1);
  assert.equal(db.get('payments/ref1').escrowStatus, 'RELEASED');
});
