process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'super1';
process.env.ADMIN_MFA_PEPPER = 'unit-test-mfa-pepper';
delete process.env.OTP_PEPPER;
delete process.env.FILE_LINK_SECRET;
delete process.env.SECURITY_ALERT_EMAIL;
delete process.env.PAYOUTS_PAUSED;
delete process.env.SMTP_HOST; delete process.env.SMTP_USER; delete process.env.SMTP_PASS;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const Detection = require('../src/services/securityDetection');
const Lockout = require('../src/services/accountLockout');
const AdminMfa = require('../src/services/adminMfa');
const AdminUsers = require('../src/services/adminUsers');
const { WalletService } = require('../src/services/wallet');
const { EscrowService } = require('../src/services/escrow');
const { PaystackService } = require('../src/services/paystack');
const { hashIp, runWithContext, requestContextMiddleware } = require('../src/utils/requestContext');
const { requestId } = require('../src/middleware/security');

const realInitiateTransfer = PaystackService.initiateTransfer;
const AUTH_TIME = 1767225600;
const T0 = AUTH_TIME * 1000 + 60_000;
let clock = T0;
let db; let server; let base; let transfers;

const USERS = {
  'tok-super': { uid: 'super1', email: 'super@example.com', admin: true, adminRoles: ['super_admin'], auth_time: AUTH_TIME },
  'tok-support': { uid: 'sup1', email: 'sup@example.com', admin: true, adminRoles: ['support'], auth_time: AUTH_TIME },
  'tok-client': { uid: 'client1', email: 'client@example.com', auth_time: AUTH_TIME },
};

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  clock = T0;
  delete process.env.PAYOUTS_PAUSED;
  delete process.env.SECURITY_ALERT_EMAIL;
  Detection._test.resetCapture();
  transfers = [];
  PaystackService.resolveAccount = async ({ accountNumber }) => ({ account_number: accountNumber, account_name: 'Ada Client', bank_id: 1 });
  PaystackService.createTransferRecipient = async () => ({ recipient_code: 'RCP_fake' });
  PaystackService.listBanks = async () => [{ name: 'Test Bank', code: '001' }];
  PaystackService.initiateTransfer = async (args) => { transfers.push(args); return { status: 'success', transfer_code: 'TRF_1' }; };
  db.seed('adminUsers/sup1', { uid: 'sup1', roles: ['support'], status: 'active' });
  db.seed('users/client1', { uid: 'client1', role: 'client', email: 'client@example.com' });
}

before(async () => {
  seed();
  Detection._test.setNow(() => clock);
  Lockout._test.setNow(() => clock);
  AdminMfa._test.setNow(() => clock);
  const app = express();
  app.use(requestId);
  app.use(requestContextMiddleware);
  app.use(Detection.securityEventCapture);
  app.use(express.json());
  app.get('/api/jobs/:id', (req, res) => res.status(404).json({ success: false }));
  app.get('/api/limited', (req, res) => res.status(429).json({ success: false }));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use((err, req, res, _n) => res.status(err.status || 500)
    .json({ success: false, error: err.message, code: err.code, details: err.details }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  Detection._test.setNow(null); Lockout._test.setNow(null); AdminMfa._test.setNow(null);
  delete process.env.PAYOUTS_PAUSED; delete process.env.SECURITY_ALERT_EMAIL;
  server.close();
});

async function call(method, path, token, body, mfaToken) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json', 'User-Agent': 'DetectionTest/1.0',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(mfaToken ? { 'X-Admin-Mfa': mfaToken } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
const tick = () => new Promise((r) => setTimeout(r, 25));
const docsIn = (prefix) => [...db.store.entries()]
  .filter(([p]) => p.startsWith(`${prefix}/`)).map(([, v]) => v);
const codeFor = (secret, atMs = clock) => AdminMfa._test.totpAt(
  AdminMfa._test.base32Decode(secret), AdminMfa._test.stepAt(atMs));
async function enrol(token) {
  const start = await call('POST', '/api/admin/mfa/enrol/start', token, {});
  assert.equal(start.status, 200);
  const confirm = await call('POST', '/api/admin/mfa/enrol/confirm', token,
    { code: codeFor(start.json.data.secret) });
  assert.equal(confirm.status, 200);
  return { secret: start.json.data.secret, mfaToken: confirm.json.data.mfa_token };
}

/* ---------------- pure thresholds ---------------- */

test('evaluateSignals: thresholds across lockout, OTP, events and admin audit', () => {
  const now = T0;
  const rows = (n, row) => Array.from({ length: n }, () => ({ ...row, createdAtMs: now - 1000 }));
  const breaches = Detection.evaluateSignals({
    lockoutAudit: [
      ...rows(10, { outcome: 'failure', subjectHash: 'subj-a', ipHash: 'ip-a' }),
      ...rows(10, { outcome: 'failure', subjectHash: 'subj-b', ipHash: 'ip-a' }),
      ...rows(5, { outcome: 'locked', subjectHash: null, ipHash: 'ip-a' })
        .map((r, i) => ({ ...r, subjectHash: `locked-${i}` })),
      ...rows(50, { outcome: 'failure', subjectHash: 'old', ipHash: 'ip-old' })
        .map((r) => ({ ...r, createdAtMs: now - 2 * 60 * 60 * 1000 })),
    ],
    adminAudit: [
      ...rows(5, { action: 'bank_destination_changed' }),
      ...rows(5, { action: 'admin_roles_assign' }),
    ],
    otpCounters: [
      { phoneHash: 'phone-a', blockedCount: 6, lastBlockedAt: now - 1000, requestTimestamps: [now - 3000, now - 2000, now - 1000] },
      { phoneHash: 'phone-b', blockedCount: 6, lastBlockedAt: now - 1000, requestTimestamps: [now - 1000] },
    ],
    securityEvents: [
      ...rows(50, { type: 'http_status', status: 401, routeClass: 'auth', ipHash: 'ip-a' }),
      ...rows(100, { type: 'http_status', status: 404, routeClass: 'other', ipHash: 'ip-b' }),
      ...rows(50, { type: 'http_status', status: 429, routeClass: 'auth', ipHash: 'ip-b' }),
      ...rows(20, { type: 'id_enumeration', status: 404, routeClass: 'jobs', ipHash: 'ip-c' }),
      ...rows(10, { type: 'admin_probing', status: 403, routeClass: 'admin', ipHash: 'ip-c' }),
      ...rows(5, { type: 'webhook_signature_failure', status: 401, routeClass: 'webhook', ipHash: 'ip-d' }),
    ],
  }, { now });
  const rules = breaches.map((b) => b.rule).sort();
  assert.deepEqual(rules, [
    'account_locks', 'admin_probing_per_ip', 'admin_role_changes',
    'auth_status_spike', 'bank_destination_changes', 'failed_logins_per_account',
    'failed_logins_per_account', 'failed_logins_per_ip', 'id_enumeration_per_ip',
    'not_found_spike', 'otp_abuse', 'otp_sends_per_phone', 'rate_limit_spike',
    'webhook_signature_failures',
  ]);
  // Below threshold: nothing fires.
  assert.equal(Detection.evaluateSignals({
    lockoutAudit: rows(9, { outcome: 'failure', subjectHash: 'x', ipHash: 'y' }),
    securityEvents: rows(4, { type: 'webhook_signature_failure', status: 401 }),
  }, { now }).length, 0);
});

/* ---------------- capture ---------------- */

test('capture: webhook failure + route class carry no path ids or plain IP', async () => {
  seed();
  assert.equal(Detection.routeClassOf('/api/jobs/secret-job-id?token=x'), 'jobs');
  assert.equal(Detection.routeClassOf('/wp-admin/setup.php'), 'other');
  Detection.captureWebhookSignatureFailure(
    { ip: '203.0.113.9', headers: { 'user-agent': 'Probe/1.0' }, id: 'req-1' }, 'paystack');
  await tick();
  const events = docsIn('securityEvents');
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'webhook_signature_failure');
  assert.equal(events[0].provider, 'paystack');
  assert.equal(events[0].routeClass, 'webhook');
  assert.equal(events[0].ipHash, hashIp('203.0.113.9'));
  assert.ok(!JSON.stringify(events).includes('203.0.113.9'));
});

test('capture: 404/429/admin-probing/enumeration aggregates, bounded per minute', async () => {
  seed();
  await call('GET', '/api/jobs/secret-id-123');
  await call('GET', '/api/limited');
  await call('GET', '/api/admin/nope'); // 401 from requireAdmin
  await tick();
  const events = docsIn('securityEvents');
  const types = events.map((e) => `${e.type}:${e.routeClass}:${e.status}`).sort();
  assert.deepEqual(types, [
    'admin_probing:admin:401', 'http_status:admin:401',
    'http_status:api_other:429', 'http_status:jobs:404',
    'id_enumeration:jobs:404',
  ]);
  assert.ok(!JSON.stringify(events).includes('secret-id-123'));
  assert.ok(events.every((e) => e.ipHash && e.requestId && e.createdAtMs === clock));

  // Bound: a flood cannot write unbounded events.
  seed();
  let accepted = 0;
  for (let i = 0; i < Detection.CAPTURE_MAX_PER_MINUTE + 10; i += 1) {
    if (Detection.captureSecurityEvent({ type: 'http_status', routeClass: 'other', status: 404 })) accepted += 1;
  }
  assert.equal(accepted, Detection.CAPTURE_MAX_PER_MINUTE);
  assert.equal(Detection._test.captureDropped(), 10);
  await tick();
  assert.equal(docsIn('securityEvents').length, Detection.CAPTURE_MAX_PER_MINUTE);
});

/* ---------------- alerts: dedupe + delivery honesty ---------------- */

test('recordAlerts: dedupe window, undelivered when unconfigured, emailed when configured', async () => {
  seed();
  const breach = {
    rule: 'webhook_signature_failures', subject: 'aggregate', count: 7,
    threshold: 5, windowMs: 3600000, detectedAtMs: clock,
  };
  const unconfiguredMailer = {
    isConfigured: () => false,
    sendMail: async () => { throw new Error('must not send'); },
  };
  let [result] = await Detection.recordAlerts([breach], { now: clock, mailer: unconfiguredMailer });
  assert.equal(result.delivery, 'undelivered_unconfigured');
  assert.equal(result.deduped, false);
  [result] = await Detection.recordAlerts([breach], { now: clock + 1000, mailer: unconfiguredMailer });
  assert.equal(result.deduped, true);
  assert.equal(docsIn('securityAlerts').length, 1);

  // Configured SMTP + owner address: one email, no subject hash in body.
  process.env.SECURITY_ALERT_EMAIL = 'owner@example.com';
  const sent = [];
  const mailer = {
    isConfigured: () => true,
    sendMail: async (mail) => { sent.push(mail); return { messageId: 'm1' }; },
  };
  const breach2 = { ...breach, rule: 'failed_logins_per_account', subject: 'a'.repeat(64) };
  [result] = await Detection.recordAlerts([breach2], { now: clock, mailer });
  assert.equal(result.delivery, 'emailed');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'owner@example.com');
  assert.ok(!sent[0].text.includes(breach2.subject));
  delete process.env.SECURITY_ALERT_EMAIL;
});

test('runDetection: scans, alerts once, dedupes on re-run', async () => {
  seed();
  for (let i = 0; i < 5; i += 1) {
    db.seed(`securityEvents/ev${i}`, {
      type: 'webhook_signature_failure', routeClass: 'webhook', status: 401,
      ipHash: 'ip-x', createdAtMs: clock - 1000,
    });
  }
  for (let i = 0; i < 10; i += 1) {
    db.seed(`loginLockoutAudit/la${i}`, {
      kind: 'email', outcome: 'failure', subjectHash: 'subj-x', ipHash: 'ip-y',
      createdAtMs: clock - 1000,
    });
  }
  const mailer = { isConfigured: () => false, sendMail: async () => { throw new Error('no'); } };
  const first = await Detection.runDetection({ now: clock, mailer });
  assert.equal(first.breaches, 2);
  assert.equal(first.alerts, 2);
  assert.equal(first.undelivered, 2);
  const second = await Detection.runDetection({ now: clock + 1000, mailer });
  assert.equal(second.alerts, 0);
  assert.equal(second.deduped, 2);
  assert.equal(docsIn('securityAlerts').length, 2);
});

test('retention prune: bounded batches, recent rows kept', async () => {
  seed();
  const old = clock - Detection.RETENTION_MS - 1000;
  for (let i = 0; i < 1200; i += 1) {
    db.seed(`securityEvents/old${i}`, { type: 'http_status', createdAtMs: old });
  }
  db.seed('securityEvents/recent', { type: 'http_status', createdAtMs: clock });
  db.seed('securityAlerts/old1', { rule: 'x', createdAtMs: old });
  const pruned = await Detection.pruneSecurityData({ now: clock });
  assert.equal(pruned.securityEvents, Detection.PRUNE_BATCH * Detection.PRUNE_MAX_BATCHES);
  assert.equal(pruned.securityAlerts, 1);
  assert.equal(docsIn('securityEvents').length, 201); // 200 old left for next run + recent
  assert.ok(db.store.has('securityEvents/recent'));
});

/* ---------------- lockout audit + unlock ---------------- */

test('lockout audit: per failure + lock, hashed subject/IP, truncated UA, no plain id', async () => {
  seed();
  const ctx = { ip: '203.0.113.9', ua: `Agent/${'x'.repeat(300)}`, requestId: 'req-lock-1' };
  for (let i = 0; i < 5; i += 1) await Lockout.recordFailure('email', 'victim@example.com', ctx);
  await tick();
  const audits = docsIn('loginLockoutAudit');
  assert.equal(audits.filter((a) => a.outcome === 'failure').length, 5);
  assert.equal(audits.filter((a) => a.outcome === 'locked').length, 1);
  assert.ok(audits.every((a) => a.ipHash === hashIp('203.0.113.9')));
  assert.ok(audits.every((a) => a.ua.length === 160 && a.requestId === 'req-lock-1'));
  assert.ok(audits.every((a) => /^[a-f0-9]{64}$/.test(a.subjectHash)));
  assert.ok(!JSON.stringify(audits).includes('victim@example.com'));
  // Released claim is not a failure and writes no failure audit.
  const claim = await Lockout.claimAttempt('email', 'other@example.com', ctx);
  await Lockout.releaseClaim(claim);
  await tick();
  assert.equal(docsIn('loginLockoutAudit').filter((a) => a.outcome === 'failure').length, 5);
});

test('unlock route: non-super blocked, step-up required, audited, identifier never stored', async () => {
  seed();
  const superMfa = await enrol('tok-super');
  const supportMfa = await enrol('tok-support');
  // Stale super session (enrolled at T0), then lock the phone.
  clock = T0 + 16 * 60 * 1000;
  for (let i = 0; i < 5; i += 1) await Lockout.recordFailure('phone', '+2348031234567');
  await assert.rejects(Lockout.assertNotLocked('phone', '+2348031234567'),
    (err) => err.code === 'ACCOUNT_LOCKED');

  // Fresh support session, so the role scope (not MFA) is what blocks.
  const supportVerify = await call('POST', '/api/admin/mfa/verify', 'tok-support',
    { code: codeFor(supportMfa.secret) });
  assert.equal(supportVerify.status, 200);
  let r = await call('POST', '/api/admin/security/unlock', 'tok-support',
    { kind: 'phone', identifier: '+2348031234567' }, supportVerify.json.data.mfa_token);
  assert.equal(r.status, 403);
  assert.equal(r.json.code, 'ADMIN_ROLE_REQUIRED');

  r = await call('POST', '/api/admin/security/unlock', 'tok-super',
    { kind: 'phone', identifier: '+2348031234567' }, superMfa.mfaToken);
  assert.equal(r.status, 403);
  assert.equal(r.json.code, 'MFA_STEP_UP_REQUIRED');

  // Fresh verify, then unlock succeeds.
  clock += 31_000;
  const verify = await call('POST', '/api/admin/mfa/verify', 'tok-super',
    { code: codeFor(superMfa.secret) });
  assert.equal(verify.status, 200);
  r = await call('POST', '/api/admin/security/unlock', 'tok-super',
    { kind: 'phone', identifier: '+234 803 123 4567' }, verify.json.data.mfa_token);
  assert.equal(r.status, 200);
  assert.equal(r.json.data.was_locked, true);
  await Lockout.assertNotLocked('phone', '+2348031234567');
  await tick();
  const adminAudits = docsIn('adminAuditLog');
  const unlockAudit = adminAudits.find((a) => a.action === 'account_unlocked');
  assert.ok(unlockAudit && unlockAudit.actorUid === 'super1' && unlockAudit.ipHash);
  assert.ok(docsIn('loginLockoutAudit').some((a) => a.outcome === 'unlocked' && a.actorUid === 'super1'));
  const stored = JSON.stringify([...adminAudits, ...docsIn('loginLockoutAudit')]);
  assert.ok(!stored.includes('2348031234567'));
  assert.ok(!JSON.stringify(r.json).includes('2348031234567'));

  // Detection status: super only, honest delivery + pause state.
  r = await call('GET', '/api/admin/security/detection', 'tok-support', undefined, supportMfa.mfaToken);
  assert.equal(r.status, 403);
  r = await call('GET', '/api/admin/security/detection', 'tok-super', undefined, verify.json.data.mfa_token);
  assert.equal(r.status, 200);
  assert.equal(r.json.data.payouts_paused, false);
  assert.equal(r.json.data.alert_delivery, 'recorded_only_unconfigured');
});

/* ---------------- audit context + before/after ---------------- */

test('auditAdmin context fields; role change before/after; verification before/after', async () => {
  seed();
  await runWithContext(
    { ip: '198.51.100.7', ua: 'CtxAgent/2.0', requestId: 'req-ctx-1' },
    () => AdminUsers.assignRoles(
      { uid: 'super1', email: 'super@example.com', adminRoles: ['super_admin'] },
      { uid: 'client1', roles: ['support'] }),
  );
  await tick();
  const roleAudit = docsIn('adminAuditLog').find((a) => a.action === 'admin_roles_assign');
  assert.equal(roleAudit.ipHash, hashIp('198.51.100.7'));
  assert.equal(roleAudit.ua, 'CtxAgent/2.0');
  assert.equal(roleAudit.requestId, 'req-ctx-1');
  assert.deepEqual(roleAudit.before, { roles: [], status: null });
  assert.deepEqual(roleAudit.after, { roles: ['support'], status: 'active' });

  // Verification change through the route (support scope + MFA).
  const supportMfa = await enrol('tok-support');
  db.seed('artisanProfiles/art1', {
    uid: 'art1', first_name: 'Bola', trade: 'Electrical', isVerified: false,
    verificationStatus: 'pending',
  });
  db.seed('privateArtisans/art1', { uid: 'art1', phone: '+2348000000001' });
  const r = await call('POST', '/api/admin/verify/art1', 'tok-support', {}, supportMfa.mfaToken);
  assert.equal(r.status, 200);
  await tick();
  const verifyAudit = docsIn('adminAuditLog')
    .find((a) => a.action === 'artisan_verification_approved');
  assert.deepEqual(verifyAudit.before, { is_verified: false, verification_status: 'pending' });
  assert.deepEqual(verifyAudit.after, { is_verified: true, verification_status: 'approved' });
  assert.ok(verifyAudit.ipHash && verifyAudit.requestId);
});

test('bank change audit: masked before/after + security event, no plain account number', async () => {
  seed();
  const user = { uid: 'client1', auth_time: Math.floor(Date.now() / 1000) };
  await WalletService.registerBank('client1',
    { account_number: '0123456789', bank_code: '001' }, user);
  await WalletService.registerBank('client1',
    { account_number: '9876543210', bank_code: '001' }, user);
  // Same-bank re-save records nothing new.
  await WalletService.registerBank('client1',
    { account_number: '9876543210', bank_code: '001' }, user);
  await tick();
  const audits = docsIn('adminAuditLog').filter((a) => a.action === 'bank_destination_changed');
  assert.equal(audits.length, 2);
  assert.equal(audits[0].before, null);
  assert.equal(audits[0].after.account_last4, '6789');
  assert.equal(audits[1].before.account_last4, '6789');
  assert.equal(audits[1].after.account_last4, '3210');
  const events = docsIn('securityEvents').filter((e) => e.type === 'bank_destination_changed');
  assert.equal(events.length, 2);
  const stored = JSON.stringify([...audits, ...events]);
  assert.ok(!stored.includes('0123456789') && !stored.includes('9876543210'));
});

/* ---------------- payout pause ---------------- */

test('payout pause: withdrawal request/approval blocked without reservation or debit; reject allowed', async () => {
  seed();
  await WalletService.grantCredit({
    uid: 'client1', amountKobo: 500000, reason: 'Refund', source: 'refund', idempotencyKey: 'pause-1',
  });
  await WalletService.registerBank('client1',
    { account_number: '0123456789', bank_code: '001' },
    { uid: 'client1', auth_time: Math.floor(Date.now() / 1000) });

  process.env.PAYOUTS_PAUSED = 'true';
  await assert.rejects(
    WalletService.requestWithdrawal('client1', { amountKobo: 100000, idempotencyKey: 'pause-wd' }),
    (err) => err.code === 'PAYOUTS_PAUSED' && err.status === 503);
  let wallet = await WalletService.getWallet('client1');
  assert.equal(wallet.reserved_kobo, 0);
  assert.equal(docsIn('walletWithdrawals').length, 0);

  delete process.env.PAYOUTS_PAUSED;
  const req = await WalletService.requestWithdrawal('client1',
    { amountKobo: 100000, idempotencyKey: 'pause-wd' });
  assert.equal(req.status, 'pending_approval');

  process.env.PAYOUTS_PAUSED = 'true';
  await assert.rejects(
    WalletService.decideWithdrawal(req.id, { approve: true, actorUid: 'admin1' }),
    (err) => err.code === 'PAYOUTS_PAUSED');
  assert.equal(db.store.get(`walletWithdrawals/${req.id}`).status, 'pending_approval');
  wallet = await WalletService.getWallet('client1');
  assert.equal(wallet.reserved_kobo, 100000);
  assert.equal(wallet.available_kobo, 400000);
  // Rejection returns credit and stays allowed while paused.
  const rejected = await WalletService.decideWithdrawal(req.id,
    { approve: false, actorUid: 'admin1', reason: 'Paused incident' });
  assert.equal(rejected.status, 'rejected');
  wallet = await WalletService.getWallet('client1');
  assert.equal(wallet.available_kobo, 500000);
  assert.equal(wallet.reserved_kobo, 0);
  delete process.env.PAYOUTS_PAUSED;
});

test('payout pause: escrow release blocked, stays HELD; central transfer backstop', async () => {
  seed();
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electrical',
    budget: 10000, job_value: 10000, locked_job_value: 10000,
    status: 'completed', escrowStatus: 'HELD', paymentReference: 'ref1',
  });
  db.seed('payments/ref1', {
    reference: 'ref1', jobId: 'job1', clientId: 'client1', artisanId: 'artisan1',
    jobValue: 10000, platformFee: 500, commission: 1000, artisanLabor: 9000,
    amount: 10500, currency: 'NGN', status: 'paid', escrowStatus: 'HELD',
    proformaDisbursedTotal: 0,
  });
  db.seed('privateArtisans/artisan1', {
    uid: 'artisan1',
    bankDetails: { accountNumber: '0123456789', bankCode: '001', recipientCode: 'RCP_fake', bankVerified: true },
  });
  db.seed('artisanProfiles/artisan1', { uid: 'artisan1', isVerified: true, verified: true });

  process.env.PAYOUTS_PAUSED = 'true';
  await assert.rejects(
    EscrowService.releaseEscrowPayout('job1', { uid: 'client1' }),
    (err) => err.code === 'PAYOUTS_PAUSED');
  assert.equal(db.store.get('payments/ref1').escrowStatus, 'HELD');
  assert.equal(transfers.length, 0);
  // Central backstop on the real Paystack transfer path (no network:
  // the pause check throws before any provider call).
  await assert.rejects(
    realInitiateTransfer({ amountInKobo: 1000, recipientCode: 'RCP_fake', reference: 'x' }),
    (err) => err.code === 'PAYOUTS_PAUSED');

  delete process.env.PAYOUTS_PAUSED;
  const result = await EscrowService.releaseEscrowPayout('job1', { uid: 'client1' });
  assert.equal(result.escrowStatus, 'RELEASED');
  assert.equal(transfers.length, 1);
});
