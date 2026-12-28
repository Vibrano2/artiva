process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.FRONTEND_URL = 'https://artiva.example';
delete process.env.GUARANTEE_LEVY_PERCENT;
delete process.env.GUARANTEE_CAP_KOBO;
delete process.env.GUARANTEE_CLAIM_WINDOW_DAYS;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { PaystackService } = require('../src/services/paystack');
const { EscrowService } = require('../src/services/escrow');
const { GuaranteeService, summarize } = require('../src/services/guarantee');
const NotificationService = require('../src/services/notifications');
const { removeUpload } = require('../src/middleware/upload');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-client2': { uid: 'client2', email: 'other@example.com' },
  'tok-artisan': { uid: 'a1' },
  'tok-admin': { uid: 'admin1', email: 'admin@example.com', admin: true, adminRoles: ['super_admin'] },
};

let db; let server; let base;
let paystackCalls;

function setGuarantee({ percent, cap, window } = {}) {
  if (percent === undefined) delete process.env.GUARANTEE_LEVY_PERCENT;
  else process.env.GUARANTEE_LEVY_PERCENT = String(percent);
  if (cap === undefined) delete process.env.GUARANTEE_CAP_KOBO;
  else process.env.GUARANTEE_CAP_KOBO = String(cap);
  if (window === undefined) delete process.env.GUARANTEE_CLAIM_WINDOW_DAYS;
  else process.env.GUARANTEE_CLAIM_WINDOW_DAYS = String(window);
}

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  paystackCalls = { initialize: [], refund: [], transfer: [] };
  PaystackService.initializePayment = async (args) => {
    paystackCalls.initialize.push(args);
    return { authorization_url: 'https://checkout.paystack.com/fake', access_code: 'ac', reference: args.reference };
  };
  PaystackService.refundTransaction = async (args) => {
    paystackCalls.refund.push(args);
    return { status: true, data: { status: 'processed' } };
  };
  PaystackService.initiateTransfer = async (args) => {
    paystackCalls.transfer.push(args);
    return { status: 'success', transfer_code: 'TRF_fake' };
  };
  db.seed('users/client1', { uid: 'client1', role: 'client', email: 'client@example.com', first_name: 'Ada' });
  db.seed('users/client2', { uid: 'client2', role: 'client', email: 'other@example.com' });
  db.seed('users/admin1', { uid: 'admin1', role: 'admin', email: 'admin@example.com' });
  db.seed('users/a1', { uid: 'a1', role: 'artisan', first_name: 'Bala' });
  db.seed('privateArtisans/a1', { bankDetails: { recipientCode: 'RCP_a1' } });
  db.seed('artisanProfiles/a1', { name: 'Bala Artisan', trade: 'Plumbers', isVerified: true });
}

/** Payable matched job, ₦100,000 value. */
function seedPayableJob() {
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'a1', status: 'matched',
    escrowStatus: 'unfunded', escrow_status: 'unfunded',
    trade: 'Plumbers', title: 'Fix pipes', budget: 100000, locked_job_value: 100000,
    createdAt: new Date(), updatedAt: new Date(),
  });
  db.seed('matches/match1', {
    jobId: 'job1', clientId: 'client1', artisanId: 'a1', status: 'accepted',
    createdAt: new Date(), updatedAt: new Date(),
  });
}

/**
 * Completed + settled job with a paid levy snapshot (2% of ₦100,000 =
 * ₦2,000 = 200,000 kobo; cap ₦50,000; window 30 days) and its levy_in
 * ledger entry, as _confirmFunded would have written them.
 */
function seedCompletedLevyJob({ completedDaysAgo = 1, levyKobo = 200_000, capKobo = 5_000_000, windowDays = 30 } = {}) {
  const completedAt = new Date(Date.now() - completedDaysAgo * 24 * 60 * 60 * 1000);
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'a1', status: 'completed',
    escrowStatus: 'RELEASED', escrow_status: 'RELEASED', paymentReference: 'pay1',
    trade: 'Plumbers', title: 'Fix pipes', budget: 100000, locked_job_value: 100000,
    guaranteeLevyKobo: levyKobo, guaranteeLevyPercent: 2,
    guaranteeCapKobo: capKobo, guaranteeWindowDays: windowDays,
    completedAt, createdAt: new Date(), updatedAt: new Date(),
  });
  db.seed('payments/pay1', {
    reference: 'pay1', jobId: 'job1', clientId: 'client1', artisanId: 'a1',
    jobValue: 100000, platformFee: 500, commission: 10000, artisanLabor: 90000,
    amount: 102500, grossTotalKobo: 10_250_000, cashDueKobo: 10_250_000, cashPaidKobo: 10_250_000,
    guaranteeActive: levyKobo > 0, guaranteeLevyKobo: levyKobo, guaranteeLevyPercent: 2,
    guaranteeCapKobo: capKobo, guaranteeWindowDays: windowDays,
    status: 'paid', escrowStatus: 'RELEASED', proformaDisbursedTotal: 0,
    paidAt: new Date(), releasedAt: completedAt, createdAt: new Date(), updatedAt: new Date(),
  });
  if (levyKobo > 0) {
    db.seed('guaranteeFundLedger/levy_pay1', {
      type: 'levy_in', signedKobo: levyKobo, jobId: 'job1', paymentReference: 'pay1',
      claimId: null, reason: 'Guarantee levy 2% of job value', actorUid: null,
      createdAt: new Date(),
    });
  }
  return completedAt;
}

function seedEvidence(uid = 'client1', name = 'aabbccddeeff00112233445566778899') {
  const path = `uploads/guarantee-evidence/${name}.jpg`;
  db.seed(`uploads/up_${name}`, {
    path, uid, jobId: 'job1', kind: 'guarantee-evidence', createdAt: new Date(),
  });
  return path;
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use('/api/guarantee', require('../src/routes/guarantee'));
  app.use('/api/payments', require('../src/routes/payments'));
  app.use('/api/wallet', require('../src/routes/wallet'));
  app.use('/api/clients', require('../src/routes/clients'));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use('/api/disputes', require('../src/routes/disputes'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code, details: err.details || undefined,
  }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); setGuarantee({}); });

async function call(method, path, token, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const CLAIM_BODY = (evidencePath, overrides = {}) => ({
  job_id: 'job1',
  category: 'damage',
  description: 'The artisan cracked the bathroom tiles during the repair.',
  claimed_amount_kobo: 1_000_000,
  evidence_paths: [evidencePath],
  ...overrides,
});

test('levy off by default: no line, public page promises nothing, no eligibility', async () => {
  seed(); setGuarantee({});
  seedPayableJob();
  const pub = await call('GET', '/api/guarantee/public');
  assert.equal(pub.status, 200);
  assert.equal(pub.json.data.guarantee.active, false);
  assert.match(pub.json.data.guarantee.headline, /not currently active/);
  assert.match(pub.json.data.guarantee.summary, /no guarantee coverage is promised/i);

  const preview = await call('POST', '/api/wallet/checkout-preview', 'tok-client', { match_id: 'match1' });
  assert.equal(preview.status, 200, JSON.stringify(preview.json));
  assert.equal(preview.json.data.breakdown.guaranteeLevyKobo, 0);
  assert.equal(preview.json.data.breakdown.guaranteeActive, false);
  assert.equal(preview.json.data.breakdown.grossTotalKobo, 10_050_000); // job + ₦500 only
  assert.equal(preview.json.data.guarantee.active, false);

  // Completed job without a levy: claim refused with an honest reason.
  seedCompletedLevyJob({ levyKobo: 0 });
  const elig = await call('GET', '/api/guarantee/eligibility/job1', 'tok-client');
  assert.equal(elig.json.data.eligibility.eligible, false);
  assert.match(elig.json.data.eligibility.reasons[0], /No guarantee levy was paid/);
  const claim = await call('POST', '/api/guarantee/claims', 'tok-client', CLAIM_BODY(seedEvidence()));
  assert.equal(claim.status, 409);
  assert.equal(claim.json.code, 'GUARANTEE_NOT_ELIGIBLE');

  // Invalid env fails closed too.
  setGuarantee({ percent: 'not-a-number' });
  assert.equal(GuaranteeService.config().active, false);
  setGuarantee({ percent: 2, cap: -5 });
  assert.equal(GuaranteeService.config().active, false);
  setGuarantee({});
});

test('levy on: preview/initialize snapshot, charged in gross, ledger credit on funding, artisan payout unchanged', async () => {
  seed(); setGuarantee({ percent: 2, cap: 5_000_000, window: 30 });
  seedPayableJob();
  const pub = await call('GET', '/api/guarantee/public');
  assert.equal(pub.json.data.guarantee.active, true);
  assert.equal(pub.json.data.guarantee.levy_percent, 2);
  assert.equal(pub.json.data.guarantee.cap_kobo, 5_000_000);
  assert.equal(pub.json.data.guarantee.claim_window_days, 30);
  assert.ok(pub.json.data.guarantee.exclusions.length >= 4);

  const preview = await call('POST', '/api/wallet/checkout-preview', 'tok-client', { match_id: 'match1' });
  const b = preview.json.data.breakdown;
  assert.equal(b.guaranteeLevyKobo, 200_000); // 2% of ₦100,000
  assert.equal(b.guaranteeLevyPercent, 2);
  assert.equal(b.guaranteeCapKobo, 5_000_000);
  assert.equal(b.guaranteeWindowDays, 30);
  assert.equal(b.grossTotalKobo, 10_250_000);
  assert.equal(b.cashDueKobo, 10_250_000);
  assert.equal(b.artisanLaborKobo, 9_000_000); // levy never touches artisan

  const init = await call('POST', '/api/payments/initialize', 'tok-client', {
    match_id: 'match1', email: 'client@example.com',
  });
  assert.equal(init.status, 200, JSON.stringify(init.json));
  assert.equal(paystackCalls.initialize[0].amountInKobo, 10_250_000);
  const payment = db.get(`payments/${init.json.reference}`);
  assert.equal(payment.amount, 102500);
  assert.equal(payment.guaranteeLevyKobo, 200_000);
  assert.equal(payment.guaranteeCapKobo, 5_000_000);

  // Env changes after checkout must not alter the snapshot.
  setGuarantee({ percent: 9, cap: 100, window: 1 });
  const paid = await EscrowService.markPaymentPaid(init.json.reference, {
    status: 'success', currency: 'NGN', amount: 10_250_000, id: 99,
  });
  assert.equal(paid.escrowStatus, 'HELD');
  assert.equal(paid.breakdown.guaranteeLevyKobo, 200_000);
  assert.equal(paid.breakdown.guaranteeCapKobo, 5_000_000);
  const ledger = db.get(`guaranteeFundLedger/levy_${init.json.reference}`);
  assert.equal(ledger.type, 'levy_in');
  assert.equal(ledger.signedKobo, 200_000);
  assert.equal(await GuaranteeService.fundBalanceKobo(), 200_000);
  // Replay does not double-credit.
  await EscrowService.markPaymentPaid(init.json.reference, {
    status: 'success', currency: 'NGN', amount: 10_250_000, id: 99,
  });
  assert.equal(await GuaranteeService.fundBalanceKobo(), 200_000);
  assert.equal(db.get('jobs/job1').guaranteeLevyKobo, 200_000);

  // Release: artisan gets job − commission, levy stays in the fund.
  const release = await EscrowService.releaseEscrowPayout('job1', { uid: 'client1' }, { completeTransition: true });
  assert.equal(release.artisanNetLabor, 90000);
  assert.equal(paystackCalls.transfer[0].amountInKobo, 9_000_000);
  assert.equal(await GuaranteeService.fundBalanceKobo(), 200_000);
  assert.ok(db.get('jobs/job1').completedAt);
  setGuarantee({});
});

test('receipt shows levy line and guarantee terms; no levy = no guarantee block', async () => {
  seed(); setGuarantee({});
  seedCompletedLevyJob();
  const receipt = await call('GET', '/api/clients/me/payments/job1/receipt', 'tok-client');
  assert.equal(receipt.status, 200, JSON.stringify(receipt.json));
  const r = receipt.json.data.receipt;
  assert.equal(r.guarantee_levy.kobo, 200_000);
  assert.equal(r.guarantee.levy_percent, 2);
  assert.equal(r.guarantee.cap_kobo, 5_000_000);
  assert.equal(r.guarantee.claim_window_days, 30);
  assert.equal(r.total_paid.kobo, 10_250_000);
  assert.equal(r.platform_fee.kobo, 50_000);

  seed(); seedCompletedLevyJob({ levyKobo: 0 });
  // Legacy amount without levy for the no-levy receipt.
  db.seed('payments/pay1', { ...db.get('payments/pay1'), amount: 100500, grossTotalKobo: 10_050_000 });
  const plain = await call('GET', '/api/clients/me/payments/job1/receipt', 'tok-client');
  assert.equal(plain.json.data.receipt.guarantee_levy.kobo, 0);
  assert.equal(plain.json.data.receipt.guarantee, null);
});

test('full refund returns levy when no claim made; ledger reversal; retained when claim exists', async () => {
  seed(); setGuarantee({ percent: 2 });
  seedPayableJob();
  const init = await call('POST', '/api/payments/initialize', 'tok-client', {
    match_id: 'match1', email: 'client@example.com',
  });
  await EscrowService.markPaymentPaid(init.json.reference, {
    status: 'success', currency: 'NGN', amount: 10_250_000, id: 7,
  });
  assert.equal(await GuaranteeService.fundBalanceKobo(), 200_000);
  const refund = await EscrowService.refundPayment('job1', 'client_request');
  assert.equal(refund.guarantee_levy_refunded_kobo, 200_000);
  assert.equal(refund.refund_cash_kobo, 10_250_000); // job + fee + levy back
  assert.equal(db.get(`guaranteeFundLedger/levy_refund_${init.json.reference}`).signedKobo, -200_000);
  assert.equal(await GuaranteeService.fundBalanceKobo(), 0);
  assert.equal(db.get(`payments/${init.json.reference}`).guaranteeLevyRefundedKobo, 200_000);

  // Defensive path: a claim already exists on the job -> levy retained,
  // exact cash refund excludes it.
  seed(); setGuarantee({ percent: 2 });
  seedPayableJob();
  const init2 = await call('POST', '/api/payments/initialize', 'tok-client', {
    match_id: 'match1', email: 'client@example.com',
  });
  await EscrowService.markPaymentPaid(init2.json.reference, {
    status: 'success', currency: 'NGN', amount: 10_250_000, id: 8,
  });
  db.seed('guaranteeClaims/gcl_existing', {
    jobId: 'job1', clientId: 'client1', artisanId: 'a1', status: 'rejected',
    claimedAmountKobo: 1000, createdAt: new Date(),
  });
  const refund2 = await EscrowService.refundPayment('job1', 'client_request');
  assert.equal(refund2.guarantee_levy_retained_kobo, 200_000);
  assert.equal(refund2.guarantee_levy_refunded_kobo, 0);
  assert.equal(refund2.refund_cash_kobo, 10_050_000);
  assert.equal(paystackCalls.refund.at(-1).amountInKobo, 10_050_000);
  assert.equal(db.get(`guaranteeFundLedger/levy_refund_${init2.json.reference}`), undefined);
  assert.equal(await GuaranteeService.fundBalanceKobo(), 200_000);
  setGuarantee({});
});

test('claim eligibility: window, cap, job value, evidence, category, one-open, ownership', async () => {
  seed(); setGuarantee({});
  // Inside window: eligible with exact context.
  seedCompletedLevyJob({ completedDaysAgo: 29 });
  let elig = await call('GET', '/api/guarantee/eligibility/job1', 'tok-client');
  assert.equal(elig.json.data.eligibility.eligible, true, JSON.stringify(elig.json));
  assert.equal(elig.json.data.eligibility.max_claim_kobo, 5_000_000);
  // Other client cannot even check.
  assert.equal((await call('GET', '/api/guarantee/eligibility/job1', 'tok-client2')).status, 403);

  // Outside window.
  seed(); seedCompletedLevyJob({ completedDaysAgo: 31 });
  elig = await call('GET', '/api/guarantee/eligibility/job1', 'tok-client');
  assert.equal(elig.json.data.eligibility.eligible, false);
  assert.match(elig.json.data.eligibility.reasons.join(' '), /claim window/);

  // Not settled yet (held): dispute is the route, not a claim.
  seed(); seedCompletedLevyJob();
  db.seed('payments/pay1', { ...db.get('payments/pay1'), escrowStatus: 'HELD' });
  elig = await call('GET', '/api/guarantee/eligibility/job1', 'tok-client');
  assert.equal(elig.json.data.eligibility.eligible, false);
  assert.match(elig.json.data.eligibility.reasons.join(' '), /not settled/);

  seed(); seedCompletedLevyJob();
  const evidence = seedEvidence();
  // Evidence required.
  let res = await call('POST', '/api/guarantee/claims', 'tok-client', CLAIM_BODY(evidence, { evidence_paths: [] }));
  assert.equal(res.status, 400); assert.equal(res.json.code, 'EVIDENCE_REQUIRED');
  // Someone else's evidence.
  res = await call('POST', '/api/guarantee/claims', 'tok-client',
    CLAIM_BODY(seedEvidence('a1', '00112233445566778899aabbccddeeff')));
  assert.equal(res.status, 403);
  // Bad category / short description / non-integer amount.
  res = await call('POST', '/api/guarantee/claims', 'tok-client', CLAIM_BODY(evidence, { category: 'rudeness' }));
  assert.equal(res.json.code, 'INVALID_CATEGORY');
  res = await call('POST', '/api/guarantee/claims', 'tok-client', CLAIM_BODY(evidence, { description: 'bad' }));
  assert.equal(res.json.code, 'DESCRIPTION_REQUIRED');
  res = await call('POST', '/api/guarantee/claims', 'tok-client', CLAIM_BODY(evidence, { claimed_amount_kobo: 10.5 }));
  assert.equal(res.json.code, 'INVALID_AMOUNT');
  // Over cap (₦50,000) and over job value are distinct guards.
  res = await call('POST', '/api/guarantee/claims', 'tok-client', CLAIM_BODY(evidence, { claimed_amount_kobo: 5_000_001 }));
  assert.equal(res.json.code, 'CLAIM_EXCEEDS_CAP');
  seed(); seedCompletedLevyJob({ capKobo: 20_000_000 });
  res = await call('POST', '/api/guarantee/claims', 'tok-client',
    CLAIM_BODY(seedEvidence(), { claimed_amount_kobo: 10_000_001 }));
  assert.equal(res.json.code, 'CLAIM_EXCEEDS_JOB_VALUE');

  // Happy path + one-open lock.
  seed(); seedCompletedLevyJob();
  res = await call('POST', '/api/guarantee/claims', 'tok-client', CLAIM_BODY(seedEvidence()));
  assert.equal(res.status, 201, JSON.stringify(res.json));
  const claim = res.json.data.claim;
  assert.equal(claim.status, 'open');
  assert.equal(claim.cap_kobo, 5_000_000);
  assert.equal(claim.evidence.length, 1);
  assert.match(claim.evidence[0].url, /\/api\/guarantee\/claims\/.+\/evidence\/0/);
  assert.equal(db.get('jobs/job1').openGuaranteeClaimId, claim.id);
  const second = await call('POST', '/api/guarantee/claims', 'tok-client',
    CLAIM_BODY(seedEvidence('client1', 'ffeeddccbbaa99887766554433221100')));
  assert.equal(second.status, 409);
  // Artisan was notified in-app.
  const notes = [...db.store.entries()].filter(([k]) => k.startsWith('notifications/'));
  assert.ok(notes.some(([, v]) => v.recipient_uid === 'a1' && v.type === 'guarantee_claim_update'));
  // Outsider cannot read the claim.
  assert.equal((await call('GET', `/api/guarantee/claims/${claim.id}`, 'tok-client2')).status, 403);
  assert.equal((await call('GET', `/api/guarantee/claims/${claim.id}`, 'tok-artisan')).status, 200);
});

test('evidence upload is private and participant-only', async () => {
  seed(); setGuarantee({});
  seedCompletedLevyJob();
  const form = new FormData();
  form.append('file', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' }), 'evidence.jpg');
  const up = await fetch(`${base}/api/guarantee/evidence/job1`, {
    method: 'POST', headers: { Authorization: 'Bearer tok-client' }, body: form,
  });
  assert.equal(up.status, 201);
  const { data } = await up.json();
  assert.match(data.path, /^uploads\/guarantee-evidence\/[a-f0-9]+\.jpg$/);
  removeUpload(data.path);

  const form2 = new FormData();
  form2.append('file', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' }), 'x.jpg');
  const denied = await fetch(`${base}/api/guarantee/evidence/job1`, {
    method: 'POST', headers: { Authorization: 'Bearer tok-client2' }, body: form2,
  });
  assert.equal(denied.status, 403);
});

test('artisan respond, admin partial approve, balance guard, override manual payout, ledger + dashboard', async () => {
  seed(); setGuarantee({});
  seedCompletedLevyJob(); // fund balance = levy 200,000 kobo only
  const created = await call('POST', '/api/guarantee/claims', 'tok-client', CLAIM_BODY(seedEvidence()));
  const claimId = created.json.data.claim.id;

  // Artisan responds with evidence; client notified.
  const respond = await call('POST', `/api/guarantee/claims/${claimId}/respond`, 'tok-artisan', {
    message: 'The tiles were already cracked before I started; see my photo.',
    evidence_paths: [seedEvidence('a1', '0123456789abcdeffedcba9876543210')],
  });
  assert.equal(respond.status, 200, JSON.stringify(respond.json));
  assert.equal(respond.json.data.claim.responses[0].role, 'artisan');
  assert.equal(respond.json.data.claim.evidence.length, 2);

  // Admin guards: non-admin cannot decide; reason required; partial bounds.
  assert.equal((await call('POST', `/api/guarantee/admin/claims/${claimId}/decide`, 'tok-client',
    { outcome: 'reject', reason: 'x' })).status, 403);
  let res = await call('POST', `/api/guarantee/admin/claims/${claimId}/decide`, 'tok-admin',
    { outcome: 'approve_partial', approved_amount_kobo: 600_000 });
  assert.equal(res.json.code, 'REASON_REQUIRED');
  res = await call('POST', `/api/guarantee/admin/claims/${claimId}/decide`, 'tok-admin',
    { outcome: 'approve_partial', reason: 'r', approved_amount_kobo: 1_000_000 });
  assert.equal(res.status, 400); // partial must be < claimed

  res = await call('POST', `/api/guarantee/admin/claims/${claimId}/review`, 'tok-admin', {});
  assert.equal(res.json.data.claim.status, 'under_review');
  res = await call('POST', `/api/guarantee/admin/claims/${claimId}/decide`, 'tok-admin', {
    outcome: 'approve_partial', reason: 'Damage partly pre-existing; fund covers repair share.',
    approved_amount_kobo: 600_000,
  });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.data.claim.status, 'partially_approved');
  assert.equal(res.json.data.claim.decision.approvedAmountKobo, 600_000);
  assert.ok(res.json.data.claim.timeline.some((e) => e.action === 'decision_approve_partial'));
  // Responses closed after decision.
  assert.equal((await call('POST', `/api/guarantee/claims/${claimId}/respond`, 'tok-artisan',
    { message: 'more' })).status, 409);

  // Payout ₦6,000 > fund balance ₦2,000: blocked without override.
  res = await call('POST', `/api/guarantee/admin/claims/${claimId}/payout`, 'tok-admin', {
    method: 'manual_transfer', reference: 'TRF-123', date: '2026-12-24',
  });
  assert.equal(res.status, 409);
  assert.equal(res.json.code, 'GUARANTEE_FUND_INSUFFICIENT');
  assert.equal(res.json.details.balance_kobo, 200_000);
  // Override needs a reason.
  res = await call('POST', `/api/guarantee/admin/claims/${claimId}/payout`, 'tok-admin', {
    method: 'manual_transfer', reference: 'TRF-123', date: '2026-12-24', override: true,
  });
  assert.equal(res.json.code, 'OVERRIDE_REASON_REQUIRED');
  // Manual payout needs reference + date.
  res = await call('POST', `/api/guarantee/admin/claims/${claimId}/payout`, 'tok-admin', {
    method: 'manual_transfer', override: true, override_reason: 'owner top-up pending',
  });
  assert.equal(res.json.code, 'REFERENCE_REQUIRED');

  res = await call('POST', `/api/guarantee/admin/claims/${claimId}/payout`, 'tok-admin', {
    method: 'manual_transfer', reference: 'TRF-123', date: '2026-12-24',
    override: true, override_reason: 'Owner approved covering the shortfall this month.',
  });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.data.claim.status, 'paid');
  assert.equal(res.json.data.claim.payout.method, 'manual_transfer');
  assert.equal(res.json.data.claim.payout.reference, 'TRF-123');
  assert.equal(res.json.data.claim.payout.override, true);
  assert.equal(db.get('jobs/job1').openGuaranteeClaimId, undefined);
  const entry = db.get(`guaranteeFundLedger/claim_payout_${claimId}`);
  assert.equal(entry.signedKobo, -600_000);
  assert.equal(entry.override, true);
  assert.equal(await GuaranteeService.fundBalanceKobo(), -400_000); // honest negative
  // Double payout blocked.
  assert.equal((await call('POST', `/api/guarantee/admin/claims/${claimId}/payout`, 'tok-admin', {
    method: 'wallet_credit', override: true, override_reason: 'again',
  })).status, 409);

  // Admin adjustment tops the fund back up; dashboard reflects everything.
  res = await call('POST', '/api/guarantee/admin/adjust', 'tok-admin', {
    amount_kobo: 1_000_000, reason: 'Owner top-up',
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.balance_kobo, 600_000);
  assert.equal((await call('POST', '/api/guarantee/admin/adjust', 'tok-admin',
    { amount_kobo: 100 })).json.code, 'REASON_REQUIRED');

  const dash = await call('GET', '/api/guarantee/admin/dashboard', 'tok-admin');
  assert.equal(dash.status, 200, JSON.stringify(dash.json));
  const d = dash.json.data.dashboard;
  assert.equal(d.balance_kobo, 600_000);
  assert.equal(d.levies_in_kobo, 200_000);
  assert.equal(d.claims_paid_kobo, 600_000);
  assert.equal(d.liability_kobo, 0);
  assert.equal(d.open_claims, 0);
  assert.equal(d.levy_paid_jobs, 1);
  assert.equal(d.claim_rate, 1);
  assert.equal(d.queue.length, 0);
  assert.equal(d.ledger.length, 3);
  assert.equal(d.config.active, false);
});

test('reject frees the lock; cumulative cap across claims; wallet-credit payout', async () => {
  seed(); setGuarantee({});
  seedCompletedLevyJob();
  // Top up so balance guard is not the subject here.
  await GuaranteeService.adjustFund('admin1', { amount_kobo: 10_000_000, reason: 'seed fund' });

  let res = await call('POST', '/api/guarantee/claims', 'tok-client', CLAIM_BODY(seedEvidence()));
  const firstId = res.json.data.claim.id;
  res = await call('POST', `/api/guarantee/admin/claims/${firstId}/decide`, 'tok-admin', {
    outcome: 'reject', reason: 'Evidence shows pre-existing damage.',
  });
  assert.equal(res.json.data.claim.status, 'rejected');
  assert.equal(db.get('jobs/job1').openGuaranteeClaimId, undefined);

  // New claim after rejection; approve full ₦10,000, pay to wallet.
  res = await call('POST', '/api/guarantee/claims', 'tok-client',
    CLAIM_BODY(seedEvidence('client1', '11112222333344445555666677778888')));
  assert.equal(res.status, 201, JSON.stringify(res.json));
  const secondId = res.json.data.claim.id;
  await call('POST', `/api/guarantee/admin/claims/${secondId}/decide`, 'tok-admin', {
    outcome: 'approve_full', reason: 'Evidence and artisan response confirm job-caused damage.',
  });
  res = await call('POST', `/api/guarantee/admin/claims/${secondId}/payout`, 'tok-admin', {
    method: 'wallet_credit',
  });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.data.claim.payout.method, 'wallet_credit');
  assert.ok(res.json.data.claim.payout.reference); // wallet lot id recorded
  const wallet = await call('GET', '/api/wallet/me', 'tok-client');
  assert.equal(wallet.json.data.available_kobo, 1_000_000);

  // Remaining cap is ₦40,000: a ₦45,000 claim exceeds it, ₦40,000 fits.
  res = await call('POST', '/api/guarantee/claims', 'tok-client',
    CLAIM_BODY(seedEvidence('client1', '9999aaaabbbbccccddddeeeeffff0000'), { claimed_amount_kobo: 4_500_000 }));
  assert.equal(res.json.code, 'CLAIM_EXCEEDS_CAP');
  res = await call('POST', '/api/guarantee/claims', 'tok-client',
    CLAIM_BODY(seedEvidence('client1', '9999aaaabbbbccccddddeeeeffff0000'), { claimed_amount_kobo: 4_000_000 }));
  assert.equal(res.status, 201, JSON.stringify(res.json));
  // Withdraw frees the lock again.
  const thirdId = res.json.data.claim.id;
  res = await call('POST', `/api/guarantee/claims/${thirdId}/withdraw`, 'tok-client', {});
  assert.equal(res.json.data.claim.status, 'withdrawn');
  assert.equal(db.get('jobs/job1').openGuaranteeClaimId, undefined);
});

test('analytics + ops include guarantee KPIs and open-claim queue; levy is not revenue', async () => {
  seed(); setGuarantee({ percent: 2 });
  seedCompletedLevyJob();
  const created = await call('POST', '/api/guarantee/claims', 'tok-client', CLAIM_BODY(seedEvidence()));
  assert.equal(created.status, 201);

  const analytics = await call('GET', '/api/admin/analytics', 'tok-admin');
  assert.equal(analytics.status, 200, JSON.stringify(analytics.json).slice(0, 400));
  const g = analytics.json.data.kpis.guarantee;
  assert.equal(g.active, true);
  assert.equal(g.fund_balance_current.kobo, 200_000);
  assert.equal(g.levies_in.kobo, 200_000);
  assert.equal(g.liability_current.kobo, 1_000_000); // open claim exposure at claimed amount
  assert.equal(g.open_claims, 1);
  assert.equal(g.claims_created.value, 1);
  assert.equal(g.levy_paid_jobs, 1);
  assert.equal(g.claim_rate, 1);
  assert.match(analytics.json.data.definitions.guarantee, /not platform revenue/);
  // Settled revenue = fee + commission only (₦500 + ₦10,000), levy excluded.
  assert.equal(analytics.json.data.kpis.platform_revenue.kobo, 1_050_000);

  const ops = await call('GET', '/api/admin/ops', 'tok-admin');
  assert.equal(ops.json.data.queues.guarantee_claims.count, 1);
  assert.equal(ops.json.data.queues.guarantee_claims.items[0].claim_id, created.json.data.claim.id);
  setGuarantee({});
});

test('summarize: derived balance, liability states, claim rate without levy jobs', () => {
  const summary = summarize(
    [
      { type: 'levy_in', signedKobo: 500, createdAt: new Date() },
      { type: 'admin_adjustment', signedKobo: -100, createdAt: new Date() },
      { type: 'claim_payout', signedKobo: -200, createdAt: new Date() },
    ],
    [
      { status: 'approved', claimedAmountKobo: 900, decision: { approvedAmountKobo: 700 }, createdAt: new Date() },
      { status: 'under_review', claimedAmountKobo: 300, createdAt: new Date() },
      { status: 'paid', claimedAmountKobo: 200, decision: { approvedAmountKobo: 200 }, createdAt: new Date() },
    ],
    [],
  );
  assert.equal(summary.balance_kobo, 200);
  assert.equal(summary.liability_kobo, 1000); // 700 approved-unpaid + 300 undecided
  assert.equal(summary.claim_rate, 0);
  assert.equal(NotificationService.TEMPLATES.guarantee_claim_update, 'artiva_guarantee_claim_update');
  assert.deepEqual(
    NotificationService.templateParams('guarantee_claim_update', { name: 'Ada', outcome: 'paid', amount: 6000 }),
    ['Ada', 'paid', '₦6,000', 'https://artiva.example'],
  );
});

test('dispute refund returns levy + ledger reversal; dispute split keeps levy and job claimable', async () => {
  const { DisputeService } = require('../src/services/disputes');
  const seedHeld = () => {
    seed(); setGuarantee({});
    db.seed('jobs/job1', {
      clientId: 'client1', artisanId: 'a1', status: 'in_progress',
      escrowStatus: 'HELD', escrow_status: 'HELD', paymentReference: 'pay1',
      trade: 'Plumbers', title: 'Fix pipes', budget: 100000, locked_job_value: 100000,
      createdAt: new Date(), updatedAt: new Date(),
    });
    db.seed('payments/pay1', {
      reference: 'pay1', jobId: 'job1', clientId: 'client1', artisanId: 'a1',
      jobValue: 100000, platformFee: 500, commission: 10000, artisanLabor: 90000,
      amount: 102500, grossTotalKobo: 10_250_000, cashDueKobo: 10_250_000, cashPaidKobo: 10_250_000,
      guaranteeActive: true, guaranteeLevyKobo: 200_000, guaranteeLevyPercent: 2,
      guaranteeCapKobo: 5_000_000, guaranteeWindowDays: 30,
      status: 'paid', escrowStatus: 'HELD', proformaDisbursedTotal: 0,
      paidAt: new Date(), createdAt: new Date(), updatedAt: new Date(),
    });
    db.seed('guaranteeFundLedger/levy_pay1', {
      type: 'levy_in', signedKobo: 200_000, jobId: 'job1', paymentReference: 'pay1',
      createdAt: new Date(),
    });
  };

  seedHeld();
  let dispute = await DisputeService.open({
    jobId: 'job1', uid: 'client1', isAdmin: false,
    body: { reason_category: 'work_not_done', description: 'Artisan never showed up for the job.' },
  });
  assert.equal(dispute.money.guaranteeLevyKobo, 200_000);
  assert.equal(dispute.money.maxRefundKobo, 10_250_000); // includes levy
  dispute = await DisputeService.decide(dispute.id, 'admin1', {
    outcome: 'refund', reason: 'No work done; full refund including levy.',
  });
  assert.equal(dispute.status, 'resolved_refund');
  assert.equal(paystackCalls.refund.at(-1).amountInKobo, undefined); // full transaction incl. levy
  assert.equal(db.get('guaranteeFundLedger/levy_refund_pay1').signedKobo, -200_000);
  assert.equal(await GuaranteeService.fundBalanceKobo(), 0);
  assert.equal(db.get('payments/pay1').guaranteeLevyRefundedKobo, 200_000);

  seedHeld();
  dispute = await DisputeService.open({
    jobId: 'job1', uid: 'client1', isAdmin: false,
    body: { reason_category: 'work_quality', description: 'Work was half done and poorly finished.' },
  });
  dispute = await DisputeService.decide(dispute.id, 'admin1', {
    outcome: 'split', reason: 'Half the work was usable.', artisan_percent: 50,
  });
  assert.equal(dispute.status, 'resolved_split');
  assert.equal(db.get('guaranteeFundLedger/levy_refund_pay1'), undefined);
  assert.equal(await GuaranteeService.fundBalanceKobo(), 200_000);
  assert.equal(db.get('jobs/job1').status, 'completed');
  const elig = await GuaranteeService.eligibility('job1', 'client1');
  assert.equal(elig.eligible, true); // split-settled job stays claimable
});
