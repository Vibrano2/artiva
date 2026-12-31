process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.CRON_SECRET = 'test-cron-secret';
process.env.CORS_ORIGINS = 'https://app.example';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { PaystackService } = require('../src/services/paystack');
const { EscrowService } = require('../src/services/escrow');
const { ProformaService } = require('../src/services/proforma');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-client2': { uid: 'client2', email: 'other@example.com' },
  'tok-artisan': { uid: 'artisan1', phone_number: '+2348000000001', auth_time: Math.floor(Date.now() / 1000) },
  'tok-artisan2': { uid: 'artisan2', phone_number: '+2348000000002', auth_time: Math.floor(Date.now() / 1000) },
  'tok-admin': { uid: 'admin1', email: 'admin@example.com' },
  'tok-new': { uid: 'newuser1', phone_number: '+2348000000009' },
};

let db;
let transfers;
let refunds;

function stubPaystack() {
  transfers = [];
  refunds = [];
  PaystackService.initializePayment = async ({ reference }) => ({
    authorization_url: 'https://checkout.paystack.com/fake', access_code: 'ac_fake', reference,
  });
  PaystackService.verifyTransaction = async (reference) => ({
    status: 'success', reference, amount: 1050000, currency: 'NGN',
  });
  PaystackService.initiateTransfer = async (args) => {
    transfers.push(args);
    return { status: 'success', transfer_code: `TRF_${transfers.length}` };
  };
  PaystackService.refundTransaction = async (args) => { refunds.push(args); return { status: true }; };
  PaystackService.resolveAccount = async ({ accountNumber }) => ({ account_number: accountNumber, account_name: 'Resolved Name', bank_id: 1 });
  PaystackService.createTransferRecipient = async () => ({ recipient_code: 'RCP_fake' });
  PaystackService.listBanks = async () => [{ name: 'Test Bank', code: '001' }];
}

function seedBase() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  stubPaystack();
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada', email: 'client@example.com' });
  db.seed('users/artisan1', { uid: 'artisan1', role: 'artisan' });
  db.seed('artisanProfiles/artisan1', {
    uid: 'artisan1', first_name: 'Bola', last_name: 'Fix', name: 'Bola Fix', trade: 'Electricians',
    services: ['Wiring'], isVerified: true, verified: true, available: true, is_available: true,
    reputation_score: 4.5, completed_jobs: 10, no_response_flags: 0,
    bankDetails: { accountNumber: '0123456789', bankCode: '001', recipientCode: 'RCP_secret' },
    phone: '+2348000000001',
  });
  db.seed('privateArtisans/artisan1', {
    uid: 'artisan1', nin: '12345678901', phone: '+2348000000001',
    bankDetails: { accountNumber: '0123456789', bankCode: '001', accountName: 'Bola Fix', recipientCode: 'RCP_secret', bankVerified: true },
  });
}

function seedJob(overrides = {}) {
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electrical', trade_needed: 'Electrical',
    description: 'Fix wiring', budget: 10000, job_value: 10000, locked_job_value: 10000,
    status: 'matched', escrowStatus: 'unfunded', location: { city: 'Abuja', address: 'Life Camp' },
    ...overrides,
  });
}

function seedPayment(overrides = {}) {
  db.seed('payments/ref1', {
    reference: 'ref1', jobId: 'job1', clientId: 'client1', artisanId: 'artisan1',
    jobValue: 10000, platformFee: 500, commission: 1000, artisanLabor: 9000,
    amount: 10500, currency: 'NGN', status: 'pending', escrowStatus: 'pending',
    proformaDisbursedTotal: 0, ...overrides,
  });
}

let server; let base;
before(async () => {
  seedBase();
  const app = express();
  const { corsMiddleware } = require('../src/middleware/security');
  app.use(corsMiddleware);
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use('/api/auth', require('../src/routes/auth'));
  app.use('/api/artisans', require('../src/routes/artisans'));
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use('/api/payments', require('../src/routes/payments'));
  app.use('/api/proforma', require('../src/routes/proforma'));
  app.use('/api/chat', require('../src/routes/chat'));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use('/api/cron', require('../src/routes/cron'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({ success: false, error: err.message, code: err.code }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json, headers: res.headers };
}

function webhook(payload, secret = process.env.PAYSTACK_SECRET_KEY) {
  const raw = JSON.stringify(payload);
  const signature = crypto.createHmac('sha512', secret).update(raw).digest('hex');
  return fetch(`${base}/api/payments/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-paystack-signature': signature },
    body: raw,
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
}

const chargeSuccess = (amount = 1050000, reference = 'ref1') => ({
  event: 'charge.success', data: { reference, amount, currency: 'NGN', status: 'success' },
});

test('webhook: bad signature rejected, payment not marked paid', async () => {
  seedBase(); seedJob(); seedPayment();
  const res = await webhook(chargeSuccess(), 'wrong-secret');
  assert.equal(res.status, 401);
  assert.equal(db.get('payments/ref1').status, 'pending');
});

test('webhook: valid signature marks HELD; replay after refund cannot resurrect', async () => {
  seedBase(); seedJob(); seedPayment();
  let res = await webhook(chargeSuccess());
  assert.equal(res.status, 200);
  assert.equal(db.get('payments/ref1').escrowStatus, 'HELD');
  assert.equal(db.get('jobs/job1').escrowStatus, 'HELD');

  await EscrowService.refundPayment('job1', 'test');
  assert.equal(db.get('payments/ref1').status, 'refunded');
  assert.equal(refunds.length, 1);

  res = await webhook(chargeSuccess());
  assert.equal(res.json.processed, false);
  assert.equal(db.get('payments/ref1').status, 'refunded');
  assert.equal(db.get('payments/ref1').escrowStatus, 'REFUNDED');
});

test('mark-paid: amount mismatch and wrong currency rejected', async () => {
  seedBase(); seedJob(); seedPayment();
  await assert.rejects(
    EscrowService.markPaymentPaid('ref1', { status: 'success', amount: 100, currency: 'NGN' }),
    (err) => err.code === 'AMOUNT_MISMATCH',
  );
  await assert.rejects(
    EscrowService.markPaymentPaid('ref1', { status: 'success', amount: 1050000, currency: 'USD' }),
    (err) => err.code === 'CURRENCY_MISMATCH',
  );
  assert.equal(db.get('payments/ref1').status, 'pending');
});

test('proforma: double-approve pays once; reject after disburse blocked', async () => {
  seedBase(); seedJob({ escrowStatus: 'HELD', paymentReference: 'ref1' });
  seedPayment({ status: 'paid', escrowStatus: 'HELD' });
  db.seed('proformas/pro1', {
    jobId: 'job1', artisanId: 'artisan1', supplier_name: 'Supplier', total_amount: 2000,
    status: 'pending', payoutStatus: 'pending',
  });
  const first = await ProformaService.approve('pro1', { supplierRecipientCode: 'RCP_supplier' });
  assert.equal(first.status, 'approved');
  assert.equal(transfers.length, 1);
  assert.equal(transfers[0].reference, 'proforma_pro1');
  assert.equal(transfers[0].amountInKobo, 200000);
  assert.equal(db.get('payments/ref1').proformaDisbursedTotal, 2000);

  const second = await ProformaService.approve('pro1', { supplierRecipientCode: 'RCP_supplier' });
  assert.equal(second.alreadyApproved, true);
  assert.equal(transfers.length, 1);

  await assert.rejects(ProformaService.reject('pro1', 'too late'), (err) => err.status === 409);
});

test('proforma: cumulative cap vs escrow enforced; transfer failure returns to pending', async () => {
  seedBase(); seedJob({ escrowStatus: 'HELD', paymentReference: 'ref1' });
  seedPayment({ status: 'paid', escrowStatus: 'HELD', proformaDisbursedTotal: 8000 });
  db.seed('proformas/pro2', {
    jobId: 'job1', artisanId: 'artisan1', supplier_name: 'Supplier', total_amount: 2000,
    status: 'pending', payoutStatus: 'pending',
  });
  // 8000 already disbursed + 2000 > artisanLabor 9000
  await assert.rejects(
    ProformaService.approve('pro2', { supplierRecipientCode: 'RCP_supplier' }),
    (err) => err.code === 'PROFORMA_CAP_EXCEEDED',
  );
  assert.equal(transfers.length, 0);
  assert.equal(db.get('proformas/pro2').status, 'pending');

  db.seed('proformas/pro3', {
    jobId: 'job1', artisanId: 'artisan1', supplier_name: 'Supplier', total_amount: 500,
    status: 'pending', payoutStatus: 'pending',
  });
  PaystackService.initiateTransfer = async () => { throw new Error('transfer failed'); };
  await assert.rejects(ProformaService.approve('pro3', { supplierRecipientCode: 'RCP_supplier' }));
  assert.equal(db.get('proformas/pro3').status, 'pending');
  assert.equal(db.get('proformas/pro3').payoutStatus, 'pending');
});

test('release: pays artisan exactly once (held − disbursed − fee − commission)', async () => {
  seedBase(); seedJob({ status: 'completed', escrowStatus: 'HELD', paymentReference: 'ref1' });
  seedPayment({ status: 'paid', escrowStatus: 'HELD', proformaDisbursedTotal: 2000 });
  const result = await EscrowService.releaseEscrowPayout('job1', { uid: 'client1' });
  assert.equal(result.artisanNetLabor, 7000); // 10000 − 1000 commission − 2000 disbursed
  assert.equal(transfers.length, 1);
  assert.equal(transfers[0].amountInKobo, 700000);
  assert.equal(transfers[0].reference, 'escrow_release_job1');
  assert.equal(transfers[0].recipientCode, 'RCP_secret');
  assert.equal(db.get('payments/ref1').escrowStatus, 'RELEASED');

  const again = await EscrowService.releaseEscrowPayout('job1', { uid: 'client1' });
  assert.equal(again.alreadyReleased, true);
  assert.equal(transfers.length, 1);
});

test('refund after release blocked; refund after disbursement blocked', async () => {
  seedBase(); seedJob({ status: 'completed', escrowStatus: 'RELEASED', paymentReference: 'ref1' });
  seedPayment({ status: 'paid', escrowStatus: 'RELEASED' });
  await assert.rejects(EscrowService.refundPayment('job1'), (err) => err.code === 'ALREADY_RELEASED');
  assert.equal(refunds.length, 0);

  seedBase(); seedJob({ escrowStatus: 'HELD', paymentReference: 'ref1' });
  seedPayment({ status: 'paid', escrowStatus: 'HELD', proformaDisbursedTotal: 100 });
  await assert.rejects(EscrowService.refundPayment('job1'), (err) => err.code === 'ALREADY_DISBURSED');
  assert.equal(refunds.length, 0);
});

test('public artisan profile/list strip bank, phone, NIN, recipient code', async () => {
  seedBase();
  const detail = await call('GET', '/api/artisans/artisan1');
  assert.equal(detail.status, 200);
  const raw = JSON.stringify(detail.json);
  assert.ok(!raw.includes('0123456789') && !raw.includes('RCP_secret') && !raw.includes('12345678901') && !raw.includes('+2348000000001'));
  assert.equal(detail.json.data.first_name, 'Bola');

  const list = await call('GET', '/api/artisans?trade=Electrical');
  assert.equal(list.json.data.artisans.length, 1); // Electricians profile matches Electrical filter
  assert.ok(!JSON.stringify(list.json).includes('RCP_secret'));
});

test('IDOR: stranger cannot read job, proformas, chat; missing job chat 404', async () => {
  seedBase(); seedJob();
  assert.equal((await call('GET', '/api/jobs/job1', { token: 'tok-client2' })).status, 403);
  assert.equal((await call('GET', '/api/jobs/job1', { token: 'tok-client' })).status, 200);
  assert.equal((await call('GET', '/api/proforma/job/job1', { token: 'tok-client2' })).status, 403);
  assert.equal((await call('GET', '/api/chat/job/job1', { token: 'tok-client2' })).status, 403);
  assert.equal((await call('GET', '/api/chat/job/nope', { token: 'tok-client' })).status, 404);
  assert.equal((await call('GET', '/api/payments/verify/ref1', { token: 'tok-client2' })).status, 404);
  seedPayment();
  assert.equal((await call('GET', '/api/payments/verify/ref1', { token: 'tok-client2' })).status, 403);
});

test('cron endpoints fail closed without secret/admin', async () => {
  seedBase();
  assert.equal((await call('GET', '/api/cron/check-no-response')).status, 401);
  assert.equal((await call('GET', '/api/cron/check-no-response', { headers: { 'x-cron-secret': 'wrong' } })).status, 401);
  assert.equal((await call('GET', '/api/cron/check-no-response', { token: 'tok-client' })).status, 403);
  const ok = await call('GET', '/api/cron/check-no-response', { headers: { 'x-cron-secret': 'test-cron-secret' } });
  assert.equal(ok.status, 200);
});

test('auth: role never from client; artisan derived; send-otp validates, reset honest 501', async () => {
  seedBase();
  const escalated = await call('POST', '/api/auth/login', { body: { idToken: 'tok-new', role: 'admin' } });
  assert.equal(escalated.json.user.role, 'client');
  const artisan = await call('POST', '/api/auth/login', { body: { idToken: 'tok-artisan', role: 'client' } });
  assert.equal(artisan.json.user.role, 'artisan');
  const me = await call('GET', '/api/auth/me', { token: 'tok-admin' });
  assert.equal(me.json.user.role, 'admin');
  assert.equal((await call('POST', '/api/auth/phone/send-otp', { body: { phone: '+2348' } })).status, 400);
  assert.equal((await call('POST', '/api/auth/reset-password', { body: { email: 'a@b.c' } })).status, 501);
});

test('artisan registration: NDPR consent required; bank resolved; re-register preserves trust', async () => {
  seedBase();
  const payload = {
    first_name: 'New', last_name: 'Artisan', trade: 'Plumbers', experience_years: 3,
    services: ['Leak Repair'], nin: '12345678901', location: { city: 'Abuja', area: 'Life Camp' },
    bank_details: { account_name: 'Whatever', account_number: '0123456789', bank_code: '001' },
  };
  const noConsent = await call('POST', '/api/artisans', { token: 'tok-artisan2', body: payload });
  assert.equal(noConsent.status, 400);
  assert.equal(noConsent.json.code, 'NDPR_CONSENT_REQUIRED');

  const ok = await call('POST', '/api/artisans', { token: 'tok-artisan2', body: { ...payload, ndpr_consent: true } });
  assert.equal(ok.status, 201);
  assert.equal(db.get('privateArtisans/artisan2').bankDetails.accountName, 'Resolved Name');
  assert.equal(db.get('privateArtisans/artisan2').bankDetails.bankVerified, true);
  assert.equal(db.get('users/artisan2').role, 'artisan');

  // Verified artisan re-registering keeps verification/reputation/flags.
  db.seed('artisanProfiles/artisan1', { ...db.get('artisanProfiles/artisan1'), no_response_flags: 2 });
  const again = await call('POST', '/api/artisans', {
    token: 'tok-artisan',
    body: { first_name: 'Bola', last_name: 'Fix', trade: 'Electricians', nin: '12345678901', ndpr_consent: true },
  });
  assert.equal(again.status, 200);
  assert.equal(db.get('artisanProfiles/artisan1').isVerified, true);
  assert.equal(db.get('artisanProfiles/artisan1').reputation_score, 4.5);
  assert.equal(db.get('artisanProfiles/artisan1').no_response_flags, 2);
});

test('admin: verify {} approves, reject endpoint rejects, shapes match adminService', async () => {
  seedBase();
  db.seed('artisanProfiles/artisan2', { uid: 'artisan2', first_name: 'New', trade: 'Plumbers', isVerified: false, verificationStatus: 'pending' });
  db.seed('privateArtisans/artisan2', { uid: 'artisan2', nin: '12345678901', idDocumentPath: 'uploads/id-documents/abc.jpg' });
  const queue = await call('GET', '/api/admin/verification-queue?limit=100', { token: 'tok-admin' });
  assert.equal(queue.json.data.artisans[0].verification.nin, '12345678901');

  const approved = await call('POST', '/api/admin/verify/artisan2', { token: 'tok-admin', body: {} });
  assert.equal(approved.status, 200);
  assert.equal(db.get('artisanProfiles/artisan2').isVerified, true);

  const rejected = await call('POST', '/api/admin/reject/artisan2', { token: 'tok-admin', body: { reason: 'Blurry ID' } });
  assert.equal(rejected.status, 200);
  assert.equal(db.get('artisanProfiles/artisan2').isVerified, false);
  assert.equal(db.get('artisanProfiles/artisan2').verificationStatus, 'rejected');

  const analyticsRes = await call('GET', '/api/admin/analytics', { token: 'tok-admin' });
  assert.equal(typeof analyticsRes.json.data.users.artisans, 'number');
  assert.equal(typeof analyticsRes.json.data.revenue.total_held, 'number');
  assert.equal((await call('GET', '/api/admin/analytics', { token: 'tok-client' })).status, 403);
});

test('matching + select + initialize via match_id; no fabricated distance', async () => {
  seedBase(); seedJob({ artisanId: null, status: 'open', locked_job_value: null });
  const matched = await call('POST', '/api/jobs/job1/match', { token: 'tok-client' });
  assert.equal(matched.status, 200);
  assert.equal(matched.json.data.matches.length, 1);
  assert.equal(matched.json.data.matches[0].distance_km, null);
  assert.ok(matched.json.data.matches[0].score <= 1);
  assert.equal(matched.json.data.matches[0].artisan.uid, 'artisan1');

  const badPrice = await call('POST', '/api/jobs/job1/select-artisan', {
    token: 'tok-client', body: { artisan_id: 'artisan1', agreed_price: -5 },
  });
  assert.equal(badPrice.status, 400);

  const selected = await call('POST', '/api/jobs/job1/select-artisan', {
    token: 'tok-client', body: { artisan_id: 'artisan1' },
  });
  assert.equal(selected.status, 200);
  const matchId = selected.json.data.match_id;
  assert.ok(matchId);

  const init = await call('POST', '/api/payments/initialize', { token: 'tok-client', body: { match_id: matchId } });
  assert.equal(init.status, 200);
  assert.equal(init.json.authorization_url, 'https://checkout.paystack.com/fake');
  assert.ok(init.json.reference.startsWith('artiva_') && init.json.reference.length > 30);

  // Re-initialize is idempotent: identical pending checkout is reused,
  // never superseded (a paid superseded checkout stranded money).
  const firstRef = init.json.reference;
  const init2 = await call('POST', '/api/payments/initialize', { token: 'tok-client', body: { match_id: matchId } });
  assert.equal(init2.json.reference, firstRef);
  assert.equal(db.get(`payments/${firstRef}`).status, 'pending');

  // Another client cannot pay this match.
  assert.equal((await call('POST', '/api/payments/initialize', { token: 'tok-client2', body: { match_id: matchId } })).status, 403);
});

test('state machine: no reassign/price change after payment; no re-pay completed', async () => {
  seedBase(); seedJob({ escrowStatus: 'HELD', paymentReference: 'ref1' });
  seedPayment({ status: 'paid', escrowStatus: 'HELD' });
  const reselect = await call('POST', '/api/jobs/job1/select-artisan', {
    token: 'tok-client', body: { artisan_id: 'artisan1', agreed_price: 1 },
  });
  assert.equal(reselect.status, 409);

  seedBase(); seedJob({ status: 'completed', escrowStatus: 'RELEASED', paymentReference: 'ref1' });
  db.seed('matches/job1_artisan1', { jobId: 'job1', clientId: 'client1', artisanId: 'artisan1', status: 'accepted' });
  const repay = await call('POST', '/api/payments/initialize', { token: 'tok-client', body: { match_id: 'job1_artisan1' } });
  assert.equal(repay.status, 409);
});

test('chat: {content} payload, participant shape, artisan contact clears deadline', async () => {
  seedBase(); seedJob({ escrowStatus: 'HELD', paymentReference: 'ref1', noResponseDeadline: new Date(Date.now() + 3600e3) });
  const sent = await call('POST', '/api/chat/job/job1', { token: 'tok-artisan', body: { content: 'On my way' } });
  assert.equal(sent.status, 201);
  assert.equal(sent.json.data.message.content, 'On my way');
  assert.equal(sent.json.data.message.sender_uid, 'artisan1');
  assert.equal(db.get('jobs/job1').noResponseDeadline, undefined);

  const list = await call('GET', '/api/chat/job/job1', { token: 'tok-client' });
  assert.equal(list.json.data.messages.length, 1);
  assert.equal(list.json.data.messages[0].content, 'On my way');
});

test('proforma submit: ownership + uploaded invoice required', async () => {
  seedBase(); seedJob();
  db.seed('uploads/up1', { path: 'uploads/proforma/abcdef0123456789.jpg', uid: 'artisan1', jobId: 'job1' });
  const payload = {
    job_id: 'job1', supplier_name: 'Supplier', total_amount: 2000,
    invoice_document_path: 'uploads/proforma/abcdef0123456789.jpg',
  };
  assert.equal((await call('POST', '/api/proforma/submit', { token: 'tok-artisan2', body: payload })).status, 403);
  const ok = await call('POST', '/api/proforma/submit', { token: 'tok-artisan', body: payload });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.data.invoice.total_amount, 2000);
  const badAmount = await call('POST', '/api/proforma/submit', { token: 'tok-artisan', body: { ...payload, total_amount: 0 } });
  assert.equal(badAmount.status, 400);
});

test('CORS: only allowlisted origins get credentialed CORS headers', async () => {
  seedBase();
  const evil = await fetch(`${base}/api/artisans`, { headers: { Origin: 'https://evil.example' } });
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
  const good = await fetch(`${base}/api/artisans`, { headers: { Origin: 'https://app.example' } });
  assert.equal(good.headers.get('access-control-allow-origin'), 'https://app.example');
});

test('complete endpoint releases + records rating; tracking transitions guarded', async () => {
  seedBase(); seedJob({ status: 'in_progress', escrowStatus: 'HELD', paymentReference: 'ref1' });
  seedPayment({ status: 'paid', escrowStatus: 'HELD' });
  assert.equal((await call('POST', '/api/jobs/job1/tracking/start', { token: 'tok-client' })).status, 403);
  const started = await call('POST', '/api/jobs/job1/tracking/start', { token: 'tok-artisan' });
  assert.equal(started.json.data.tracking_state, 'en_route');
  const arrived = await call('POST', '/api/jobs/job1/tracking/arrive', { token: 'tok-artisan' });
  assert.equal(arrived.json.data.tracking_state, 'arrived');

  const completed = await call('POST', '/api/jobs/job1/complete', { token: 'tok-client', body: { rating: 5, review: 'Great' } });
  assert.equal(completed.status, 200);
  assert.equal(completed.json.data.escrowStatus, 'RELEASED');
  assert.equal(completed.json.data.rating_recorded, true);
  assert.equal(transfers.length, 1);
  assert.equal(db.get('jobs/job1').status, 'completed');
});

test('job create validation + banks/resolve shapes', async () => {
  seedBase();
  const bad = await call('POST', '/api/jobs', { token: 'tok-client', body: { trade_needed: 'Electrical', description: 'x', budget: 0 } });
  assert.equal(bad.status, 400);
  const ok = await call('POST', '/api/jobs', {
    token: 'tok-client',
    body: { trade_needed: 'Electrical', title: 'Fix', description: 'Wiring', budget: 15000, location: { city: 'Abuja' }, urgency: 'Today', photos: [] },
  });
  assert.equal(ok.status, 201);
  assert.ok(ok.json.data.job.job_id);

  const banks = await call('GET', '/api/payments/banks', { token: 'tok-client' });
  assert.equal(banks.json.data.banks[0].code, '001');
  const resolved = await call('POST', '/api/payments/resolve-account', {
    token: 'tok-artisan', body: { account_number: '0123456789', bank_code: '001' },
  });
  assert.equal(resolved.json.data.account_name, 'Resolved Name');
});

test('uploads: proforma invoice, work photo, ID document are owner-only private files', async () => {
  seedBase(); seedJob();
  const png = new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: 'image/png' });
  const upload = async (path, token) => {
    const form = new FormData();
    form.append('file', png, 'x.png');
    const res = await fetch(`${base}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  };
  const invoice = await upload('/api/proforma/upload/job1', 'tok-artisan');
  assert.equal(invoice.status, 201);
  assert.match(invoice.json.data.path, /^uploads\/proforma\/[a-f0-9]+\.png$/);
  assert.equal((await upload('/api/proforma/upload/job1', 'tok-artisan2')).status, 403);

  const photo = await upload('/api/artisans/artisan1/photo', 'tok-artisan');
  assert.equal(photo.status, 201);
  assert.equal(photo.json.data.work_photos.length, 1);
  assert.equal((await upload('/api/artisans/artisan1/photo', 'tok-client')).status, 403);

  const idDoc = await upload('/api/artisans/artisan1/id-document', 'tok-artisan');
  assert.equal(idDoc.status, 201);
  assert.equal(idDoc.json.data.id_uploaded, true);
  assert.equal(idDoc.json.data.path, undefined); // document path never returned
  assert.match(db.get('privateArtisans/artisan1').idDocumentPath, /^uploads\/id-documents\//);

  const patched = await call('PATCH', '/api/artisans/me', { token: 'tok-artisan', body: { is_available: false, tagline: 'Fast' } });
  assert.equal(patched.json.data.profile.is_available, false);
  assert.equal(patched.json.data.profile.tagline, 'Fast');

  db.seed('ratings/job9', { jobId: 'job9', artisanId: 'artisan1', clientId: 'client1', score: 5, review: 'Great' });
  const reviews = await call('GET', '/api/artisans/artisan1/reviews');
  assert.equal(reviews.json.data.reviews[0].rating, 5);
  assert.ok(!JSON.stringify(reviews.json).includes('client1'));
});
