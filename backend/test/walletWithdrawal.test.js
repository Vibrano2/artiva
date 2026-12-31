process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';

const { test, before } = require('node:test');
const assert = require('node:assert/strict');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { PaystackService } = require('../src/services/paystack');
const { WalletService } = require('../src/services/wallet');

let db;
let transfers;

before(() => {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth({}), FieldValue: FakeFieldValue });
  transfers = [];
  PaystackService.resolveAccount = async ({ accountNumber }) => ({ account_number: accountNumber, account_name: 'Ada Client', bank_id: 1 });
  PaystackService.createTransferRecipient = async () => ({ recipient_code: 'RCP_fake' });
  PaystackService.initiateTransfer = async (args) => { transfers.push(args); return { status: 'success' }; };
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada' });
});

test('withdrawable vs spend-only credit split', async () => {
  await WalletService.grantCredit({ uid: 'client1', amountKobo: 500000, reason: 'Refund', source: 'refund', idempotencyKey: 'wd-refund-1' });
  await WalletService.grantCredit({ uid: 'client1', amountKobo: 200000, reason: 'Promo grant', source: 'admin_grant', idempotencyKey: 'wd-promo-1' });
  await WalletService.grantCredit({ uid: 'client1', amountKobo: 100000, reason: 'Referral', source: 'referral_reward', idempotencyKey: 'wd-ref-1' });
  const wallet = await WalletService.getWallet('client1');
  assert.equal(wallet.available_kobo, 800000);
  assert.equal(wallet.withdrawable_kobo, 600000);
  assert.equal(wallet.spend_only_kobo, 200000);
  assert.equal(wallet.lots.find((l) => l.source === 'admin_grant').withdrawable, false);
  assert.equal(wallet.lots.find((l) => l.source === 'refund').withdrawable, true);
});

test('withdrawal requires verified bank and cannot exceed withdrawable', async () => {
  await assert.rejects(
    WalletService.requestWithdrawal('client1', { amountKobo: 100000 }),
    (err) => err.code === 'BANK_REQUIRED',
  );
  const bank = await WalletService.registerBank('client1', { account_number: '0123456789', bank_code: '001' }, { uid: 'client1', auth_time: Math.floor(Date.now() / 1000) });
  assert.equal(bank.account_number_last4, '6789');
  assert.equal(bank.bank_verified, true);
  await assert.rejects(
    WalletService.requestWithdrawal('client1', { amountKobo: 700000 }),
    (err) => err.code === 'WITHDRAWAL_INSUFFICIENT',
  );
});

test('request reserves, idempotent replay, self-approval blocked, test approval debits no transfer', async () => {
  const first = await WalletService.requestWithdrawal('client1', { amountKobo: 400000, idempotencyKey: 'req-1' });
  assert.equal(first.status, 'pending_approval');
  const replay = await WalletService.requestWithdrawal('client1', { amountKobo: 400000, idempotencyKey: 'req-1' });
  assert.equal(replay.id, first.id);
  assert.equal(replay.already_requested, true);
  let wallet = await WalletService.getWallet('client1');
  assert.equal(wallet.withdrawable_kobo, 200000);
  assert.equal(wallet.reserved_kobo, 400000);
  await assert.rejects(
    WalletService.decideWithdrawal(first.id, { approve: true, actorUid: 'client1' }),
    (err) => err.code === 'SELF_APPROVAL_BLOCKED',
  );
  const approved = await WalletService.decideWithdrawal(first.id, { approve: true, actorUid: 'admin1' });
  assert.equal(approved.status, 'approved_test_no_transfer');
  assert.equal(approved.test_mode, true);
  assert.equal(transfers.length, 0);
  wallet = await WalletService.getWallet('client1');
  assert.equal(wallet.available_kobo, 400000);
  assert.equal(wallet.reserved_kobo, 0);
  const again = await WalletService.decideWithdrawal(first.id, { approve: true, actorUid: 'admin1' });
  assert.equal(again.status, 'approved_test_no_transfer');
  assert.equal((await WalletService.getWallet('client1')).available_kobo, 400000);
});

test('rejection returns credit to wallet', async () => {
  const req = await WalletService.requestWithdrawal('client1', { amountKobo: 100000, idempotencyKey: 'req-2' });
  const rejected = await WalletService.decideWithdrawal(req.id, { approve: false, actorUid: 'admin1', reason: 'Check bank' });
  assert.equal(rejected.status, 'rejected');
  const wallet = await WalletService.getWallet('client1');
  assert.equal(wallet.withdrawable_kobo, 200000);
  assert.equal(wallet.reserved_kobo, 0);
});
