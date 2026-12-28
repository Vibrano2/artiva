process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.FRONTEND_URL = 'https://artiva.example';
delete process.env.WHATSAPP_ACCESS_TOKEN;
delete process.env.WHATSAPP_PHONE_NUMBER_ID;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { PaystackService } = require('../src/services/paystack');
const ArtivaPro = require('../src/services/artivaPro');
const { EscrowService } = require('../src/services/escrow');
const { DisputeService } = require('../src/services/disputes');
const { EarningsService } = require('../src/services/earnings');
const { AdminAnalyticsService } = require('../src/services/adminAnalytics');
const { MatchingService } = require('../src/services/matching');
const Quotes = require('../src/services/quotes');
const Catalogue = require('../src/services/catalogue');
const Notifications = require('../src/services/notifications');

const USERS = {
  'tok-admin': { uid: 'admin1', email: 'admin@example.com', admin: true, adminRoles: ['super_admin'] },
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-artisan': { uid: 'artisan1', email: 'artisan1@example.com' },
  'tok-artisan2': { uid: 'artisan2', email: 'artisan2@example.com' },
};
const DAY = 24 * 60 * 60 * 1000;
const iso = (offsetDays) => new Date(Date.now() + offsetDays * DAY).toISOString();

let db; let server; let base;
let transfers; let refunds; let verifyOverride;

function stubPaystack() {
  transfers = []; refunds = []; verifyOverride = null;
  PaystackService.initializePayment = async ({ reference, amountInKobo }) => ({
    authorization_url: `https://paystack.example/${reference}`,
    access_code: 'access_test',
    reference, amount: amountInKobo,
  });
  PaystackService.verifyTransaction = async (reference) => {
    if (verifyOverride) return verifyOverride(reference);
    const payment = db.get(`proPayments/${reference}`) || db.get(`payments/${reference}`);
    return {
      status: 'success', reference, currency: 'NGN', id: 4242,
      amount: payment ? Number(payment.amountKobo ?? Math.round(payment.amount * 100)) : 0,
      customer: { customer_code: 'CUS_test', email: payment?.email || 'artisan1@example.com' },
    };
  };
  PaystackService.initiateTransfer = async (args) => {
    transfers.push(args);
    return { status: 'success', transfer_code: `TRF_${transfers.length}` };
  };
  PaystackService.refundTransaction = async (args) => { refunds.push(args); return { status: true }; };
  PaystackService.resolveAccount = async ({ accountNumber }) => (
    { account_number: accountNumber, account_name: 'Resolved Name' }
  );
  PaystackService.createTransferRecipient = async () => ({ recipient_code: 'RCP_fake' });
  PaystackService.disableSubscription = async () => ({ status: true });
}

function seedArtisan(id, overrides = {}) {
  db.seed(`users/${id}`, { uid: id, role: 'artisan', email: `${id}@example.com`, first_name: id });
  db.seed(`artisanProfiles/${id}`, {
    uid: id, name: `Artisan ${id}`, first_name: id, trade: 'Plumbing',
    isVerified: true, verified: true, is_available: true, available: true,
    reputation_score: 0, completed_jobs: 0, profileViews: 0,
    catalogueOptIn: true,
    ...overrides,
  });
  db.seed(`privateArtisans/${id}`, {
    uid: id, bankDetails: { accountNumber: '0123456789', bankCode: '001', recipientCode: 'RCP_fake' },
  });
}

function seedSubscription(id, overrides = {}) {
  const sub = {
    artisanId: id, plan: 'pro', status: 'active', source: 'paystack',
    email: `${id}@example.com`,
    currentPeriodStart: iso(-1), currentPeriodEnd: iso(29),
    graceEndsAt: iso(36), cancelAtPeriodEnd: false,
    ...overrides,
  };
  db.seed(`proSubscriptions/${id}`, sub);
  const profile = db.get(`artisanProfiles/${id}`) || {};
  db.seed(`artisanProfiles/${id}`, { ...profile, artivaPro: ArtivaPro.mirrorOf(sub) });
  return sub;
}

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  Notifications._resetForTests();
  stubPaystack();
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
  delete process.env.ARTIVA_PRO_PRICE_KOBO;
  delete process.env.ARTIVA_PRO_COMMISSION_PERCENT;
  delete process.env.ARTIVA_PRO_GRACE_DAYS;
  delete process.env.ARTIVA_PRO_PERIOD_DAYS;
  delete process.env.ARTIVA_PRO_EXTRA_INVITES;
  delete process.env.ARTIVA_PRO_RANKING_BOOST;
  delete process.env.ARTIVA_PRO_PAYSTACK_PLAN_CODE;
  delete process.env.CATALOGUE_INVITE_LIMIT;
  db.seed('users/admin1', { uid: 'admin1', role: 'admin', email: 'admin@example.com' });
  db.seed('users/client1', { uid: 'client1', role: 'client', email: 'client@example.com', first_name: 'Ada' });
  seedArtisan('artisan1');
  seedArtisan('artisan2');
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use('/api/pro', require('../src/routes/pro'));
  app.use('/api/payments', require('../src/routes/payments'));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code, details: err.details,
  }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(method, path, { token, body, rawBody, headers = {} } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: rawBody !== undefined ? rawBody : (body === undefined ? undefined : JSON.stringify(body)),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const auditEntries = (action) => [...db.store.entries()]
  .filter(([p, v]) => p.startsWith('proAuditLog/') && (!action || v.action === action))
  .map(([, v]) => v);

test('unconfigured: state is honest (no invented price) and checkout 503s', async () => {
  seed();
  let res = await call('GET', '/api/pro/state', { token: 'tok-artisan' });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.subscribe_enabled, false);
  assert.equal(res.json.data.price_kobo, null);
  assert.equal(res.json.data.price_naira, null);
  assert.equal(res.json.data.unavailable_reason, 'price_not_set');
  assert.equal(res.json.data.subscription.plan, 'free');
  assert.equal(res.json.data.benefits.commission_percent, 7);
  assert.equal(res.json.data.benefits.free_commission_percent, 10);

  res = await call('POST', '/api/pro/checkout', { token: 'tok-artisan', body: {} });
  assert.equal(res.status, 503);
  assert.equal(res.json.code, 'PRO_NOT_CONFIGURED');

  // Price set but Paystack missing: still fail-closed, different reason.
  process.env.ARTIVA_PRO_PRICE_KOBO = '500000';
  delete process.env.PAYSTACK_SECRET_KEY;
  res = await call('GET', '/api/pro/state', { token: 'tok-artisan' });
  assert.equal(res.json.data.subscribe_enabled, false);
  assert.equal(res.json.data.unavailable_reason, 'paystack_not_configured');
  res = await call('POST', '/api/pro/checkout', { token: 'tok-artisan', body: {} });
  assert.equal(res.status, 503);
});

test('checkout + verify activates once; replay and other-artisan verify cannot re-apply', async () => {
  seed();
  process.env.ARTIVA_PRO_PRICE_KOBO = '500000'; // ₦5,000
  const checkout = await call('POST', '/api/pro/checkout', { token: 'tok-artisan', body: {} });
  assert.equal(checkout.status, 200, JSON.stringify(checkout.json));
  assert.match(checkout.json.reference, /^artiva_pro_/);
  assert.equal(checkout.json.data.amount_kobo, 500000);
  assert.ok(checkout.json.authorization_url);

  const other = await call('GET', `/api/pro/verify/${checkout.json.reference}`, { token: 'tok-artisan2' });
  assert.equal(other.status, 403);

  const verified = await call('GET', `/api/pro/verify/${checkout.json.reference}`, { token: 'tok-artisan' });
  assert.equal(verified.status, 200, JSON.stringify(verified.json));
  assert.equal(verified.json.data.status, 'success');
  assert.equal(verified.json.data.subscription.status, 'active');
  assert.equal(verified.json.data.subscription.entitled, true);
  const periodEnd = db.get('proSubscriptions/artisan1').currentPeriodEnd;
  assert.ok(new Date(periodEnd) > new Date(Date.now() + 29 * DAY));
  assert.equal(ArtivaPro.profileProEntitled(db.get('artisanProfiles/artisan1')), true);

  const replay = await call('GET', `/api/pro/verify/${checkout.json.reference}`, { token: 'tok-artisan' });
  assert.equal(replay.json.data.already_applied, true);
  assert.equal(db.get('proSubscriptions/artisan1').currentPeriodEnd, periodEnd);

  // Amount mismatch never activates.
  const checkout2 = await call('POST', '/api/pro/checkout', { token: 'tok-artisan2', body: {} });
  verifyOverride = (reference) => ({
    status: 'success', reference, currency: 'NGN', amount: 100, id: 1,
  });
  const bad = await call('GET', `/api/pro/verify/${checkout2.json.reference}`, { token: 'tok-artisan2' });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.code, 'AMOUNT_MISMATCH');
  assert.equal(db.get('proSubscriptions/artisan2'), undefined);
});

test('webhook: bad signature 401; valid Pro charge applies once, replay deduped', async () => {
  seed();
  process.env.ARTIVA_PRO_PRICE_KOBO = '500000';
  const checkout = await call('POST', '/api/pro/checkout', { token: 'tok-artisan', body: {} });
  const reference = checkout.json.reference;
  const payload = JSON.stringify({
    event: 'charge.success',
    data: {
      reference, amount: 500000, currency: 'NGN', status: 'success', id: 99,
      metadata: { type: 'artiva_pro', artisanId: 'artisan1' },
      customer: { customer_code: 'CUS_test', email: 'artisan1@example.com' },
    },
  });
  const bad = await call('POST', '/api/payments/webhook', {
    rawBody: payload, headers: { 'x-paystack-signature': 'deadbeef' },
  });
  assert.equal(bad.status, 401);
  assert.equal(db.get('proSubscriptions/artisan1'), undefined);

  const signature = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY)
    .update(payload).digest('hex');
  const ok = await call('POST', '/api/payments/webhook', {
    rawBody: payload, headers: { 'x-paystack-signature': signature },
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.processed, true);
  const periodEnd = db.get('proSubscriptions/artisan1').currentPeriodEnd;
  assert.equal(db.get('proSubscriptions/artisan1').status, 'active');
  // Not treated as an escrow payment.
  assert.equal(db.get(`payments/${reference}`), undefined);

  const replay = await call('POST', '/api/payments/webhook', {
    rawBody: payload, headers: { 'x-paystack-signature': signature },
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.json.deduped, true);
  assert.equal(db.get('proSubscriptions/artisan1').currentPeriodEnd, periodEnd);
});

test('lifecycle: grace keeps benefits, expiry downgrades without deleting data, cancel to period end', async () => {
  seed();
  db.seed('jobs/keepme', { clientId: 'client1', artisanId: 'artisan1', status: 'completed', budget: 10000 });
  // Period ended yesterday, grace runs 6 more days.
  seedSubscription('artisan1', { currentPeriodEnd: iso(-1), graceEndsAt: iso(6) });
  let res = await call('GET', '/api/pro/state', { token: 'tok-artisan' });
  assert.equal(res.json.data.subscription.status, 'past_due');
  assert.equal(res.json.data.subscription.entitled, true);
  assert.equal((await ArtivaPro.commissionForArtisan('artisan1')).commissionPercent, 7);
  assert.equal(db.get('proSubscriptions/artisan1').status, 'past_due'); // persisted

  // Grace over: expired, Free terms, data intact.
  seedSubscription('artisan1', {
    status: 'past_due', currentPeriodEnd: iso(-10), graceEndsAt: iso(-3),
  });
  res = await call('GET', '/api/pro/state', { token: 'tok-artisan' });
  assert.equal(res.json.data.subscription.status, 'expired');
  assert.equal(res.json.data.subscription.plan, 'free');
  assert.equal((await ArtivaPro.commissionForArtisan('artisan1')).commissionPercent, 10);
  assert.ok(db.get('artisanProfiles/artisan1'));
  assert.ok(db.get('jobs/keepme'));
  assert.equal(ArtivaPro.profileProEntitled(db.get('artisanProfiles/artisan1')), false);

  // Cancel active: entitled until period end, then expired.
  seedSubscription('artisan2');
  res = await call('POST', '/api/pro/cancel', { token: 'tok-artisan2', body: {} });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.data.subscription.status, 'cancelled');
  assert.equal(res.json.data.subscription.entitled, true);
  assert.equal((await ArtivaPro.commissionForArtisan('artisan2')).commissionPercent, 7);
  const sub = db.get('proSubscriptions/artisan2');
  seedSubscription('artisan2', {
    ...sub, currentPeriodEnd: iso(-1), graceEndsAt: iso(6),
  });
  res = await call('GET', '/api/pro/state', { token: 'tok-artisan2' });
  assert.equal(res.json.data.subscription.status, 'expired');
  assert.equal(res.json.data.subscription.entitled, false);

  // Cron sweep transitions and is idempotent.
  seedSubscription('artisan1', { currentPeriodEnd: iso(-10), graceEndsAt: iso(-3) });
  const sweep = await ArtivaPro.runProTasks();
  assert.equal(sweep.transitioned, 1);
  assert.equal(db.get('proSubscriptions/artisan1').status, 'expired');
  assert.equal((await ArtivaPro.runProTasks()).transitioned, 0);
});

test('invoice.payment_failed webhook moves to past_due with grace', async () => {
  seed();
  seedSubscription('artisan1', { paystackSubscriptionCode: 'SUB_test' });
  const payload = JSON.stringify({
    event: 'invoice.payment_failed',
    data: {
      subscription: { subscription_code: 'SUB_test' },
      customer: { email: 'artisan1@example.com' },
    },
  });
  const signature = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY)
    .update(payload).digest('hex');
  const res = await call('POST', '/api/payments/webhook', {
    rawBody: payload, headers: { 'x-paystack-signature': signature },
  });
  assert.equal(res.status, 200);
  assert.equal(db.get('proSubscriptions/artisan1').status, 'past_due');
  assert.equal((await ArtivaPro.commissionForArtisan('artisan1')).entitled, true);
});

test('admin grant/revoke: reason required, audit-logged, list counts, non-admin blocked', async () => {
  seed();
  let res = await call('POST', '/api/admin/pro-subscriptions/artisan1/grant', {
    token: 'tok-artisan', body: { reason: 'self grant attempt' },
  });
  assert.equal(res.status, 403);

  res = await call('POST', '/api/admin/pro-subscriptions/artisan1/grant', {
    token: 'tok-admin', body: {},
  });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'REASON_REQUIRED');

  res = await call('POST', '/api/admin/pro-subscriptions/artisan1/grant', {
    token: 'tok-admin', body: { reason: 'Launch partner comp', days: 30 },
  });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.data.subscription.status, 'active');
  assert.equal(res.json.data.subscription.comped, true);
  assert.equal((await ArtivaPro.commissionForArtisan('artisan1')).commissionPercent, 7);
  const grants = auditEntries('admin_grant');
  assert.equal(grants.length, 1);
  assert.equal(grants[0].actorUid, 'admin1');
  assert.equal(grants[0].reason, 'Launch partner comp');

  res = await call('GET', '/api/admin/pro-subscriptions', { token: 'tok-admin' });
  assert.equal(res.json.data.counts.entitled, 1);
  assert.equal(res.json.data.subscriptions[0].artisan_id, 'artisan1');
  // Email token / secrets never leak in admin views.
  assert.equal(JSON.stringify(res.json).includes('paystackEmailToken'), false);

  res = await call('POST', '/api/admin/pro-subscriptions/artisan1/revoke', {
    token: 'tok-admin', body: { reason: 'Comp ended early' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.subscription.status, 'revoked');
  assert.equal(res.json.data.subscription.entitled, false);
  assert.equal((await ArtivaPro.commissionForArtisan('artisan1')).commissionPercent, 10);
  assert.equal(auditEntries('admin_revoke')[0].reason, 'Comp ended early');
  assert.ok(db.get('artisanProfiles/artisan1')); // downgrade deletes nothing

  res = await call('POST', '/api/admin/pro-subscriptions/artisan1/revoke', {
    token: 'tok-admin', body: { reason: 'again' },
  });
  assert.equal(res.status, 409);
});

async function fundJob(jobId, artisanId, jobValue = 100000) {
  db.seed(`jobs/${jobId}`, {
    clientId: 'client1', artisanId, trade: 'Plumbing', budget: jobValue,
    locked_job_value: jobValue, status: 'matched', escrowStatus: 'unfunded',
  });
  const init = await EscrowService.initializeEscrow({
    jobId, clientUid: 'client1', email: 'client@example.com',
  });
  const cashDueKobo = (jobValue + 500) * 100;
  await EscrowService.markPaymentPaid(init.reference, {
    status: 'success', currency: 'NGN', amount: cashDueKobo, id: 7,
  });
  return init.reference;
}

test('commission snapshot at confirmation: Pro 7% frozen after revoke; Free stays 10%', async () => {
  seed();
  seedSubscription('artisan1');
  const proRef = await fundJob('jobPro', 'artisan1');
  const proPayment = db.get(`payments/${proRef}`);
  assert.equal(proPayment.commissionPercent, 7);
  assert.equal(proPayment.commissionPlan, 'pro');
  assert.equal(proPayment.commission, 7000);
  assert.equal(proPayment.artisanLabor, 93000);
  assert.ok(proPayment.commissionSnapshotAt);
  assert.equal(db.get('jobs/jobPro').commissionPercent, 7);

  // Revoke after confirmation: held job must still settle at 7%.
  await ArtivaPro.adminRevoke('admin1', 'artisan1', { reason: 'test revoke' });
  await fb.db.collection('jobs').doc('jobPro').update({ status: 'completed' });
  const release = await EscrowService.releaseEscrowPayout('jobPro', { uid: 'client1', isAdmin: false });
  assert.equal(release.commission, 7000);
  assert.equal(release.commissionPercent, 7);
  assert.equal(release.artisanNetLabor, 93000);
  assert.equal(transfers.at(-1).amountInKobo, 9300000);

  // Free artisan unchanged.
  const freeRef = await fundJob('jobFree', 'artisan2');
  const freePayment = db.get(`payments/${freeRef}`);
  assert.equal(freePayment.commissionPercent, 10);
  assert.equal(freePayment.commissionPlan, 'free');
  assert.equal(freePayment.commission, 10000);
  assert.equal(freePayment.artisanLabor, 90000);
  await fb.db.collection('jobs').doc('jobFree').update({ status: 'completed' });
  const freeRelease = await EscrowService.releaseEscrowPayout('jobFree', { uid: 'client1', isAdmin: false });
  assert.equal(freeRelease.artisanNetLabor, 90000);
  assert.equal(transfers.at(-1).amountInKobo, 9000000);

  // Upgrade after confirmation does not rewrite a held Free job either.
  const lateRef = await fundJob('jobLate', 'artisan2');
  seedSubscription('artisan2');
  assert.equal(EscrowService.breakdownForPayment(db.get(`payments/${lateRef}`)).commissionPercent, 10);
});

test('dispute split/refund settle from the snapshot, not the live plan', async () => {
  seed();
  seedSubscription('artisan1');
  await fundJob('jobDispute', 'artisan1', 10000); // commission ₦700, distributable ₦9,300
  await ArtivaPro.adminRevoke('admin1', 'artisan1', { reason: 'downgrade before dispute' });
  const opened = await DisputeService.open({
    jobId: 'jobDispute', uid: 'client1', isAdmin: false,
    body: { reason_category: 'work_quality', description: 'The work was left unfinished.' },
  });
  assert.equal(opened.money.commission, 700);
  assert.equal(opened.money.commissionPercent, 7);
  assert.equal(opened.money.distributable, 9300);
  assert.equal(opened.money.maxRefund, 10500); // fee + commission returned on refund

  const decided = await DisputeService.decide(opened.id, 'admin1', {
    outcome: 'split', artisan_percent: 50, reason: 'Half the work was done.',
  });
  assert.equal(decided.decision.artisanAmount, 4650);
  assert.equal(decided.decision.clientAmount, 4650);
  assert.equal(decided.decision.commissionPercent, 7);
  assert.equal(transfers.at(-1).amountInKobo, 465000);
  assert.equal(refunds.at(-1).amountInKobo, 465000);
});

test('earnings + admin analytics use snapshot commission and report Pro revenue', async () => {
  seed();
  const now = new Date();
  db.seed('jobs/jobPro', { clientId: 'client1', artisanId: 'artisan1', trade: 'Plumbing', status: 'completed', createdAt: now });
  db.seed('payments/refPro', {
    reference: 'refPro', jobId: 'jobPro', clientId: 'client1', artisanId: 'artisan1',
    jobValue: 100000, platformFee: 500, commission: 7000, commissionKobo: 700000,
    commissionPercent: 7, commissionPlan: 'pro', artisanLabor: 93000,
    artisanNetLabor: 93000, amount: 100500, currency: 'NGN',
    status: 'paid', escrowStatus: 'RELEASED', proformaDisbursedTotal: 0,
    paidAt: now, releasedAt: now, createdAt: now, updatedAt: now,
  });
  db.seed('jobs/jobFree', { clientId: 'client1', artisanId: 'artisan2', trade: 'Plumbing', status: 'completed', createdAt: now });
  db.seed('payments/refFree', {
    reference: 'refFree', jobId: 'jobFree', clientId: 'client1', artisanId: 'artisan2',
    jobValue: 100000, platformFee: 500, commission: 10000, commissionKobo: 1000000,
    commissionPercent: 10, commissionPlan: 'free', artisanLabor: 90000,
    artisanNetLabor: 90000, amount: 100500, currency: 'NGN',
    status: 'paid', escrowStatus: 'RELEASED', proformaDisbursedTotal: 0,
    paidAt: now, releasedAt: now, createdAt: now, updatedAt: now,
  });
  db.seed('proPayments/artiva_pro_x', {
    reference: 'artiva_pro_x', artisanId: 'artisan1', status: 'paid',
    amountKobo: 500000, paidAt: now,
  });
  seedSubscription('artisan1');

  const earnings = await EarningsService.artisanEarnings('artisan1');
  assert.equal(earnings.commission_deducted.kobo, 700000);
  assert.equal(earnings.total_earned.kobo, 9300000);

  const analytics = await AdminAnalyticsService.getAnalytics({});
  assert.equal(analytics.kpis.platform_revenue.commission.kobo, 1700000);
  assert.equal(analytics.kpis.artiva_pro.commission_from_pro_jobs.kobo, 700000);
  assert.equal(analytics.kpis.artiva_pro.commission_from_free_jobs.kobo, 1000000);
  assert.equal(analytics.kpis.artiva_pro.revenue.kobo, 500000);
  assert.equal(analytics.kpis.artiva_pro.subscriptions_entitled, 1);
});

test('ranking boost reorders eligible artisans; chip fields only while entitled', async () => {
  seed();
  const baseScore = MatchingService.calculatePriorityScore({
    avgRating: 4, completedJobs: 10, isVerified: true,
  });
  const proScore = MatchingService.calculatePriorityScore({
    avgRating: 4, completedJobs: 10, isVerified: true, isPro: true,
  });
  assert.equal(Math.round((proScore - baseScore) * 1000) / 1000, 0.05);

  seedArtisan('freeTop', { reputation_score: 4, completed_jobs: 10 });
  seedArtisan('proSame', { reputation_score: 4, completed_jobs: 10 });
  seedSubscription('proSame');
  db.seed('jobs/jobMatch', {
    clientId: 'client1', trade: 'Plumbing', status: 'open', budget: 10000,
  });
  const matches = await MatchingService.getMatchingArtisans('jobMatch');
  const ids = matches.map((m) => m.artisan.uid);
  assert.ok(ids.indexOf('proSame') < ids.indexOf('freeTop'), ids.join(','));
  const proMatch = matches.find((m) => m.artisan.uid === 'proSame');
  assert.equal(proMatch.artisan.is_pro, true);
  assert.equal(proMatch.artisan.plan, 'pro');
  const freeMatch = matches.find((m) => m.artisan.uid === 'freeTop');
  assert.equal(freeMatch.artisan.is_pro, false);

  // Expired Pro loses boost + chip (mirror dates in the past).
  seedSubscription('proSame', { status: 'expired', currentPeriodEnd: iso(-10), graceEndsAt: iso(-3) });
  const after = await MatchingService.getMatchingArtisans('jobMatch');
  assert.equal(after.find((m) => m.artisan.uid === 'proSame').artisan.is_pro, false);
});

test('extra invite slots: beyond base cap only Pro artisans, quotes + catalogue', async () => {
  seed();
  for (const id of ['free1', 'free2', 'free3']) {
    seedArtisan(id, { reputation_score: 5, completed_jobs: 50 });
  }
  for (const id of ['pro1', 'pro2']) {
    seedArtisan(id, { reputation_score: 0, completed_jobs: 0 });
    seedSubscription(id);
  }
  // Quote round, base cap 2 (+2 Pro-only extra slots).
  db.seed('jobs/jobQuotes', {
    clientId: 'client1', trade: 'Plumbing', status: 'open', mode: 'quotes',
    budget: 10000, quoteInviteLimit: 2, quoteDeadline: new Date(Date.now() + DAY),
  });
  const job = db.get('jobs/jobQuotes');
  const { invited } = await Quotes.inviteForNewJob('jobQuotes', job, []);
  assert.equal(invited.length, 4, invited.join(','));
  assert.ok(invited.includes('pro1') && invited.includes('pro2'));
  // Base cap (2) filled by Free artisans; the two extra slots went to Pro
  // artisans only — no third Free artisan was invited.
  assert.equal(invited.filter((id) => id.startsWith('free')).length, 2, invited.join(','));

  // Catalogue booking, base cap 2 via env.
  process.env.CATALOGUE_INVITE_LIMIT = '2';
  db.seed('jobs/jobCat', {
    clientId: 'client1', trade: 'Plumbing', status: 'open', mode: 'catalogue',
    catalogueServiceId: 'plumbing-fix', catalogueCity: null,
    catalogueSnapshot: { title: 'Plumbing fix', totalPrice: 10000 },
    catalogueDeadline: new Date(Date.now() + DAY),
  });
  const service = {
    slug: 'plumbing-fix', title: 'Plumbing fix', trade: 'Plumbing',
    durationMinutes: 60, citiesServed: [],
  };
  const catInvited = await Catalogue.inviteForJob('jobCat', db.get('jobs/jobCat'), service);
  assert.equal(catInvited.length, 4, catInvited.join(','));
  assert.ok(catInvited.includes('pro1') && catInvited.includes('pro2'));
  assert.equal(catInvited.filter((id) => id.startsWith('free')).length, 2, catInvited.join(','));
});

test('profile analytics: Pro-only, own-only, real conversion math', async () => {
  seed();
  seedSubscription('artisan1');
  const profile = db.get('artisanProfiles/artisan1');
  db.seed('artisanProfiles/artisan1', { ...profile, profileViews: 100 });
  const today = new Date().toISOString().slice(0, 10);
  for (let i = 0; i < 3; i += 1) {
    db.seed(`profileViewDedupe/view${i}`, { artisanId: 'artisan1', day: today });
  }
  for (let i = 0; i < 4; i += 1) {
    db.seed(`jobs/profileJob${i}`, {
      clientId: 'client1', artisanId: 'artisan1', trade: 'Plumbing',
      status: i < 2 ? 'completed' : 'matched',
      source: 'public_profile', sourceArtisanId: 'artisan1', createdAt: new Date(),
    });
  }
  const res = await call('GET', '/api/pro/profile-analytics', { token: 'tok-artisan' });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.data.views.total, 100);
  assert.equal(res.json.data.views.last_30_days, 3);
  assert.equal(res.json.data.bookings.from_profile, 4);
  assert.equal(res.json.data.conversion_percent, 4);

  // Another artisan's analytics are never returned.
  const other = await call('GET', '/api/pro/profile-analytics?artisan_id=artisan1', { token: 'tok-artisan2' });
  assert.equal(other.status, 403);
  // Free artisan: locked with honest code.
  const free = await call('GET', '/api/pro/profile-analytics', { token: 'tok-artisan2' });
  assert.equal(free.status, 403);
  assert.equal(free.json.code, 'PRO_REQUIRED');
});
