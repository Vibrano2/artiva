process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-client2': { uid: 'client2', email: 'other@example.com' },
  'tok-artisan': { uid: 'artisan1', phone_number: '+2348000000001' },
  'tok-artisan2': { uid: 'artisan2', phone_number: '+2348000000002' },
};

let db; let server; let base;

function lastMonthDate() {
  const d = new Date();
  d.setUTCDate(15);
  d.setUTCHours(12, 0, 0, 0);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d;
}

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  const now = new Date();
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada', last_name: 'Lovelace' });
  db.seed('users/artisan1', { uid: 'artisan1', role: 'artisan', first_name: 'Bola' });
  db.seed('artisanProfiles/artisan1', { uid: 'artisan1', name: 'Bola Ade', trade: 'Electricians', isVerified: true });

  const job = (id, status, escrowStatus, extra = {}) => db.seed(`jobs/${id}`, {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electricians',
    title: `Job ${id}`, description: 'Work', budget: 10000, status, escrowStatus,
    paymentReference: `ref-${id}`, createdAt: now, ...extra,
  });
  const payment = (jobId, fields) => db.seed(`payments/ref-${jobId}`, {
    reference: `ref-${jobId}`, jobId, clientId: 'client1', artisanId: 'artisan1',
    currency: 'NGN', status: 'paid', createdAt: now, paidAt: now, ...fields,
  });

  // A: released this month. Value 10,000, commission 1,000, proforma 2,000 → net 7,000.
  job('jobA', 'completed', 'RELEASED');
  payment('jobA', {
    jobValue: 10000, platformFee: 500, commission: 1000, artisanLabor: 9000,
    amount: 10500, escrowStatus: 'RELEASED', proformaDisbursedTotal: 2000,
    artisanNetLabor: 7000, releaseTransferReference: 'escrow_release_jobA', releasedAt: now,
  });
  // B: split settled last month. Value 20,000, commission 2,000, distributable 18,000 → 9,000/9,000.
  job('jobB', 'completed', 'SPLIT_SETTLED');
  payment('jobB', {
    jobValue: 20000, platformFee: 500, commission: 2000, artisanLabor: 18000,
    amount: 20500, escrowStatus: 'SPLIT_SETTLED', proformaDisbursedTotal: 0,
    disputeSettlement: {
      disputeId: 'dispB', outcome: 'split', artisanAmount: 9000, clientAmount: 9000,
      commission: 2000, platformFee: 500, decidedAt: lastMonthDate().toISOString(),
    },
  });
  // C: held. Value 5,000, commission 500, proforma 1,000 → held share 3,500.
  job('jobC', 'in_progress', 'HELD');
  payment('jobC', {
    jobValue: 5000, platformFee: 500, commission: 500, artisanLabor: 4500,
    amount: 5500, escrowStatus: 'HELD', proformaDisbursedTotal: 1000,
  });
  // D: releasing. Value 8,000 → pending 7,200.
  job('jobD', 'completed', 'RELEASING');
  payment('jobD', {
    jobValue: 8000, platformFee: 500, commission: 800, artisanLabor: 7200,
    amount: 8500, escrowStatus: 'RELEASING', proformaDisbursedTotal: 0, artisanNetLabor: 7200,
  });
  // E: refunded in full.
  job('jobE', 'refunded', 'REFUNDED');
  payment('jobE', {
    jobValue: 6000, platformFee: 500, commission: 600, artisanLabor: 5400,
    amount: 6500, escrowStatus: 'REFUNDED', proformaDisbursedTotal: 0,
    status: 'refunded', refundedAt: now,
  });
  // F: legacy incomplete (no jobValue) — excluded and flagged, never fabricated.
  job('jobF', 'in_progress', 'HELD');
  payment('jobF', { amount: 3000, escrowStatus: 'HELD' });
  // G: legacy derived breakdown. Value 4,000 → commission 400, labor 3,600,
  // proforma disbursed 500 (from proforma record) → held 3,100.
  job('jobG', 'matched', 'HELD');
  payment('jobG', { jobValue: 4000, amount: 4500, escrowStatus: 'HELD' });

  const proforma = (id, jobId, amount, status, payoutStatus) => db.seed(`proformas/${id}`, {
    jobId, artisanId: 'artisan1', supplier_name: `Supplier ${id}`,
    total_amount: amount, status, payoutStatus,
    createdAt: now, approvedAt: payoutStatus === 'disbursed' ? now : null,
    transferDetails: payoutStatus === 'disbursed' ? { reference: `proforma_${id}` } : null,
  });
  proforma('pA', 'jobA', 2000, 'approved', 'disbursed');
  proforma('pC', 'jobC', 1000, 'approved', 'disbursed');
  proforma('pG', 'jobG', 500, 'approved', 'disbursed');
  proforma('pPending', 'jobC', 300, 'pending', 'pending');
  proforma('pRejected', 'jobC', 999, 'rejected', 'rejected');
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/artisans', require('../src/routes/artisans'));
  app.use('/api/clients', require('../src/routes/clients'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({ success: false, error: err.message, code: err.code }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(path, token) {
  const res = await fetch(`${base}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

test('earnings summary: exact kobo math across released/split/held/releasing/refunded/proforma/legacy', async () => {
  seed();
  const res = await call('/api/artisans/me/earnings', 'tok-artisan');
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const e = res.json.data.earnings;
  assert.equal(e.total_earned.kobo, 1600000); // 7,000 + 9,000
  assert.equal(e.total_earned.naira, 16000);
  assert.equal(e.held_in_escrow.kobo, 660000); // 3,500 + 3,100 legacy-derived
  assert.equal(e.pending_execution.kobo, 720000);
  assert.equal(e.proforma_disbursed.kobo, 350000); // 2,000 + 1,000 + 500
  assert.equal(e.proforma_pending.kobo, 30000);
  assert.equal(e.commission_deducted.kobo, 300000); // 1,000 + 2,000
  assert.equal(e.commission_on_held.kobo, 90000); // 500 + 400 derived
  assert.equal(e.earned_this_month.kobo, 700000);
  assert.equal(e.earned_last_month.kobo, 900000);
  assert.equal(e.completed_jobs, 3);
  assert.deepEqual(e.counts, {
    paid_jobs: 1, held_jobs: 2, split_jobs: 1, refunded_jobs: 1, releasing_jobs: 1,
  });
  assert.equal(e.incomplete_records, 1);
});

test('earnings isolation: another artisan sees zeros; unauthenticated 401', async () => {
  seed();
  const other = await call('/api/artisans/me/earnings', 'tok-artisan2');
  assert.equal(other.status, 200);
  assert.equal(other.json.data.earnings.total_earned.kobo, 0);
  assert.equal(other.json.data.earnings.held_in_escrow.kobo, 0);
  const anon = await call('/api/artisans/me/earnings');
  assert.equal(anon.status, 401);
});

test('payout history: merged rows, type filter, pagination, row amounts', async () => {
  seed();
  const all = await call('/api/artisans/me/payouts?limit=2&page=1', 'tok-artisan');
  assert.equal(all.status, 200, JSON.stringify(all.json));
  assert.equal(all.json.data.pagination.total, 11); // 6 payout + 5 proforma
  assert.equal(all.json.data.pagination.total_pages, 6);
  assert.equal(all.json.data.rows.length, 2);

  const payouts = await call('/api/artisans/me/payouts?type=payout&limit=50', 'tok-artisan');
  assert.equal(payouts.json.data.pagination.total, 6);
  const rowA = payouts.json.data.rows.find((r) => r.job_id === 'jobA');
  assert.equal(rowA.status, 'paid');
  assert.equal(rowA.client_first_name, 'Ada');
  assert.equal(rowA.gross_job_value.kobo, 1000000);
  assert.equal(rowA.commission.kobo, 100000);
  assert.equal(rowA.proforma_disbursed.kobo, 200000);
  assert.equal(rowA.net_paid.kobo, 700000);
  assert.equal(rowA.transfer_reference, 'escrow_release_jobA');
  const rowG = payouts.json.data.rows.find((r) => r.job_id === 'jobG');
  assert.equal(rowG.status, 'held');
  assert.equal(rowG.net_expected.kobo, 310000);
  assert.ok(rowG.derived_fields.includes('commission'));

  const proformas = await call('/api/artisans/me/payouts?type=proforma&limit=50', 'tok-artisan');
  assert.equal(proformas.json.data.pagination.total, 5);
  const disbursed = proformas.json.data.rows.filter((r) => r.status === 'disbursed');
  assert.equal(disbursed.length, 3);
  assert.equal(disbursed.reduce((s, r) => s + r.amount.kobo, 0), 350000);
});

test('client payments + receipt: own only, exact amounts, split/refund outcomes', async () => {
  seed();
  const list = await call('/api/clients/me/payments?limit=50', 'tok-client');
  assert.equal(list.status, 200, JSON.stringify(list.json));
  assert.equal(list.json.data.pagination.total, 6); // incomplete legacy excluded
  assert.equal(list.json.data.incomplete_records, 1);

  const split = await call('/api/clients/me/payments/jobB/receipt', 'tok-client');
  assert.equal(split.status, 200, JSON.stringify(split.json));
  const r = split.json.data.receipt;
  assert.equal(r.receipt_number, 'ref-jobB');
  assert.equal(r.client_name, 'Ada Lovelace');
  assert.equal(r.artisan_name, 'Bola Ade');
  assert.equal(r.budget.kobo, 2000000);
  assert.equal(r.platform_fee.kobo, 50000);
  assert.equal(r.total_paid.kobo, 2050000);
  assert.equal(r.artisan_net.kobo, 900000);
  assert.equal(r.refund_amount.kobo, 900000);
  assert.equal(r.outcome, 'split_settled');

  const refund = await call('/api/clients/me/payments/jobE/receipt', 'tok-client');
  assert.equal(refund.json.data.receipt.outcome, 'refunded');
  assert.equal(refund.json.data.receipt.refund_amount.kobo, 650000);

  // Cross-user: another client and the artisan get 404, not the receipt.
  assert.equal((await call('/api/clients/me/payments/jobA/receipt', 'tok-client2')).status, 404);
  assert.equal((await call('/api/clients/me/payments/jobA/receipt', 'tok-artisan')).status, 404);
  const otherList = await call('/api/clients/me/payments', 'tok-client2');
  assert.equal(otherList.json.data.pagination.total, 0);
  assert.equal((await call('/api/clients/me/payments')).status, 401);
});
