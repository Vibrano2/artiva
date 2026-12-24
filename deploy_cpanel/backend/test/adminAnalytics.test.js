process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { PaystackService } = require('../src/services/paystack');

// No live provider calls: stub transfers/refunds for retry tests.
PaystackService.initiateTransfer = async () => ({ status: 'success', transfer_code: 'TRF_test' });
PaystackService.refundTransaction = async () => ({ status: 'success' });

const USERS = {
  'tok-admin': { uid: 'admin1', email: 'admin@example.com' },
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-artisan': { uid: 'artisan1', phone_number: '+2348000000001' },
};

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const ago = (ms) => new Date(Date.now() - ms);
const ahead = (ms) => new Date(Date.now() + ms);

let db; let server; let base;

function freshDb() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
}

function seedJob(id, fields) {
  db.seed(`jobs/${id}`, {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electricians',
    title: `Job ${id}`, description: 'Work', budget: 10000, status: 'open',
    escrowStatus: 'unfunded', location: 'Life Camp (Abuja)',
    createdAt: ago(2 * DAY), updatedAt: ago(2 * DAY), ...fields,
  });
}

function seedPayment(jobId, fields) {
  db.seed(`payments/ref-${jobId}`, {
    reference: `ref-${jobId}`, jobId, clientId: 'client1', artisanId: 'artisan1',
    currency: 'NGN', status: 'paid', createdAt: ago(2 * DAY), paidAt: ago(2 * DAY),
    jobValue: 10000, platformFee: 500, commission: 1000, artisanLabor: 9000,
    amount: 10500, proformaDisbursedTotal: 0, ...fields,
  });
}

function seedAnalytics() {
  freshDb();
  // Users / artisans / referrals.
  db.seed('users/client1', { uid: 'client1', role: 'client', createdAt: ago(2 * DAY) });
  db.seed('users/client2', { uid: 'client2', role: 'client', createdAt: ago(40 * DAY) });
  db.seed('users/ref1', {
    uid: 'ref1', role: 'client', createdAt: ago(90 * DAY),
    referredByUid: 'client1', referredAt: ago(2 * DAY), referralQualifiedAt: ago(1 * DAY),
  });
  db.seed('artisanProfiles/artisan1', {
    uid: 'artisan1', name: 'Bola Ade', trade: 'Electricians', isVerified: true,
    verificationStatus: 'approved', createdAt: ago(2 * DAY), verifiedAt: ago(2 * DAY),
  });
  db.seed('artisanProfiles/artisan2', {
    uid: 'artisan2', name: 'Chidi Obi', trade: 'Plumbers', isVerified: true,
    verificationStatus: 'approved', createdAt: ago(40 * DAY), verifiedAt: ago(40 * DAY),
  });

  // A: released in period. Value 10,000, fee 500, commission 1,000, net 7,000.
  seedJob('jobA', {
    status: 'completed', escrowStatus: 'RELEASED', paymentReference: 'ref-jobA',
    createdAt: ago(5 * DAY), completedAt: ago(2 * DAY), updatedAt: ago(2 * DAY),
  });
  seedPayment('jobA', {
    escrowStatus: 'RELEASED', proformaDisbursedTotal: 2000, artisanNetLabor: 7000,
    paidAt: ago(4 * DAY), releasedAt: ago(2 * DAY), createdAt: ago(4 * DAY),
  });
  // B: split settled in period. Value 20,000 -> 9,000 artisan / 9,000 client,
  // fee + commission kept.
  seedJob('jobB', {
    trade: 'Plumbers', location: 'Wuse (Abuja)', budget: 20000,
    status: 'completed', escrowStatus: 'SPLIT_SETTLED', paymentReference: 'ref-jobB',
    createdAt: ago(6 * DAY), completedAt: ago(3 * DAY), updatedAt: ago(3 * DAY),
  });
  seedPayment('jobB', {
    jobValue: 20000, commission: 2000, artisanLabor: 18000, amount: 20500,
    escrowStatus: 'SPLIT_SETTLED', paidAt: ago(5 * DAY), createdAt: ago(5 * DAY),
    disputeSettlement: {
      disputeId: 'dispB', outcome: 'split', artisanAmount: 9000, clientAmount: 9000,
      decidedAt: ago(3 * DAY).toISOString(),
    },
  });
  // C: refunded in period — in GMV, no revenue, fee+commission returned.
  seedJob('jobC', {
    status: 'refunded', escrowStatus: 'REFUNDED', paymentReference: 'ref-jobC',
    budget: 6000, createdAt: ago(4 * DAY), updatedAt: ago(1 * DAY),
  });
  seedPayment('jobC', {
    jobValue: 6000, commission: 600, artisanLabor: 5400, amount: 6500,
    status: 'refunded', escrowStatus: 'REFUNDED',
    paidAt: ago(4 * DAY), refundedAt: ago(1 * DAY), createdAt: ago(4 * DAY),
  });
  // D: held. Gross held = 5,500 paid - 1,000 proforma = 4,500.
  seedJob('jobD', {
    status: 'in_progress', escrowStatus: 'HELD', paymentReference: 'ref-jobD',
    budget: 5000, createdAt: ago(2 * DAY),
  });
  seedPayment('jobD', {
    jobValue: 5000, commission: 500, artisanLabor: 4500, amount: 5500,
    escrowStatus: 'HELD', proformaDisbursedTotal: 1000,
  });
  // E: released in previous period. Value 8,000, revenue 1,300.
  seedJob('jobE', {
    status: 'completed', escrowStatus: 'RELEASED', paymentReference: 'ref-jobE',
    budget: 8000, createdAt: ago(45 * DAY), completedAt: ago(40 * DAY), updatedAt: ago(40 * DAY),
  });
  seedPayment('jobE', {
    jobValue: 8000, commission: 800, artisanLabor: 7200, amount: 8500,
    escrowStatus: 'RELEASED', artisanNetLabor: 7200,
    paidAt: ago(44 * DAY), releasedAt: ago(40 * DAY), createdAt: ago(44 * DAY),
  });
  // F: legacy incomplete held payment — excluded from money, flagged.
  seedJob('jobF', { status: 'in_progress', escrowStatus: 'HELD', paymentReference: 'ref-jobF' });
  db.seed('payments/ref-jobF', {
    reference: 'ref-jobF', jobId: 'jobF', clientId: 'client1', artisanId: 'artisan1',
    currency: 'NGN', status: 'paid', amount: 3000, escrowStatus: 'HELD',
    createdAt: ago(2 * DAY), paidAt: ago(2 * DAY),
  });
  // G/H: quote rounds (one accepted, one open). I: rebook. J: cancelled.
  seedJob('jobG', {
    trade: 'Carpenters', mode: 'quotes', quoteStatus: 'accepted', status: 'matched',
    budget: 7000, createdAt: ago(3 * DAY),
  });
  db.seed('quotes/q1', { jobId: 'jobG', artisanId: 'artisan1', status: 'accepted', createdAt: ago(3 * DAY) });
  seedJob('jobH', {
    mode: 'quotes', quoteStatus: 'open', quoteDeadline: ahead(2 * HOUR),
    budget: 9000, createdAt: ago(1 * DAY),
  });
  seedJob('jobI', {
    rebookedFromJobId: 'jobA', createdAt: ago(1 * DAY),
    title: '=SUM(A1), "quoted"\nsecond line',
  });
  seedJob('jobJ', { status: 'cancelled', createdAt: ago(7 * DAY), updatedAt: ago(6 * DAY) });

  for (const [jobId, when] of [['jobA', 5], ['jobB', 6], ['jobC', 4]]) {
    db.seed(`matches/${jobId}_artisan1`, {
      matchId: `${jobId}_artisan1`, jobId, clientId: 'client1', artisanId: 'artisan1',
      status: 'accepted', createdAt: ago(when * DAY), updatedAt: ago(when * DAY),
    });
  }
  db.seed('disputes/dispB', {
    jobId: 'jobB', clientId: 'client1', artisanId: 'artisan1', status: 'resolved_split',
    category: 'quality', createdAt: ago(3 * DAY), resolvedAt: ago(3 * DAY),
  });
  db.seed('disputes/dispOld', {
    jobId: 'jobE', clientId: 'client1', artisanId: 'artisan1', status: 'resolved_release',
    category: 'delay', createdAt: ago(41 * DAY), resolvedAt: ago(40 * DAY),
  });
  db.seed('proformas/pA', {
    jobId: 'jobA', artisanId: 'artisan1', supplier_name: 'Supplier A', total_amount: 2000,
    status: 'approved', payoutStatus: 'disbursed', createdAt: ago(3 * DAY), approvedAt: ago(2 * DAY),
  });
  db.seed('proformas/pD', {
    jobId: 'jobD', artisanId: 'artisan1', supplier_name: 'Supplier D', total_amount: 1000,
    status: 'approved', payoutStatus: 'disbursed', createdAt: ago(2 * DAY), approvedAt: ago(2 * DAY),
  });
}

function seedOps() {
  freshDb();
  db.seed('privateArtisans/artisan1', {
    uid: 'artisan1', bankDetails: { recipientCode: 'RCP_test', bankVerified: true },
  });
  // Stuck: completed job still HELD after 3 days -> retry release.
  seedJob('jobStuck', {
    status: 'completed', escrowStatus: 'HELD', paymentReference: 'ref-jobStuck',
    createdAt: ago(10 * DAY), completedAt: ago(3 * DAY), updatedAt: ago(3 * DAY),
  });
  seedPayment('jobStuck', { escrowStatus: 'HELD', paidAt: ago(3 * DAY), createdAt: ago(3 * DAY) });
  // Stale RELEASING -> stuck, no retry.
  seedJob('jobReleasing', {
    status: 'completed', escrowStatus: 'RELEASING', paymentReference: 'ref-jobReleasing',
    createdAt: ago(5 * DAY), completedAt: ago(2 * DAY), updatedAt: ago(2 * HOUR),
  });
  seedPayment('jobReleasing', {
    escrowStatus: 'RELEASING', paidAt: ago(2 * DAY), createdAt: ago(2 * DAY), updatedAt: ago(2 * HOUR),
  });
  // Failed release / refund executions.
  seedJob('jobFailRelease', {
    status: 'completed', escrowStatus: 'HELD', paymentReference: 'ref-jobFailRelease',
    createdAt: ago(3 * DAY), completedAt: ago(12 * HOUR), updatedAt: ago(1 * HOUR),
  });
  seedPayment('jobFailRelease', {
    escrowStatus: 'HELD', paidAt: ago(12 * HOUR), createdAt: ago(12 * HOUR),
    updatedAt: ago(1 * HOUR), releaseError: 'bank down',
  });
  seedJob('jobFailRefund', {
    status: 'matched', escrowStatus: 'HELD', paymentReference: 'ref-jobFailRefund',
    createdAt: ago(2 * DAY), updatedAt: ago(1 * HOUR),
  });
  seedPayment('jobFailRefund', {
    escrowStatus: 'HELD', paidAt: ago(12 * HOUR), createdAt: ago(12 * HOUR),
    updatedAt: ago(1 * HOUR), refundError: 'refund rejected',
  });
  // Dispute pending execution with error (split 4,000 / 5,000 of 9,000 labor).
  seedJob('jobDisp', {
    status: 'in_progress', escrowStatus: 'HELD', paymentReference: 'ref-jobDisp',
    openDisputeId: 'dispFail', createdAt: ago(4 * DAY), updatedAt: ago(1 * HOUR),
  });
  seedPayment('jobDisp', { escrowStatus: 'HELD', paidAt: ago(2 * DAY), createdAt: ago(2 * DAY) });
  db.seed('disputes/dispFail', {
    jobId: 'jobDisp', clientId: 'client1', artisanId: 'artisan1', status: 'pending_execution',
    category: 'quality', executionError: 'paystack timeout',
    decision: {
      outcome: 'split', reason: 'split it', decidedBy: 'admin1',
      decidedAt: ago(2 * HOUR).toISOString(), artisanAmount: 4000, artisanAmountKobo: 400000,
      clientAmount: 5000, clientAmountKobo: 500000, distributable: 9000,
      proformaDisbursed: 0, commission: 1000, platformFee: 500,
    },
    execution: {
      artisanTransferDone: false, clientRefundDone: false,
      transferReference: 'dispute_dispFail_release', refundNote: 'refund note',
    },
    audit: [], createdAt: ago(3 * DAY), updatedAt: ago(1 * HOUR),
  });
  // Dispute where the admin is a party — retry must stay blocked.
  seedJob('jobDispAdmin', {
    clientId: 'admin1', status: 'in_progress', escrowStatus: 'HELD',
    paymentReference: 'ref-jobDispAdmin', openDisputeId: 'dispAdmin',
    createdAt: ago(4 * DAY), updatedAt: ago(1 * HOUR),
  });
  seedPayment('jobDispAdmin', {
    clientId: 'admin1', escrowStatus: 'HELD', paidAt: ago(2 * DAY), createdAt: ago(2 * DAY),
  });
  db.seed('disputes/dispAdmin', {
    jobId: 'jobDispAdmin', clientId: 'admin1', artisanId: 'artisan1', status: 'pending_execution',
    category: 'quality', executionError: 'boom',
    decision: {
      outcome: 'release', reason: 'release it', decidedBy: 'admin1',
      decidedAt: ago(2 * HOUR).toISOString(), artisanAmount: 9000, artisanAmountKobo: 900000,
      clientAmount: 0, clientAmountKobo: 0, distributable: 9000,
      proformaDisbursed: 0, commission: 1000, platformFee: 500,
    },
    execution: {
      artisanTransferDone: false, clientRefundDone: true,
      transferReference: 'dispute_dispAdmin_release', refundNote: 'refund note',
    },
    audit: [], createdAt: ago(3 * DAY), updatedAt: ago(1 * HOUR),
  });
  // Open disputes, oldest first.
  db.seed('disputes/dispOpenOld', {
    jobId: 'jobStuck', clientId: 'client1', artisanId: 'artisan1', status: 'open',
    category: 'delay', createdAt: ago(5 * DAY), updatedAt: ago(5 * DAY),
  });
  db.seed('disputes/dispOpenNew', {
    jobId: 'jobFailRefund', clientId: 'client1', artisanId: 'artisan1', status: 'under_review',
    category: 'quality', createdAt: ago(1 * DAY), updatedAt: ago(1 * DAY),
  });
  // Verifications.
  db.seed('artisanProfiles/artisanPending', {
    uid: 'artisanPending', name: 'Pending Pete', trade: 'Plumbers', isVerified: false,
    verificationStatus: 'pending', createdAt: ago(2 * DAY),
  });
  db.seed('artisanProfiles/artisanRejected', {
    uid: 'artisanRejected', name: 'Rejected Rita', trade: 'Plumbers', isVerified: false,
    verificationStatus: 'rejected', createdAt: ago(2 * DAY),
  });
  db.seed('artisanProfiles/artisan1', {
    uid: 'artisan1', name: 'Bola Ade', trade: 'Electricians', isVerified: true,
    verificationStatus: 'approved', createdAt: ago(30 * DAY),
  });
  // Proformas: plain pending, pending with error (retryable), stale processing.
  seedJob('jobProf', {
    status: 'in_progress', escrowStatus: 'HELD', paymentReference: 'ref-jobProf',
    createdAt: ago(4 * DAY),
  });
  seedPayment('jobProf', { escrowStatus: 'HELD', paidAt: ago(3 * DAY), createdAt: ago(3 * DAY) });
  db.seed('proformas/pPending', {
    jobId: 'jobProf', artisanId: 'artisan1', supplier_name: 'Supplier P', total_amount: 1500,
    status: 'pending', payoutStatus: 'pending', createdAt: ago(3 * DAY), updatedAt: ago(3 * DAY),
  });
  db.seed('proformas/pFailed', {
    jobId: 'jobProf', artisanId: 'artisan1', supplier_name: 'Supplier F', total_amount: 1200,
    status: 'pending', payoutStatus: 'pending', supplierRecipientCode: 'RCP_supplier',
    lastApprovalError: 'transfer failed', createdAt: ago(2 * DAY), updatedAt: ago(1 * HOUR),
  });
  db.seed('proformas/pStale', {
    jobId: 'jobProf', artisanId: 'artisan1', supplier_name: 'Supplier S', total_amount: 800,
    status: 'processing', payoutStatus: 'processing', createdAt: ago(2 * DAY), updatedAt: ago(2 * HOUR),
  });
  // Recurring occurrences expiring soon / overdue / far / already paid.
  seedJob('jobRecSoon', {
    status: 'matched', escrowStatus: 'unfunded', recurringPlanId: 'plan1', budget: 8000,
    paymentDeadline: ahead(2 * HOUR), scheduledFor: ahead(4 * HOUR), createdAt: ago(1 * DAY),
  });
  seedJob('jobRecOverdue', {
    status: 'matched', escrowStatus: 'unfunded', recurringPlanId: 'plan1', budget: 8000,
    paymentDeadline: ago(1 * HOUR), scheduledFor: ahead(1 * HOUR), createdAt: ago(2 * DAY),
  });
  seedJob('jobRecFar', {
    status: 'matched', escrowStatus: 'unfunded', recurringPlanId: 'plan1', budget: 8000,
    paymentDeadline: ahead(3 * DAY), scheduledFor: ahead(4 * DAY), createdAt: ago(1 * DAY),
  });
  // Quote rounds expiring: no quotes vs has active quote vs far deadline.
  seedJob('jobQuoteSoon', {
    mode: 'quotes', quoteStatus: 'open', quoteDeadline: ahead(3 * HOUR), budget: 9000,
    createdAt: ago(1 * DAY),
  });
  seedJob('jobQuoteHas', {
    mode: 'quotes', quoteStatus: 'open', quoteDeadline: ahead(3 * HOUR), budget: 9000,
    createdAt: ago(1 * DAY),
  });
  db.seed('quotes/qActive', { jobId: 'jobQuoteHas', artisanId: 'artisan1', status: 'active', createdAt: ago(2 * HOUR) });
  seedJob('jobQuoteFar', {
    mode: 'quotes', quoteStatus: 'open', quoteDeadline: ahead(3 * DAY), budget: 9000,
    createdAt: ago(1 * DAY),
  });
  // WhatsApp log.
  db.seed('notificationLog/n1', {
    event: 'payout_released', recipientUid: 'artisan1', jobId: 'jobStuck', status: 'failed',
    error: 'template paused', phoneLast4: '1234', createdAt: ago(2 * HOUR), updatedAt: ago(1 * HOUR),
  });
  db.seed('notificationLog/n2', {
    event: 'payout_released', recipientUid: 'artisan1', jobId: 'jobDisp', status: 'failed',
    error: 'template paused', phoneLast4: '1234', createdAt: ago(3 * HOUR), updatedAt: ago(2 * HOUR),
  });
  db.seed('notificationLog/n3', {
    event: 'job_matched', recipientUid: 'artisan1', jobId: 'jobStuck', status: 'sent',
    createdAt: ago(1 * HOUR), updatedAt: ago(1 * HOUR),
  });
  db.seed('notificationLog/n4', {
    event: 'job_matched', recipientUid: 'client1', jobId: 'jobStuck', status: 'skipped-unconfigured',
    createdAt: ago(1 * HOUR), updatedAt: ago(1 * HOUR),
  });
}

before(async () => {
  seedAnalytics();
  const app = express();
  app.use(express.json());
  app.use('/api/admin', require('../src/routes/admin'));
  app.use((err, req, res, _next) => res.status(err.status || 500)
    .json({ success: false, error: err.message, code: err.code }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(path, token, options = {}) {
  const res = await fetch(`${base}${path}`, {
    ...options,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* CSV */ }
  return { status: res.status, json, text, headers: res.headers };
}

test('analytics KPIs: GMV gross, revenue kept only on release/split, held balance, deltas', async () => {
  seedAnalytics();
  const res = await call('/api/admin/analytics', 'tok-admin');
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const d = res.json.data;
  const k = d.kpis;
  assert.equal(d.range.days, 30);
  assert.equal(k.gmv.kobo, 4100000); // 10k + 20k + 6k refunded + 5k held
  assert.equal(k.gmv.count, 4); // incomplete legacy excluded
  assert.equal(k.gmv.previous_kobo, 800000);
  assert.equal(k.gmv.delta_percent, 412.5);
  assert.equal(k.platform_revenue.kobo, 400000); // A 1,500 + B split 2,500; refund/held add 0
  assert.equal(k.platform_revenue.fees.kobo, 100000);
  assert.equal(k.platform_revenue.commission.kobo, 300000);
  assert.equal(k.platform_revenue.previous_kobo, 130000);
  assert.equal(k.escrow_held_current.kobo, 450000); // 5,500 - 1,000 proforma
  assert.equal(k.escrow_held_current.count, 1);
  assert.equal(k.payouts_released.kobo, 1600000); // 7,000 + 9,000 split share
  assert.equal(k.refunds.kobo, 1550000); // 9,000 split share + 6,500 full refund
  assert.equal(k.refunds.count, 2);
  assert.equal(k.proforma_disbursed.kobo, 300000);
  assert.equal(k.avg_job_value.kobo, 1025000);
  assert.equal(d.data_quality.incomplete_records, 1);
  assert.equal(d.data_quality.truncated_any, false);
  // Legacy dashboard shape still present, corrected semantics.
  assert.equal(d.users.artisans, 2);
  assert.equal(d.revenue.total_held, 4500);
  assert.equal(d.revenue.total_commission, 3800); // A 1,000 + B 2,000 + E 800
  assert.equal(d.total_match_fees, 1500);
});

test('analytics funnel, quotes, disputes, users, referrals, series, breakdowns', async () => {
  seedAnalytics();
  const res = await call('/api/admin/analytics', 'tok-admin');
  const d = res.json.data;
  const k = d.kpis;
  assert.equal(k.jobs_posted.value, 9);
  assert.equal(k.jobs_matched.value, 3);
  assert.equal(k.jobs_completed.value, 2);
  assert.equal(k.jobs_cancelled.value, 1);
  assert.equal(k.quote_rounds.value, 2);
  assert.equal(k.quote_accept_rate.value, 50);
  assert.equal(k.quotes_submitted.value, 1);
  assert.equal(k.disputes.value, 1);
  assert.equal(k.disputes.rate_per_100_paid_jobs, 25);
  assert.equal(k.disputes.outcomes.resolved_split, 1);
  assert.equal(k.new_clients.value, 1);
  assert.equal(k.new_clients.previous, 1);
  assert.equal(k.new_artisans.value, 1);
  assert.equal(k.verified_artisans.value, 2);
  assert.equal(k.verified_artisans.verified_in_period, 1);
  assert.equal(k.repeat_booking_rate.value, 11.1); // 1 rebook of 9 posted
  assert.equal(k.referral_signups.value, 1);
  assert.equal(k.referral_qualified.value, 1);

  assert.equal(d.series.length, 30);
  assert.equal(d.series.reduce((s, r) => s + r.gmv_kobo, 0), k.gmv.kobo);
  assert.equal(d.series.reduce((s, r) => s + r.revenue_kobo, 0), k.platform_revenue.kobo);
  assert.equal(d.series.reduce((s, r) => s + r.jobs_posted, 0), 9);

  const electricians = d.breakdowns.by_trade.find((r) => r.trade === 'Electricians');
  assert.equal(electricians.gmv_kobo, 2100000); // A + C + D
  assert.equal(electricians.revenue_kobo, 150000);
  const wuse = d.breakdowns.by_city_area.find((r) => r.city_area === 'Wuse (Abuja)');
  assert.equal(wuse.city, 'Abuja');
  assert.equal(wuse.gmv_kobo, 2000000);
  const outcomes = Object.fromEntries(d.breakdowns.by_payment_outcome.map((r) => [r.outcome, r]));
  assert.equal(outcomes.paid.count, 1);
  assert.equal(outcomes.split.amount_kobo, 2050000);
  assert.equal(outcomes.refunded.count, 1);
  assert.equal(outcomes.held.count, 1);
  const statuses = Object.fromEntries(d.breakdowns.by_job_status.map((r) => [r.status, r.count]));
  assert.equal(statuses.completed, 2);
  assert.equal(statuses.cancelled, 1);
});

test('analytics date validation and admin-only access', async () => {
  seedAnalytics();
  assert.equal((await call('/api/admin/analytics?from=2026-01-10&to=2026-01-01', 'tok-admin')).status, 400);
  assert.equal((await call('/api/admin/analytics?from=2026-02-30&to=2026-03-01', 'tok-admin')).status, 400);
  assert.equal((await call('/api/admin/analytics?from=2024-01-01&to=2026-01-01', 'tok-admin')).status, 400);
  assert.equal((await call('/api/admin/analytics?from=not-a-date', 'tok-admin')).status, 400);
  const ok = await call('/api/admin/analytics?from=2020-01-01&to=2020-01-07', 'tok-admin');
  assert.equal(ok.status, 200);
  assert.equal(ok.json.data.range.days, 7);
  assert.equal(ok.json.data.kpis.gmv.kobo, 0);
  assert.equal((await call('/api/admin/analytics', 'tok-client')).status, 403);
  assert.equal((await call('/api/admin/analytics', 'tok-artisan')).status, 403);
  assert.equal((await call('/api/admin/analytics')).status, 401);
  assert.equal((await call('/api/admin/ops', 'tok-client')).status, 403);
  assert.equal((await call('/api/admin/analytics/export.csv?type=jobs', 'tok-client')).status, 403);
  const retry = await call('/api/admin/ops/retry', 'tok-client', {
    method: 'POST', body: JSON.stringify({ type: 'release', job_id: 'jobA' }),
  });
  assert.equal(retry.status, 403);
});

test('CSV exports: escaping, kobo+naira columns, headers, type validation', async () => {
  seedAnalytics();
  const jobs = await call('/api/admin/analytics/export.csv?type=jobs', 'tok-admin');
  assert.equal(jobs.status, 200);
  assert.match(jobs.headers.get('content-type'), /text\/csv/);
  assert.equal(jobs.headers.get('x-export-truncated'), 'false');
  assert.equal(jobs.headers.get('x-export-row-count'), '9');
  assert.match(jobs.headers.get('content-disposition'), /artiva-jobs-.*\.csv/);
  assert.ok(jobs.text.startsWith('job_id,created_at,status,trade'));
  // Formula-injection guard + quote doubling + embedded newline quoted.
  assert.ok(jobs.text.includes(`"'=SUM(A1), ""quoted""`));

  const payments = await call('/api/admin/analytics/export.csv?type=payments', 'tok-admin');
  assert.equal(payments.status, 200);
  assert.ok(payments.text.includes('job_value_kobo,job_value_naira'));
  assert.ok(payments.text.includes('ref-jobA'));
  assert.ok(payments.text.includes('1000000,10000')); // job A value kobo + naira
  assert.ok(payments.text.includes('incomplete')); // legacy row flagged, amounts blank

  const payouts = await call('/api/admin/analytics/export.csv?type=payouts', 'tok-admin');
  assert.equal(payouts.status, 200);
  assert.ok(payouts.text.includes('artisan_payout'));
  assert.ok(payouts.text.includes('split_payout'));
  assert.ok(payouts.text.includes('proforma_disbursement'));
  assert.ok(payouts.text.includes('700000,7000')); // job A net payout

  assert.equal((await call('/api/admin/analytics/export.csv?type=nope', 'tok-admin')).status, 400);
});

test('ops queues: stuck escrows, failed executions, disputes, pending, expiring, whatsapp', async () => {
  seedOps();
  const res = await call('/api/admin/ops', 'tok-admin');
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const { queues, summary } = res.json.data;

  const stuckIds = queues.stuck_escrows.items.map((i) => i.job_id);
  assert.ok(stuckIds.includes('jobStuck'));
  assert.ok(stuckIds.includes('jobReleasing'));
  assert.ok(!stuckIds.includes('jobFailRelease')); // failed queue, not stuck
  assert.ok(!stuckIds.includes('jobDisp')); // frozen by dispute
  const stuckCompleted = queues.stuck_escrows.items.find((i) => i.job_id === 'jobStuck');
  assert.ok(stuckCompleted.reasons.includes('completed_job_awaiting_release'));
  assert.deepEqual(stuckCompleted.retry, { type: 'release', job_id: 'jobStuck' });
  const stale = queues.stuck_escrows.items.find((i) => i.job_id === 'jobReleasing');
  assert.ok(stale.reasons.includes('releasing_stale'));
  assert.equal(stale.retry, null); // no unsafe automatic retry

  const failedKinds = queues.failed_executions.items.map((i) => `${i.kind}:${i.job_id}`);
  assert.ok(failedKinds.includes('release:jobFailRelease'));
  assert.ok(failedKinds.includes('refund:jobFailRefund'));
  assert.ok(failedKinds.includes('dispute:jobDisp'));
  assert.ok(failedKinds.includes('dispute:jobDispAdmin'));
  assert.ok(failedKinds.includes('proforma:jobProf'));
  assert.equal(queues.failed_executions.count, 6); // + stale processing proforma
  const disputeFail = queues.failed_executions.items.find((i) => i.dispute_id === 'dispFail');
  assert.equal(disputeFail.error, 'paystack timeout');
  assert.deepEqual(disputeFail.retry, { type: 'dispute', dispute_id: 'dispFail' });

  // Oldest dispute first.
  assert.equal(queues.open_disputes.items[0].dispute_id, 'dispOpenOld');
  assert.equal(queues.open_disputes.count, 4);

  assert.equal(queues.pending_verifications.count, 1);
  assert.equal(queues.pending_verifications.items[0].artisan_id, 'artisanPending');
  assert.equal(queues.pending_proformas.count, 3);
  assert.equal(queues.pending_proformas.items.find((i) => i.proforma_id === 'pStale').stale, true);

  const recurring = queues.unpaid_recurring_expiring.items.map((i) => i.job_id);
  assert.deepEqual(recurring, ['jobRecOverdue', 'jobRecSoon']);
  assert.equal(queues.unpaid_recurring_expiring.items[0].overdue, true);

  assert.deepEqual(
    queues.quote_rounds_expiring_no_quotes.items.map((i) => i.job_id),
    ['jobQuoteSoon'],
  );

  assert.equal(queues.failed_whatsapp.count, 2);
  assert.equal(queues.failed_whatsapp.by_event.payout_released, 2);
  assert.equal(queues.failed_whatsapp.status_counts.sent, 1);
  assert.equal(queues.failed_whatsapp.status_counts['skipped-unconfigured'], 1);
  assert.equal(queues.failed_whatsapp.items[0].phone_last4, '1234');

  assert.equal(summary.counts.failed_whatsapp, 2);
  assert.equal(summary.total_actionable,
    Object.values(summary.counts).reduce((s, n) => s + n, 0));
});

test('ops retry: release, refund, dispute split, proforma; admin-party guard preserved', async () => {
  seedOps();
  const release = await call('/api/admin/ops/retry', 'tok-admin', {
    method: 'POST', body: JSON.stringify({ type: 'release', job_id: 'jobFailRelease' }),
  });
  assert.equal(release.status, 200, JSON.stringify(release.json));
  assert.equal(db.get('payments/ref-jobFailRelease').escrowStatus, 'RELEASED');

  const refund = await call('/api/admin/ops/retry', 'tok-admin', {
    method: 'POST', body: JSON.stringify({ type: 'refund', job_id: 'jobFailRefund' }),
  });
  assert.equal(refund.status, 200, JSON.stringify(refund.json));
  assert.equal(db.get('payments/ref-jobFailRefund').escrowStatus, 'REFUNDED');

  const dispute = await call('/api/admin/ops/retry', 'tok-admin', {
    method: 'POST', body: JSON.stringify({ type: 'dispute', dispute_id: 'dispFail' }),
  });
  assert.equal(dispute.status, 200, JSON.stringify(dispute.json));
  assert.equal(db.get('disputes/dispFail').status, 'resolved_split');
  assert.equal(db.get('payments/ref-jobDisp').escrowStatus, 'SPLIT_SETTLED');

  const proforma = await call('/api/admin/ops/retry', 'tok-admin', {
    method: 'POST', body: JSON.stringify({ type: 'proforma', proforma_id: 'pFailed' }),
  });
  assert.equal(proforma.status, 200, JSON.stringify(proforma.json));
  assert.equal(db.get('proformas/pFailed').payoutStatus, 'disbursed');

  // Admin is party to this dispute: retry stays blocked by DisputeService.
  const guarded = await call('/api/admin/ops/retry', 'tok-admin', {
    method: 'POST', body: JSON.stringify({ type: 'dispute', dispute_id: 'dispAdmin' }),
  });
  assert.equal(guarded.status, 403);
  assert.equal(db.get('disputes/dispAdmin').status, 'pending_execution');

  assert.equal((await call('/api/admin/ops/retry', 'tok-admin', {
    method: 'POST', body: JSON.stringify({ type: 'nope' }),
  })).status, 400);
  assert.equal((await call('/api/admin/ops/retry', 'tok-admin', {
    method: 'POST', body: JSON.stringify({ type: 'release' }),
  })).status, 400);
});
