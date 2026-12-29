process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';

const { test, before } = require('node:test');
const assert = require('node:assert/strict');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { PaystackService } = require('../src/services/paystack');
const { WalletService } = require('../src/services/wallet');

let db;
let inits;

before(() => {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth({}), FieldValue: FakeFieldValue });
  inits = [];
  PaystackService.initializePayment = async (args) => {
    inits.push(args);
    return { authorization_url: `https://checkout.paystack.test/${args.reference}`, access_code: 'ac_test' };
  };
  PaystackService.verifyTransaction = async (reference) => ({
    status: 'success', reference, amount: 500000, currency: 'NGN',
  });
  db.seed('users/dep1', { uid: 'dep1', role: 'client', email: 'dep@example.com' });
});

test('deposit minimum and email enforced', async () => {
  await assert.rejects(
    WalletService.initializeDeposit('dep1', { amountKobo: 5000, email: 'dep@example.com' }),
    (err) => err.code === 'DEPOSIT_TOO_SMALL',
  );
  await assert.rejects(
    WalletService.initializeDeposit('dep1', { amountKobo: 500000, email: null }),
    (err) => err.code === 'EMAIL_REQUIRED',
  );
});

test('initialize is idempotent per key, pending deposit listed, test mode labelled', async () => {
  const first = await WalletService.initializeDeposit('dep1', {
    amountKobo: 500000, email: 'dep@example.com', idempotencyKey: 'fund-1',
  });
  assert.equal(first.status, 'pending');
  assert.equal(first.test_mode, true);
  assert.match(first.authorization_url, /checkout\.paystack\.test/);
  const replay = await WalletService.initializeDeposit('dep1', {
    amountKobo: 500000, email: 'dep@example.com', idempotencyKey: 'fund-1',
  });
  assert.equal(replay.reference, first.reference);
  assert.equal(inits.length, 1);
  await assert.rejects(
    WalletService.initializeDeposit('dep1', { amountKobo: 600000, email: 'dep@example.com', idempotencyKey: 'fund-1' }),
    (err) => err.code === 'DEPOSIT_CONFLICT',
  );
  const wallet = await WalletService.getWallet('dep1');
  assert.equal(wallet.deposits.length, 1);
  assert.equal(wallet.deposit.min_kobo, 10000);
  assert.equal(wallet.deposit.fee_kobo, 0);
  assert.equal(wallet.deposit.test_mode, true);
});

test('webhook and verify race credit exactly once, funded lot withdrawable, no expiry', async () => {
  const reference = (await WalletService.listDeposits('dep1'))[0].reference;
  const event = { event: 'charge.success', data: { reference, status: 'success', amount: 500000, currency: 'NGN', metadata: { type: 'wallet_deposit' } } };
  const [webhook, verify] = await Promise.all([
    WalletService.handleDepositWebhookEvent(event),
    WalletService.verifyDeposit('dep1', reference),
  ]);
  assert.equal(webhook.handled, true);
  assert.equal(verify.status, 'success');
  const again = await WalletService.handleDepositWebhookEvent(event);
  assert.equal(again.already_credited, true);
  const wallet = await WalletService.getWallet('dep1');
  assert.equal(wallet.available_kobo, 500000);
  assert.equal(wallet.withdrawable_kobo, 500000);
  const lot = wallet.lots.find((l) => l.source === 'deposit');
  assert.equal(lot.withdrawable, true);
  assert.equal(lot.expires_at, null);
  const history = await WalletService.getHistory('dep1', {});
  assert.equal(history.rows.filter((r) => r.type === 'deposit').length, 1);
});

test('amount mismatch never credits, other user cannot verify', async () => {
  const dep = await WalletService.initializeDeposit('dep1', {
    amountKobo: 200000, email: 'dep@example.com', idempotencyKey: 'fund-2',
  });
  await assert.rejects(
    WalletService.confirmDeposit(dep.reference, { status: 'success', amount: 100000, currency: 'NGN' }),
    (err) => err.code === 'DEPOSIT_AMOUNT_MISMATCH',
  );
  await assert.rejects(
    WalletService.verifyDeposit('someone-else', dep.reference),
    (err) => err.code === 'PERMISSION_DENIED',
  );
  const wallet = await WalletService.getWallet('dep1');
  assert.equal(wallet.available_kobo, 500000);
  assert.equal(wallet.deposits.find((d) => d.reference === dep.reference).status, 'pending');
});

test('paid superseded checkout still credits, failed marks failed', async () => {
  const a = await WalletService.initializeDeposit('dep1', { amountKobo: 100000, email: 'dep@example.com' });
  const b = await WalletService.initializeDeposit('dep1', { amountKobo: 100000, email: 'dep@example.com' });
  assert.notEqual(a.reference, b.reference);
  await WalletService.confirmDeposit(a.reference, { status: 'success', amount: 100000, currency: 'NGN' });
  await WalletService.confirmDeposit(b.reference, { status: 'failed', amount: 100000, currency: 'NGN' });
  const wallet = await WalletService.getWallet('dep1');
  assert.equal(wallet.available_kobo, 600000);
  assert.equal(wallet.deposits.find((d) => d.reference === b.reference).status, 'failed');
});
