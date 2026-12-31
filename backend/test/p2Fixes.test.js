process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.OTP_PEPPER = 'test-pepper-p2';
process.env.ROBASE_API_KEY = 'robe_test_unit_only';

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { PaystackService } = require('../src/services/paystack');
const ArtivaPro = require('../src/services/artivaPro');
const Organizations = require('../src/services/organizations');
const PhoneOtp = require('../src/services/phoneOtp');
const { assertBankStepUp, requestBankChangeOtp } = require('../src/services/bankStepUp');
const { handleLifecycleEvent } = require('../src/services/paystackLifecycle');
const { suspensionExempt } = require('../src/middleware/auth');
const orphan = require('../scripts/cleanup-orphan-uploads');

let db;
let refunds;
let otpSends;

function seed() {
  db = new FakeDb();
  fb._setForTests({
    db,
    auth: makeFakeAuth({
      'tok-suspended': { uid: 'susp1', email: 'susp@example.com' },
      'tok-user': { uid: 'user1', email: 'user@example.com', phone_number: '+2348012345678' },
    }),
    FieldValue: FakeFieldValue,
  });
  refunds = [];
  PaystackService.refundTransaction = async (args) => {
    refunds.push(args);
    return { status: true, data: { id: refunds.length } };
  };
  PaystackService.listRefunds = async () => [];
  otpSends = [];
  PhoneOtp._setDepsForTests({
    sendOtp: async ({ phone }) => {
      otpSends.push(phone);
      return { otpId: `otp-${otpSends.length}`, expiresAtMs: Date.now() + 600000 };
    },
    verifyOtp: async ({ code }) => ({ valid: code === '123456' }),
  });
}

before(seed);

test('P2 pro: paid superseded checkout auto-refunds once, replay does not double-refund', async () => {
  seed();
  db.seed('users/art1', { uid: 'art1', role: 'artisan', email: 'art1@example.com' });
  db.seed('proPayments/artiva_pro_old', {
    reference: 'artiva_pro_old', artisanId: 'art1', email: 'art1@example.com',
    amountKobo: 490000, periodDays: 30, status: 'superseded',
  });
  const tx = { status: 'success', reference: 'artiva_pro_old', amount: 490000, currency: 'NGN', id: 99 };
  const first = await ArtivaPro.applyPayment('artiva_pro_old', tx);
  assert.equal(first.reconciled, true);
  assert.equal(db.get('proPayments/artiva_pro_old').status, 'refunded');
  assert.equal(db.get('paymentReconciliations/artiva_pro_old').kind, 'stranded_pro_checkout');
  assert.equal(refunds.length, 1);
  assert.equal(refunds[0].amountInKobo, 490000);
  // Replay: refunded status is not payable and never re-refunds.
  await assert.rejects(ArtivaPro.applyPayment('artiva_pro_old', tx),
    (err) => err.code === 'PRO_PAYMENT_NOT_PAYABLE');
  assert.equal(refunds.length, 1);
});

test('P2 webhook: retryable failure returns 500, definitive acks 200, lifecycle freezes job', async () => {
  seed();
  db.seed('payments/ref1', {
    reference: 'ref1', jobId: 'job1', clientId: 'client1', artisanId: 'art1',
    status: 'paid', escrowStatus: 'HELD', amountKobo: 2000000,
  });
  db.seed('jobs/job1', { clientId: 'client1', artisanId: 'art1', status: 'completed', paymentReference: 'ref1' });
  const app = express();
  app.use(express.json({
    verify: (req, res, buf) => { req.rawBody = buf; },
  }));
  app.use('/api/payments', require('../src/routes/payments'));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (event) => {
    const body = JSON.stringify(event);
    const sig = crypto.createHmac('sha512', 'sk_test_unit_test_only').update(body).digest('hex');
    const res = await fetch(`${base}/api/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-paystack-signature': sig },
      body,
    });
    return { status: res.status, json: await res.json() };
  };
  try {
    // Unknown charge reference: processing throws PAYMENT_NOT_FOUND (404,
    // non-definitive) so Paystack must retry, not ack-and-lose.
    let r = await post({ event: 'charge.success', data: { reference: 'missing_ref', amount: 10000, currency: 'NGN', status: 'success' } });
    assert.equal(r.status, 500);
    assert.equal(r.json.retryable, true);
    // Definitive amount/currency mismatch acks 200.
    r = await post({ event: 'charge.success', data: { reference: 'ref1', amount: 10000, currency: 'USD', status: 'success' } });
    assert.equal(r.status, 200);
    assert.equal(r.json.retryable, false);
    // Chargeback dispute freezes the job.
    r = await post({
      event: 'charge.dispute.create',
      data: { id: 7, amount: 2000000, transaction: { reference: 'ref1' } },
    });
    assert.equal(r.status, 200);
    assert.equal(db.get('jobs/job1').chargebackFrozen, true);
    assert.equal(db.get('payments/ref1').chargebackStatus, 'disputed');
    // Replay dedupes.
    r = await post({
      event: 'charge.dispute.create',
      data: { id: 7, amount: 2000000, transaction: { reference: 'ref1' } },
    });
    assert.equal(r.json.deduped, true);
  } finally {
    server.close();
  }
});

test('P2 lifecycle: refund.processed after release records reconciliation, never fake debit', async () => {
  seed();
  db.seed('payments/ref2', {
    reference: 'ref2', jobId: 'job2', clientId: 'client1',
    status: 'paid', escrowStatus: 'RELEASED',
  });
  const r = await handleLifecycleEvent({
    event: 'refund.processed',
    data: { id: 11, amount: 500000, transaction: { reference: 'ref2' } },
  });
  assert.equal(r.outcome, 'refund_after_release_reconciliation');
  assert.equal(db.get('paymentReconciliations/ref2').kind, 'refund_after_release');
  assert.equal(db.get('payments/ref2').escrowStatus, 'RELEASED');
});

test('P2 bank step-up: stale auth needs bank_change OTP to token phone; login code cannot reuse', async () => {
  seed();
  const staleUser = { uid: 'user1', phone_number: '+2348012345678', auth_time: 1000 };
  await assert.rejects(
    assertBankStepUp({ user: staleUser, existing: null, accountNumber: '0123456789', bankCode: '001' }),
    (err) => err.code === 'BANK_STEP_UP_REQUIRED',
  );
  await assert.rejects(
    assertBankStepUp({ user: { uid: 'x', auth_time: 1000 }, existing: null, accountNumber: '0123456789', bankCode: '001', otpCode: '123456' }),
    (err) => err.code === 'PHONE_VERIFICATION_REQUIRED',
  );
  // Fresh auth passes without OTP; identical re-save always passes.
  const fresh = { ...staleUser, auth_time: Math.floor(Date.now() / 1000) };
  assert.equal((await assertBankStepUp({ user: fresh, existing: null, accountNumber: '0123456789', bankCode: '001' })).stepUp, 'fresh_auth');
  assert.equal((await assertBankStepUp({
    user: staleUser,
    existing: { accountNumber: '0123456789', bankCode: '001' },
    accountNumber: '0123456789', bankCode: '001',
  })).stepUp, 'same_bank');
  // Send + verify bank_change code.
  const sent = await requestBankChangeOtp(staleUser);
  assert.equal(sent.phone_last4, '5678');
  assert.deepEqual(otpSends, ['+2348012345678']);
  assert.equal((await assertBankStepUp({
    user: staleUser, existing: null, accountNumber: '0123456789', bankCode: '001', otpCode: '123456',
  })).stepUp, 'otp');
  // A phone_auth code does not verify as bank_change (separate doc/purpose).
  await PhoneOtp.requestOtp('+2348012345678', 'phone_auth').catch(() => {});
  await assert.rejects(
    PhoneOtp.verifyOtp('+2348012345678', '123456', 'bank_change'),
    (err) => ['OTP_INVALID', 'OTP_EXPIRED'].includes(err.code),
  );
});

test('P2 org invite: stored body phone/email cannot spoof acceptance', async () => {
  seed();
  db.seed('users/owner1', { uid: 'owner1', role: 'client', email: 'owner@example.com' });
  const created = await Organizations.createOrg('owner1', {
    name: 'Spoof Test Org', type: 'estate', contact_email: 'owner@example.com', city: 'Abuja',
  });
  const orgId = created.id;
  const inv = await Organizations.createInvite(orgId, 'owner1', { phone: '08099999999', role: 'admin' });
  // Attacker stamped the victim phone onto their user record.
  db.seed('users/attacker1', { uid: 'attacker1', role: 'client', phone: '+2348099999999', email: 'a@example.com' });
  await assert.rejects(
    Organizations.acceptInvite(inv.invite_token, { uid: 'attacker1', email: 'a@example.com' }),
    (err) => err.code === 'INVITE_CONTACT_MISMATCH',
  );
  assert.equal(db.get(`orgInvites/${inv.invite.id}`).status, 'pending');
  assert.equal(db.get(`orgMembers/${orgId}_attacker1`), undefined);
  // Token-verified phone accepts.
  const ok = await Organizations.acceptInvite(inv.invite_token, {
    uid: 'victim1', phone_number: '+2348099999999',
  });
  assert.equal(ok.organisation.my_role, 'admin');
});

test('P2 suspension: central gate blocks mutations, exempts reads/safety/support/dispute', async () => {
  seed();
  db.seed('users/susp1', { uid: 'susp1', role: 'client', suspended: true });
  const { requireAuth } = require('../src/middleware/auth');
  const run = (method, url, token = 'tok-suspended') => new Promise((resolve) => {
    const req = { method, originalUrl: url, path: url, headers: { authorization: `Bearer ${token}` } };
    requireAuth(req, {}, (err) => resolve(err || null));
  });
  assert.equal((await run('POST', '/api/wallet/me/withdrawals'))?.code, 'ACCOUNT_SUSPENDED');
  assert.equal((await run('POST', '/api/chat/job/1/messages'))?.code, 'ACCOUNT_SUSPENDED');
  assert.equal(await run('GET', '/api/wallet/me'), null);
  assert.equal(await run('POST', '/api/support/tickets'), null);
  assert.equal(await run('POST', '/api/safety/sos'), null);
  assert.equal(await run('POST', '/api/disputes/d1/respond'), null);
  assert.equal(suspensionExempt({ method: 'POST', originalUrl: '/api/jobs/j1/cancel' }), true);
  assert.equal(suspensionExempt({ method: 'POST', originalUrl: '/api/payments/initialize' }), false);
});

test('P2 orphan cleanup: fail-closed guards, confirm required, referenced files kept', async () => {
  seed();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'artiva-orphan-'));
  fs.mkdirSync(path.join(root, 'artisan-photos')); fs.mkdirSync(path.join(root, 'chat-voice'));
  const old = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  for (const name of ['keep.jpg', 'orphan.jpg']) {
    const f = path.join(root, 'artisan-photos', name);
    fs.writeFileSync(f, 'x');
    fs.utimesSync(f, old, old);
  }
  db.seed('users/u1', { uid: 'u1', photo: 'uploads/artisan-photos/keep.jpg' });
  const voiceFile = path.join(root, 'chat-voice', 'voice1.webm');
  fs.writeFileSync(voiceFile, 'x'); fs.utimesSync(voiceFile, old, old);
  db.seed('jobs/job1/messages/m1', { voice: { path: 'uploads/chat-voice/voice1.webm' } });
  const quiet = () => {};
  // No confirm -> refuse.
  await assert.rejects(orphan.run({ db, root, apply: true, log: quiet }), /confirm=DELETE_ORPHANS/);
  // Dry run deletes nothing.
  let r = await orphan.run({ db, root, apply: false, log: quiet });
  assert.equal(r.orphans, 1);
  assert.equal(fs.existsSync(path.join(root, 'artisan-photos', 'orphan.jpg')), true);
  // Confirmed apply deletes only the orphan.
  r = await orphan.run({ db, root, apply: true, confirm: 'DELETE_ORPHANS', log: quiet });
  assert.equal(r.deleted, 1);
  assert.equal(fs.existsSync(path.join(root, 'artisan-photos', 'keep.jpg')), true);
  assert.equal(fs.existsSync(path.join(root, 'artisan-photos', 'orphan.jpg')), false);
  assert.equal(fs.existsSync(voiceFile), true);
  // Zero references + candidates -> refuse (wrong project guard).
  const emptyDb = new FakeDb();
  fs.writeFileSync(path.join(root, 'artisan-photos', 'orphan2.jpg'), 'x');
  fs.utimesSync(path.join(root, 'artisan-photos', 'orphan2.jpg'), old, old);
  await assert.rejects(
    orphan.run({ db: emptyDb, root, apply: true, confirm: 'DELETE_ORPHANS', log: quiet }),
    /zero Firestore references/,
  );
  // Unreadable collection aborts instead of treating files as orphans.
  const brokenDb = { collection: () => ({ get: async () => { throw new Error('boom'); } }) };
  await assert.rejects(orphan.run({ db: brokenDb, root, apply: false, log: quiet }), /boom/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('P2 scans: chat history is bounded and paged newest-page-first', async () => {
  seed();
  db.seed('jobs/job9', { clientId: 'user1', artisanId: 'art1', status: 'in_progress' });
  for (let i = 0; i < 5; i += 1) {
    db.seed(`jobs/job9/messages/m${i}`, {
      jobId: 'job9', senderUid: 'user1', type: 'text', content: `msg${i}`,
      sentAt: new Date(Date.now() + i * 1000), createdAt: new Date(Date.now() + i * 1000),
    });
  }
  const app = express();
  app.use(express.json());
  app.use('/api/chat', require('../src/routes/chat'));
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/chat/job/job9?limit=2`, {
      headers: { authorization: 'Bearer tok-user' },
    });
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.data.messages.length, 2);
    assert.equal(json.data.messages[0].content, 'msg3');
    assert.equal(json.data.messages[1].content, 'msg4');
    assert.equal(json.data.has_more, true);
  } finally {
    server.close();
  }
});

test('P2 idempotency: grantCredit/refundOnce key mismatch conflicts, withdrawal reversal re-credits once', async () => {
  seed();
  const { WalletService } = require('../src/services/wallet');
  await WalletService.grantCredit({
    uid: 'user1', amountKobo: 100000, reason: 'test', source: 'refund', idempotencyKey: 'k1',
  });
  await assert.rejects(WalletService.grantCredit({
    uid: 'user1', amountKobo: 200000, reason: 'test', source: 'refund', idempotencyKey: 'k1',
  }), (err) => err.code === 'CREDIT_CONFLICT');
  await PaystackService.refundOnce({
    claimKey: 'rc1', reference: 'refA', amountInKobo: 50000, merchantNote: 'test',
  });
  await assert.rejects(PaystackService.refundOnce({
    claimKey: 'rc1', reference: 'refB', amountInKobo: 50000, merchantNote: 'test',
  }), (err) => err.code === 'REFUND_CLAIM_CONFLICT');
  db.seed('walletWithdrawals/wd9', {
    uid: 'user1', amountKobo: 100000, status: 'paid', allocations: [],
  });
  const ev = { event: 'transfer.reversed', data: { reference: 'wallet_wd_wd9' } };
  const r1 = await WalletService.handleWithdrawalTransferEvent(ev);
  assert.equal(r1.status, 'reversal_recredited');
  const wallet = await WalletService.getWallet('user1');
  assert.equal(wallet.available_kobo, 200000);
  const r2 = await WalletService.handleWithdrawalTransferEvent(ev);
  assert.equal(r2.status, 'reversal_recredited');
  assert.equal((await WalletService.getWallet('user1')).available_kobo, 200000);
});
