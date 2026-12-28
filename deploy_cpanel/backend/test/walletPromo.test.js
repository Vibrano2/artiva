process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.FRONTEND_URL = 'https://artiva.example';
delete process.env.REFERRAL_REWARD_KOBO;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { PaystackService } = require('../src/services/paystack');
const { EscrowService } = require('../src/services/escrow');
const { WalletService } = require('../src/services/wallet');
const { PromoService } = require('../src/services/promos');
const { DisputeService } = require('../src/services/disputes');
const ReferralsService = require('../src/services/referrals');
const { AdminAnalyticsService } = require('../src/services/adminAnalytics');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-client2': { uid: 'client2', email: 'other@example.com' },
  'tok-artisan': { uid: 'artisan1', phone_number: '+2348000000001' },
  'tok-admin': { uid: 'admin1', email: 'admin@example.com' },
};

let db; let server; let base;
let paystackInits; let transfers; let refunds;

function stubPaystack() {
  paystackInits = []; transfers = []; refunds = [];
  PaystackService.initializePayment = async (args) => {
    paystackInits.push(args);
    return { authorization_url: 'https://checkout.paystack.com/fake', access_code: 'ac', reference: args.reference };
  };
  PaystackService.initiateTransfer = async (args) => {
    transfers.push(args);
    return { status: 'success', transfer_code: `TRF_${transfers.length}` };
  };
  PaystackService.refundTransaction = async (args) => { refunds.push(args); return { status: true }; };
  PaystackService.resolveAccount = async ({ accountNumber }) => ({ account_number: accountNumber, account_name: 'Bola Fix', bank_id: 1 });
  PaystackService.createTransferRecipient = async () => ({ recipient_code: 'RCP_fake' });
}

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  stubPaystack();
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada', email: 'client@example.com' });
  db.seed('users/client2', { uid: 'client2', role: 'client', first_name: 'Grace', email: 'other@example.com' });
  db.seed('users/artisan1', { uid: 'artisan1', role: 'artisan', first_name: 'Bola' });
  db.seed('users/admin1', { uid: 'admin1', role: 'admin', email: 'admin@example.com' });
  db.seed('artisanProfiles/artisan1', {
    uid: 'artisan1', name: 'Bola Fix', trade: 'Electricians', isVerified: true,
    available: true, is_available: true,
  });
  db.seed('privateArtisans/artisan1', {
    uid: 'artisan1', phone: '+2348000000001',
    bankDetails: { accountNumber: '0123456789', bankCode: '001', recipientCode: 'RCP_secret', bankVerified: true },
  });
}

function seedJob(id, overrides = {}) {
  db.seed(`jobs/${id}`, {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electricians', trade_needed: 'Electricians',
    title: 'Fix wiring', description: 'Fix wiring', budget: 10000, job_value: 10000,
    locked_job_value: 10000, status: 'matched', escrowStatus: 'unfunded',
    location: 'Life Camp (Abuja)', createdAt: new Date(), ...overrides,
  });
}

async function seedPromo(body) {
  return PromoService.createPromo(body, 'admin1');
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/payments', require('../src/routes/payments'));
  app.use('/api/wallet', require('../src/routes/wallet'));
  app.use('/api/promos', require('../src/routes/promos'));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code, details: err.details || undefined,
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

test('promo preview: caps, trade/min/expiry/first-job/per-user/total limits, stacking math', async () => {
  seed(); seedJob('job1');
  await seedPromo({ code: 'SAVE20', type: 'percent', percent: 20, max_discount_kobo: 150000 });
  // 20% of ₦10,000 job value = ₦2,000, capped at ₦1,500.
  let preview = await EscrowService.previewCheckout({
    jobId: 'job1', clientUid: 'client1', promoCode: 'save20',
  });
  assert.equal(preview.promo.discount_kobo, 150000);
  assert.equal(preview.cash_due_kobo, 1050000 - 150000);

  await WalletService.grantCredit({ uid: 'client1', amountKobo: 200000, reason: 'test grant', source: 'admin_grant' });
  preview = await EscrowService.previewCheckout({
    jobId: 'job1', clientUid: 'client1', promoCode: 'SAVE20', useWallet: true,
  });
  assert.equal(preview.wallet.applied_kobo, 200000);
  assert.equal(preview.cash_due_kobo, 1050000 - 150000 - 200000);
  // Preview claims nothing.
  assert.equal(db.get('promoCodes/SAVE20').heldCount, 0);
  assert.equal((await WalletService.getWallet('client1')).reserved_kobo, 0);

  await seedPromo({ code: 'PLUMB', type: 'fixed', amount_kobo: 50000, trade: 'Plumbers' });
  await assert.rejects(
    EscrowService.previewCheckout({ jobId: 'job1', clientUid: 'client1', promoCode: 'PLUMB' }),
    (err) => err.code === 'PROMO_TRADE_MISMATCH',
  );
  await seedPromo({ code: 'BIGJOB', type: 'fixed', amount_kobo: 50000, min_job_value_kobo: 2000000 });
  await assert.rejects(
    EscrowService.previewCheckout({ jobId: 'job1', clientUid: 'client1', promoCode: 'BIGJOB' }),
    (err) => err.code === 'PROMO_MIN_JOB_VALUE',
  );
  await seedPromo({
    code: 'OLD', type: 'fixed', amount_kobo: 50000,
    ends_at: new Date(Date.now() - 1000).toISOString(),
  });
  await assert.rejects(
    EscrowService.previewCheckout({ jobId: 'job1', clientUid: 'client1', promoCode: 'OLD' }),
    (err) => err.code === 'PROMO_EXPIRED',
  );
  await seedPromo({ code: 'FIRST', type: 'fixed', amount_kobo: 50000, first_job_only: true });
  db.seed('payments/ref-prior', {
    reference: 'ref-prior', jobId: 'jobPrior', clientId: 'client1', artisanId: 'artisan1',
    jobValue: 5000, amount: 5500, status: 'paid', escrowStatus: 'RELEASED', paidAt: new Date(),
  });
  await assert.rejects(
    EscrowService.previewCheckout({ jobId: 'job1', clientUid: 'client1', promoCode: 'FIRST' }),
    (err) => err.code === 'PROMO_FIRST_JOB_ONLY',
  );
  await seedPromo({ code: 'ONCE', type: 'fixed', amount_kobo: 50000, per_user_limit: 1, total_limit: 5 });
  db.seed('promoUserUsage/ONCE__client1', { code: 'ONCE', uid: 'client1', redeemedCount: 1, heldCount: 0 });
  await assert.rejects(
    EscrowService.previewCheckout({ jobId: 'job1', clientUid: 'client1', promoCode: 'ONCE' }),
    (err) => err.code === 'PROMO_PER_USER_LIMIT',
  );
  await seedPromo({ code: 'GONE', type: 'fixed', amount_kobo: 50000, total_limit: 2 });
  db.seed('promoCodes/GONE', { ...db.get('promoCodes/GONE'), redeemedCount: 1, heldCount: 1 });
  await assert.rejects(
    EscrowService.previewCheckout({ jobId: 'job1', clientUid: 'client1', promoCode: 'GONE' }),
    (err) => err.code === 'PROMO_TOTAL_LIMIT',
  );
});

test('mixed checkout: hold+reserve at init, claim+debit at confirm, artisan payout unchanged', async () => {
  seed(); seedJob('job1');
  await seedPromo({ code: 'SAVE10', type: 'percent', percent: 10 }); // ₦1,000 off job value
  await WalletService.grantCredit({ uid: 'client1', amountKobo: 250000, reason: 'grant', source: 'admin_grant' });

  const init = await EscrowService.initializeEscrow({
    jobId: 'job1', clientUid: 'client1', email: 'client@example.com',
    promoCode: 'SAVE10', walletAmountKobo: 250000,
  });
  // Cash due = 1,050,000 − 100,000 promo − 250,000 wallet.
  assert.equal(paystackInits[0].amountInKobo, 700000);
  assert.equal(db.get('promoCodes/SAVE10').heldCount, 1);
  assert.equal(db.get('promoCodes/SAVE10').redeemedCount, 0);
  let wallet = await WalletService.getWallet('client1');
  assert.equal(wallet.available_kobo, 0);
  assert.equal(wallet.reserved_kobo, 250000);

  // Wrong cash amount cannot confirm (and does not claim/debit).
  await assert.rejects(
    EscrowService.markPaymentPaid(init.reference, { status: 'success', amount: 1050000, currency: 'NGN' }),
    (err) => err.code === 'AMOUNT_MISMATCH',
  );
  assert.equal(db.get('promoCodes/SAVE10').redeemedCount, 0);

  const paid = await EscrowService.markPaymentPaid(init.reference, {
    status: 'success', amount: 700000, currency: 'NGN', id: 123,
  });
  assert.equal(paid.escrowStatus, 'HELD');
  assert.equal(db.get('promoCodes/SAVE10').heldCount, 0);
  assert.equal(db.get('promoCodes/SAVE10').redeemedCount, 1);
  wallet = await WalletService.getWallet('client1');
  assert.equal(wallet.available_kobo, 0);
  assert.equal(wallet.reserved_kobo, 0);
  // Replay is idempotent: no second redemption/debit.
  await EscrowService.markPaymentPaid(init.reference, { status: 'success', amount: 700000, currency: 'NGN' });
  assert.equal(db.get('promoCodes/SAVE10').redeemedCount, 1);

  // Release pays the artisan exactly as without promo/wallet: ₦9,000.
  db.seed('jobs/job1', { ...db.get('jobs/job1'), status: 'completed' });
  const released = await EscrowService.releaseEscrowPayout('job1', { uid: 'client1' });
  assert.equal(released.artisanNetLabor, 9000);
  assert.equal(transfers[0].amountInKobo, 900000);
});

test('concurrent checkouts cannot double-spend wallet or oversell a promo', async () => {
  seed(); seedJob('job1'); seedJob('job2');
  await WalletService.grantCredit({ uid: 'client1', amountKobo: 500000, reason: 'grant', source: 'admin_grant' });
  const results = await Promise.allSettled([
    EscrowService.initializeEscrow({
      jobId: 'job1', clientUid: 'client1', email: 'client@example.com', walletAmountKobo: 400000,
    }),
    EscrowService.initializeEscrow({
      jobId: 'job2', clientUid: 'client1', email: 'client@example.com', walletAmountKobo: 400000,
    }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const failed = results.find((r) => r.status === 'rejected');
  assert.equal(failed.reason.code, 'WALLET_INSUFFICIENT');
  const wallet = await WalletService.getWallet('client1');
  assert.equal(wallet.reserved_kobo, 400000);
  assert.equal(wallet.available_kobo, 100000);

  seed(); seedJob('job1'); seedJob('job2', { clientId: 'client2' });
  await seedPromo({ code: 'ONLY1', type: 'fixed', amount_kobo: 100000, total_limit: 1 });
  const promoResults = await Promise.allSettled([
    EscrowService.initializeEscrow({
      jobId: 'job1', clientUid: 'client1', email: 'client@example.com', promoCode: 'ONLY1',
    }),
    EscrowService.initializeEscrow({
      jobId: 'job2', clientUid: 'client2', email: 'other@example.com', promoCode: 'ONLY1',
    }),
  ]);
  assert.equal(promoResults.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(promoResults.find((r) => r.status === 'rejected').reason.code, 'PROMO_TOTAL_LIMIT');
  assert.equal(db.get('promoCodes/ONLY1').heldCount, 1);
});

test('full-wallet checkout funds escrow with no Paystack charge; refund re-credits wallet once', async () => {
  seed(); seedJob('job1');
  await WalletService.grantCredit({ uid: 'client1', amountKobo: 1050000, reason: 'grant', source: 'admin_grant' });
  const init = await EscrowService.initializeEscrow({
    jobId: 'job1', clientUid: 'client1', email: 'client@example.com', useWallet: true,
  });
  assert.equal(init.funded, true);
  assert.equal(init.authorization_url, null);
  assert.equal(paystackInits.length, 0);
  const payment = db.get(`payments/${init.reference}`);
  assert.equal(payment.escrowStatus, 'HELD');
  assert.equal(payment.fundingSource, 'wallet');
  assert.equal(payment.cashPaidKobo, 0);
  assert.equal((await WalletService.getWallet('client1')).available_kobo, 0);

  const refund = await EscrowService.refundPayment('job1', 'test');
  assert.equal(refund.refund_wallet_kobo, 1050000);
  assert.equal(refund.refund_cash_kobo, 0);
  assert.equal(refunds.length, 0); // no cash to refund via Paystack
  assert.equal((await WalletService.getWallet('client1')).available_kobo, 1050000);
  const again = await EscrowService.refundPayment('job1', 'test');
  assert.equal(again.alreadyRefunded, true);
  assert.equal((await WalletService.getWallet('client1')).available_kobo, 1050000);
});

test('wallet FIFO by expiry and credit expiry with ledger entries', async () => {
  seed(); seedJob('job1');
  const soon = await WalletService.grantCredit({
    uid: 'client1', amountKobo: 300000, reason: 'expires soon', source: 'admin_grant', expiryDays: 1,
  });
  const later = await WalletService.grantCredit({
    uid: 'client1', amountKobo: 300000, reason: 'expires later', source: 'admin_grant', expiryDays: 90,
  });
  const init = await EscrowService.initializeEscrow({
    jobId: 'job1', clientUid: 'client1', email: 'client@example.com', walletAmountKobo: 400000,
  });
  await EscrowService.markPaymentPaid(init.reference, {
    status: 'success', amount: 650000, currency: 'NGN',
  });
  assert.equal(db.get(`walletLots/${soon.lot.id}`).remainingKobo, 0); // oldest-expiring spent first
  assert.equal(db.get(`walletLots/${later.lot.id}`).remainingKobo, 200000);

  // Backdate the remaining lot past expiry: balance drops, expire entry lands.
  db.seed(`walletLots/${later.lot.id}`, {
    ...db.get(`walletLots/${later.lot.id}`),
    expiresAt: new Date(Date.now() - 1000).toISOString(),
  });
  const wallet = await WalletService.getWallet('client1');
  assert.equal(wallet.available_kobo, 0);
  const history = await WalletService.getHistory('client1');
  assert.ok(history.rows.some((r) => r.type === 'expire' && r.amount_kobo === 200000));
  assert.ok(history.rows.some((r) => r.type === 'debit' && r.amount_kobo === 400000));
});

function seedDispute({ outcomeSetup }) {
  seedJob('job1', { escrowStatus: 'HELD', paymentReference: 'ref1', openDisputeId: 'dsp1' });
  db.seed('payments/ref1', {
    reference: 'ref1', jobId: 'job1', clientId: 'client1', artisanId: 'artisan1',
    jobValue: 10000, platformFee: 500, commission: 1000, artisanLabor: 9000,
    amount: 10500, grossTotalKobo: 1050000,
    promoCode: 'SAVE', promoDiscountKobo: 100000, walletAppliedKobo: 200000,
    cashDueKobo: 750000, cashPaidKobo: 750000, fundingSource: 'mixed',
    currency: 'NGN', status: 'paid', escrowStatus: 'HELD',
    proformaDisbursedTotal: outcomeSetup.disbursedNaira, paidAt: new Date(),
  });
  db.seed('disputes/dsp1', {
    jobId: 'job1', clientId: 'client1', artisanId: 'artisan1', paymentReference: 'ref1',
    openedBy: 'client1', openedByRole: 'client', reasonCategory: 'work_not_done',
    description: 'Work was not done at all', evidence: [], responses: [],
    status: 'open', decision: null, execution: null, executionError: null,
    audit: [], createdAt: new Date(), updatedAt: new Date(),
  });
}

test('dispute refund with disbursement splits cash/wallet and extinguishes promo', async () => {
  seed();
  seedDispute({ outcomeSetup: { disbursedNaira: 2000 } });
  // Entitlement = gross 1,050,000 − disbursed 200,000 − promo 100,000 = 750,000
  // = wallet re-credit 200,000 + cash 550,000.
  const result = await DisputeService.decide('dsp1', 'admin1', {
    outcome: 'refund', reason: 'Work not done',
  });
  assert.equal(result.status, 'resolved_refund');
  assert.equal(result.decision.clientAmountKobo, 750000);
  assert.equal(refunds.length, 1);
  assert.equal(refunds[0].amountInKobo, 550000);
  assert.equal((await WalletService.getWallet('client1')).available_kobo, 200000);
  const payment = db.get('payments/ref1');
  assert.equal(payment.refundCashKobo, 550000);
  assert.equal(payment.refundWalletKobo, 200000);
  assert.equal(payment.promoExtinguishedKobo, 100000);
});

test('dispute split: client share unchanged by promo, wallet portion re-credited first', async () => {
  seed();
  seedDispute({ outcomeSetup: { disbursedNaira: 0 } });
  // Distributable ₦9,000; artisan ₦3,000, client ₦6,000 = wallet 2,000 + cash 4,000.
  const result = await DisputeService.decide('dsp1', 'admin1', {
    outcome: 'split', reason: 'Partial work', artisan_amount: 3000,
  });
  assert.equal(result.status, 'resolved_split');
  assert.equal(transfers[0].amountInKobo, 300000);
  assert.equal(refunds[0].amountInKobo, 400000);
  assert.equal((await WalletService.getWallet('client1')).available_kobo, 200000);
  assert.equal(db.get('payments/ref1').promoExtinguishedKobo, 0);
});

test('referral reward auto-credits wallet when configured, tracking-only at zero', async () => {
  seed();
  db.seed('users/referrer', { uid: 'referrer', role: 'client' });
  db.seed('users/newclient', {
    uid: 'newclient', role: 'client', referredByUid: 'referrer', referredByCode: 'ART-TESTTEST',
  });
  seedJob('jobFirst', { clientId: 'newclient', status: 'completed', escrowStatus: 'RELEASED', paymentReference: 'ref-first' });
  db.seed('payments/ref-first', {
    reference: 'ref-first', jobId: 'jobFirst', clientId: 'newclient', artisanId: 'artisan1',
    jobValue: 10000, amount: 10500, status: 'paid', escrowStatus: 'RELEASED', releasedAt: new Date(),
  });
  process.env.REFERRAL_REWARD_KOBO = '100000';
  try {
    const result = await ReferralsService.maybeQualifyReferral('newclient', 'jobFirst');
    assert.equal(result.qualified, true);
    assert.equal(result.rewardCredited, true);
    assert.equal(db.get('users/newclient').referralRewardStatus, 'credited');
    assert.equal((await WalletService.getWallet('referrer')).available_kobo, 100000);
    // Idempotent: qualifying again never credits twice.
    await ReferralsService.maybeQualifyReferral('newclient', 'jobFirst');
    assert.equal((await WalletService.getWallet('referrer')).available_kobo, 100000);
  } finally {
    delete process.env.REFERRAL_REWARD_KOBO;
  }

  seed();
  db.seed('users/referrer', { uid: 'referrer', role: 'client' });
  db.seed('users/newclient', {
    uid: 'newclient', role: 'client', referredByUid: 'referrer', referredByCode: 'ART-TESTTEST',
  });
  seedJob('jobFirst', { clientId: 'newclient', status: 'completed', escrowStatus: 'RELEASED', paymentReference: 'ref-first' });
  db.seed('payments/ref-first', {
    reference: 'ref-first', jobId: 'jobFirst', clientId: 'newclient', artisanId: 'artisan1',
    jobValue: 10000, amount: 10500, status: 'paid', escrowStatus: 'RELEASED', releasedAt: new Date(),
  });
  const tracked = await ReferralsService.maybeQualifyReferral('newclient', 'jobFirst');
  assert.equal(tracked.qualified, true);
  assert.equal(tracked.rewardCredited, false);
  assert.equal(db.get('users/newclient').referralRewardStatus, 'tracking_only');
  assert.equal((await WalletService.getWallet('referrer')).available_kobo, 0);
});

test('admin guards, promo CRUD, grant audit, wallet + validate endpoints', async () => {
  seed(); seedJob('job1');
  let res = await call('POST', '/api/admin/promos', 'tok-client', { code: 'X1X', type: 'fixed', amount_kobo: 1000 });
  assert.equal(res.status, 403);
  res = await call('POST', '/api/admin/wallet/grant', 'tok-client', { uid: 'client1', amount_kobo: 1000, reason: 'x' });
  assert.equal(res.status, 403);
  res = await call('GET', '/api/wallet/me', null);
  assert.equal(res.status, 401);

  res = await call('POST', '/api/admin/promos', 'tok-admin', {
    code: 'WELCOME', type: 'percent', percent: 10, first_job_only: true,
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.promo.code, 'WELCOME');
  res = await call('PATCH', '/api/admin/promos/WELCOME', 'tok-admin', { active: false });
  assert.equal(res.json.data.promo.active, false);
  res = await call('POST', '/api/promos/validate', 'tok-client', { job_id: 'job1', promo_code: 'WELCOME' });
  assert.equal(res.status, 409);
  assert.equal(res.json.code, 'PROMO_INACTIVE');
  await call('PATCH', '/api/admin/promos/WELCOME', 'tok-admin', { active: true });
  res = await call('POST', '/api/promos/validate', 'tok-client', { job_id: 'job1', promo_code: 'WELCOME' });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.promo.discount_kobo, 100000);

  res = await call('POST', '/api/admin/wallet/grant', 'tok-admin', { uid: 'client1', amount_kobo: 50000 });
  assert.equal(res.status, 400); // reason required
  res = await call('POST', '/api/admin/wallet/grant', 'tok-admin', {
    uid: 'client1', amount_naira: 500, reason: 'Goodwill credit',
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.amount_kobo, 50000);
  res = await call('GET', '/api/wallet/me', 'tok-client');
  assert.equal(res.json.data.available_kobo, 50000);
  res = await call('GET', '/api/wallet/me/history', 'tok-client');
  assert.equal(res.json.data.rows[0].type, 'credit');
  assert.equal(res.json.data.rows[0].reason, 'Goodwill credit');
  // Another user sees only their own (empty) wallet.
  res = await call('GET', '/api/wallet/me', 'tok-client2');
  assert.equal(res.json.data.available_kobo, 0);
});

test('analytics: promo reduces settled revenue; wallet issued/redeemed/expired/liability KPIs', async () => {
  seed();
  const now = new Date();
  seedJob('job1', { status: 'completed', escrowStatus: 'RELEASED', paymentReference: 'ref1', createdAt: now });
  db.seed('payments/ref1', {
    reference: 'ref1', jobId: 'job1', clientId: 'client1', artisanId: 'artisan1',
    jobValue: 10000, platformFee: 500, commission: 1000, artisanLabor: 9000,
    amount: 10500, grossTotalKobo: 1050000, promoCode: 'SAVE', promoDiscountKobo: 30000,
    walletAppliedKobo: 200000, cashDueKobo: 820000, cashPaidKobo: 820000,
    artisanNetLabor: 9000, proformaDisbursedTotal: 0,
    status: 'paid', escrowStatus: 'RELEASED', paidAt: now, releasedAt: now, createdAt: now,
  });
  db.seed('walletLedger/e1', { uid: 'client1', type: 'credit', amountKobo: 500000, createdAt: now });
  db.seed('walletLedger/e2', { uid: 'client1', type: 'debit', amountKobo: 200000, createdAt: now });
  db.seed('walletLedger/e3', { uid: 'client1', type: 'expire', amountKobo: 50000, createdAt: now });
  db.seed('walletLedger/e4', { uid: 'client1', type: 'refund_credit', amountKobo: 20000, createdAt: now });
  db.seed('walletLots/lot1', {
    uid: 'client1', remainingKobo: 270000, reservedKobo: 20000,
    expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
  });
  const analytics = await AdminAnalyticsService.getAnalytics({});
  // Revenue = fee 50,000 + commission 100,000 − promo 30,000.
  assert.equal(analytics.kpis.platform_revenue.kobo, 120000);
  assert.equal(analytics.kpis.promo_discounts.kobo, 30000);
  assert.equal(analytics.kpis.promo_discounts.count, 1);
  assert.equal(analytics.kpis.wallet_credits_issued.kobo, 500000);
  assert.equal(analytics.kpis.wallet_credits_redeemed.kobo, 200000);
  assert.equal(analytics.kpis.wallet_credits_expired.kobo, 50000);
  assert.equal(analytics.kpis.wallet_refund_credits.kobo, 20000);
  assert.equal(analytics.kpis.wallet_liability_current.kobo, 270000);
  assert.equal(analytics.kpis.wallet_liability_current.available_kobo, 250000);
  assert.equal(analytics.kpis.wallet_liability_current.reserved_kobo, 20000);
});

test('re-checkout same job supersedes own promo hold + wallet reservation', async () => {
  seed(); seedJob('job1');
  await seedPromo({ code: 'FIRST10', type: 'percent', percent: 10, first_job_only: true, per_user_limit: 1, total_limit: 1 });
  await WalletService.grantCredit({ uid: 'client1', amountKobo: 300000, reason: 'grant', source: 'admin_grant' });
  const first = await EscrowService.initializeEscrow({
    jobId: 'job1', clientUid: 'client1', email: 'client@example.com',
    promoCode: 'FIRST10', walletAmountKobo: 300000,
  });
  // Abandon and restart checkout for the same job: own hold/reservation
  // must not block the new attempt.
  const second = await EscrowService.initializeEscrow({
    jobId: 'job1', clientUid: 'client1', email: 'client@example.com',
    promoCode: 'FIRST10', walletAmountKobo: 300000,
  });
  // Identical re-checkout reuses the pending reference (idempotent
  // initialize); hold/reservation are not double-counted.
  assert.equal(second.reference, first.reference);
  assert.equal(db.get(`payments/${first.reference}`).status, 'pending');
  assert.equal(db.get('promoCodes/FIRST10').heldCount, 1);
  const wallet = await WalletService.getWallet('client1');
  assert.equal(wallet.reserved_kobo, 300000);
  assert.equal(wallet.available_kobo, 0);
  const paid = await EscrowService.markPaymentPaid(second.reference, {
    status: 'success', amount: 1050000 - 100000 - 300000, currency: 'NGN',
  });
  assert.equal(paid.escrowStatus, 'HELD');
  assert.equal(db.get('promoCodes/FIRST10').redeemedCount, 1);
});
