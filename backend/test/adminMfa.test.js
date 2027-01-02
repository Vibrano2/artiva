process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'super1';
process.env.ADMIN_MFA_PEPPER = 'unit-test-mfa-pepper';
delete process.env.OTP_PEPPER;
delete process.env.FILE_LINK_SECRET;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fb = require('../src/config/firebase');
const AdminMfa = require('../src/services/adminMfa');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');

const AUTH_TIME = 1767225600; // fixed login time for session binding
const USERS = {
  'tok-super': { uid: 'super1', email: 'super@example.com', admin: true, adminRoles: ['super_admin'], auth_time: AUTH_TIME },
  'tok-support': { uid: 'sup1', email: 'sup@example.com', admin: true, adminRoles: ['support'], auth_time: AUTH_TIME },
  'tok-support-new-login': { uid: 'sup1', email: 'sup@example.com', admin: true, adminRoles: ['support'], auth_time: AUTH_TIME + 3600 },
  'tok-client': { uid: 'client1', email: 'client@example.com', auth_time: AUTH_TIME },
};
let db; let server; let base;
let clock = AUTH_TIME * 1000 + 60_000;

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  db.seed('adminUsers/sup1', { uid: 'sup1', roles: ['support'], status: 'active' });
  db.seed('users/client1', { uid: 'client1', role: 'client' });
}
before(async () => {
  seed();
  AdminMfa._test.setNow(() => clock);
  const app = express();
  app.use(express.json());
  app.use('/api/admin', require('../src/routes/admin'));
  app.use('/api/auth', require('../src/routes/auth'));
  app.use((err, req, res, _n) => res.status(err.status || 500)
    .json({ success: false, error: err.message, code: err.code, details: err.details }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { AdminMfa._test.setNow(null); server.close(); });

async function call(method, path, token, body, mfaToken) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(mfaToken ? { 'X-Admin-Mfa': mfaToken } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
const codeFor = (secret, atMs = clock) => AdminMfa._test.totpAt(
  AdminMfa._test.base32Decode(secret), AdminMfa._test.stepAt(atMs));

async function enrol(token) {
  const start = await call('POST', '/api/admin/mfa/enrol/start', token, {});
  assert.equal(start.status, 200);
  const confirm = await call('POST', '/api/admin/mfa/enrol/confirm', token,
    { code: codeFor(start.json.data.secret) });
  assert.equal(confirm.status, 200);
  return { secret: start.json.data.secret, ...confirm.json.data };
}

test('enrolment-first gate: unenrolled admins reach only MFA endpoints', async () => {
  seed(); clock = AUTH_TIME * 1000 + 60_000;
  let r = await call('GET', '/api/admin/mfa/status', 'tok-support');
  assert.equal(r.status, 200);
  assert.deepEqual(
    { configured: r.json.data.configured, enrolled: r.json.data.enrolled, roles: r.json.data.roles },
    { configured: true, enrolled: false, roles: ['support'] });
  r = await call('GET', '/api/admin/support', 'tok-support');
  assert.equal(r.status, 403); assert.equal(r.json.code, 'MFA_ENROLMENT_REQUIRED');
  r = await call('GET', '/api/admin/admins', 'tok-super');
  assert.equal(r.status, 403); assert.equal(r.json.code, 'MFA_ENROLMENT_REQUIRED');
  // Non-admins still get the role error, never MFA details.
  r = await call('GET', '/api/admin/support', 'tok-client');
  assert.equal(r.status, 403); assert.equal(r.json.code, 'ADMIN_ROLE_REQUIRED');
  r = await call('GET', '/api/admin/mfa/status', 'tok-client');
  assert.equal(r.status, 403);
});

test('enrol: secret once, encrypted at rest, recovery codes hashed', async () => {
  seed(); clock = AUTH_TIME * 1000 + 60_000;
  const start = await call('POST', '/api/admin/mfa/enrol/start', 'tok-support', {});
  assert.equal(start.status, 200);
  const { secret, otpauth_url: otpauthUrl } = start.json.data;
  assert.match(secret, /^[A-Z2-7]{32}$/);
  assert.ok(otpauthUrl.startsWith('otpauth://totp/'));
  assert.ok(otpauthUrl.includes(`secret=${secret}`));
  let doc = db.store.get('adminMfa/sup1');
  assert.ok(doc.pendingSecretEnc && !doc.pendingSecretEnc.includes(secret));
  assert.equal(doc.enabled, undefined);

  let r = await call('POST', '/api/admin/mfa/enrol/confirm', 'tok-support', { code: '000000' });
  assert.equal(r.status, 400); assert.equal(r.json.code, 'MFA_CODE_INVALID');

  clock += 31_000; // fresh step so the confirm code is not the wrong guess step
  r = await call('POST', '/api/admin/mfa/enrol/confirm', 'tok-support', { code: codeFor(secret) });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.recovery_codes.length, 10);
  assert.ok(r.json.data.mfa_token);
  doc = db.store.get('adminMfa/sup1');
  assert.equal(doc.enabled, true);
  assert.ok(doc.secretEnc && !doc.secretEnc.includes(secret));
  assert.equal(doc.pendingSecretEnc, null);
  for (const code of r.json.data.recovery_codes) {
    assert.ok(!JSON.stringify(doc).includes(code), 'recovery code stored in plaintext');
  }
  // Audit trail exists and carries no secret or codes.
  const audit = [...db.store.entries()].filter(([p]) => p.startsWith('adminAuditLog/'));
  assert.ok(audit.some(([, d]) => d.action === 'admin_mfa_enrolled'));
  assert.ok(!JSON.stringify(audit).includes(secret));
});

test('session gate: token required, bound to uid and login, replay rejected', async () => {
  seed(); clock = AUTH_TIME * 1000 + 60_000;
  const { secret, mfa_token: mfaToken } = await enrol('tok-support');
  let r = await call('GET', '/api/admin/support', 'tok-support');
  assert.equal(r.status, 403); assert.equal(r.json.code, 'MFA_REQUIRED');
  r = await call('GET', '/api/admin/support', 'tok-support', undefined, mfaToken);
  assert.equal(r.status, 200);
  // Same token, new Firebase login (different auth_time): rejected.
  r = await call('GET', '/api/admin/support', 'tok-support-new-login', undefined, mfaToken);
  assert.equal(r.status, 403); assert.equal(r.json.code, 'MFA_REQUIRED');
  // Status reflects the valid session.
  r = await call('GET', '/api/admin/mfa/status', 'tok-support', undefined, mfaToken);
  assert.equal(r.json.data.session_valid, true);
  assert.equal(r.json.data.recovery_codes_remaining, 10);
  // The enrolment code step cannot be replayed as a verify.
  r = await call('POST', '/api/admin/mfa/verify', 'tok-support', { code: codeFor(secret) });
  assert.equal(r.status, 400); assert.equal(r.json.code, 'MFA_CODE_INVALID');
  clock += 31_000;
  r = await call('POST', '/api/admin/mfa/verify', 'tok-support', { code: codeFor(secret) });
  assert.equal(r.status, 200); assert.equal(r.json.data.method, 'totp');
});

test('recovery codes are one-time; regeneration kills the old set', async () => {
  seed(); clock = AUTH_TIME * 1000 + 60_000;
  const { secret, recovery_codes: codes } = await enrol('tok-support');
  clock += 31_000;
  let r = await call('POST', '/api/admin/mfa/verify', 'tok-support', { code: codes[0] });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.method, 'recovery');
  assert.equal(r.json.data.recovery_codes_remaining, 9);
  r = await call('POST', '/api/admin/mfa/verify', 'tok-support', { code: codes[0] });
  assert.equal(r.status, 400);
  clock += 31_000;
  r = await call('POST', '/api/admin/mfa/recovery/regenerate', 'tok-support',
    { code: codeFor(secret) });
  assert.equal(r.status, 200);
  const fresh = r.json.data.recovery_codes;
  assert.equal(fresh.length, 10);
  r = await call('POST', '/api/admin/mfa/verify', 'tok-support', { code: codes[1] });
  assert.equal(r.status, 400, 'old recovery code must die on regeneration');
  r = await call('POST', '/api/admin/mfa/verify', 'tok-support', { code: fresh[0] });
  assert.equal(r.status, 200);
});

test('lockout after 5 wrong codes, unlocks after the window', async () => {
  seed(); clock = AUTH_TIME * 1000 + 60_000;
  const { secret } = await enrol('tok-support');
  clock += 31_000;
  for (let i = 0; i < 4; i += 1) {
    const r = await call('POST', '/api/admin/mfa/verify', 'tok-support', { code: '000000' });
    assert.equal(r.status, 400);
  }
  let r = await call('POST', '/api/admin/mfa/verify', 'tok-support', { code: '000000' });
  assert.equal(r.status, 429); assert.equal(r.json.code, 'MFA_LOCKED');
  r = await call('POST', '/api/admin/mfa/verify', 'tok-support', { code: codeFor(secret) });
  assert.equal(r.status, 429, 'correct code still locked');
  clock += 16 * 60_000;
  r = await call('POST', '/api/admin/mfa/verify', 'tok-support', { code: codeFor(secret) });
  assert.equal(r.status, 200);
});

test('sensitive mutations need a fresh verify (step-up)', async () => {
  seed(); clock = AUTH_TIME * 1000 + 60_000;
  const { secret, mfa_token: mfaToken } = await enrol('tok-super');
  // Fresh token: gate passes (validation error from the route itself).
  let r = await call('POST', '/api/admin/admins', 'tok-super', {}, mfaToken);
  assert.equal(r.status, 400);
  clock += 16 * 60_000; // session still valid, no longer fresh
  r = await call('GET', '/api/admin/admins', 'tok-super', undefined, mfaToken);
  assert.equal(r.status, 200, 'reads need only the session');
  r = await call('POST', '/api/admin/admins', 'tok-super', {}, mfaToken);
  assert.equal(r.status, 403); assert.equal(r.json.code, 'MFA_STEP_UP_REQUIRED');
  r = await call('POST', '/api/admin/mfa/verify', 'tok-super', { code: codeFor(secret) });
  assert.equal(r.status, 200);
  r = await call('POST', '/api/admin/admins', 'tok-super', {}, r.json.data.mfa_token);
  assert.equal(r.status, 400, 'fresh token passes the step-up gate');
});

test('reset is super-admin only with actor code; target must re-enrol', async () => {
  seed(); clock = AUTH_TIME * 1000 + 60_000;
  const support = await enrol('tok-support');
  const sup = await enrol('tok-super');
  clock += 31_000;
  let r = await call('POST', '/api/admin/mfa/reset', 'tok-support',
    { uid: 'super1', code: codeFor(support.secret) }, support.mfa_token);
  assert.equal(r.status, 403);
  r = await call('POST', '/api/admin/mfa/reset', 'tok-super',
    { uid: 'sup1', code: '000000' }, sup.mfa_token);
  assert.equal(r.status, 400, 'wrong actor code cannot reset');
  r = await call('POST', '/api/admin/mfa/reset', 'tok-super',
    { uid: 'sup1', code: codeFor(sup.secret) }, sup.mfa_token);
  assert.equal(r.status, 200);
  assert.equal(db.store.get('adminMfa/sup1'), undefined);
  r = await call('GET', '/api/admin/support', 'tok-support', undefined, support.mfa_token);
  assert.equal(r.status, 403); assert.equal(r.json.code, 'MFA_ENROLMENT_REQUIRED');
  const audit = [...db.store.entries()].filter(([p]) => p.startsWith('adminAuditLog/'));
  assert.ok(audit.some(([, d]) => d.action === 'admin_mfa_reset' && d.targetUid === 'sup1'));
});

test('re-enrolment needs a current code', async () => {
  seed(); clock = AUTH_TIME * 1000 + 60_000;
  const { secret } = await enrol('tok-support');
  let r = await call('POST', '/api/admin/mfa/enrol/start', 'tok-support', {});
  assert.equal(r.status, 409); assert.equal(r.json.code, 'MFA_ALREADY_ENROLLED');
  clock += 31_000;
  r = await call('POST', '/api/admin/mfa/enrol/start', 'tok-support', { code: codeFor(secret) });
  assert.equal(r.status, 200);
  assert.notEqual(r.json.data.secret, secret);
});

test('no pepper: MFA inactive, admin routes unchanged', async () => {
  seed(); clock = AUTH_TIME * 1000 + 60_000;
  const saved = process.env.ADMIN_MFA_PEPPER;
  delete process.env.ADMIN_MFA_PEPPER;
  try {
    let r = await call('GET', '/api/admin/mfa/status', 'tok-support');
    assert.equal(r.json.data.configured, false);
    r = await call('GET', '/api/admin/support', 'tok-support');
    assert.equal(r.status, 200);
    r = await call('POST', '/api/admin/mfa/enrol/start', 'tok-support', {});
    assert.equal(r.status, 503); assert.equal(r.json.code, 'MFA_NOT_CONFIGURED');
  } finally {
    process.env.ADMIN_MFA_PEPPER = saved;
  }
});

test('confirm without start or after expiry can restart and enrol', async () => {
  seed(); clock = AUTH_TIME * 1000 + 60_000;
  let r = await call('POST', '/api/admin/mfa/enrol/confirm', 'tok-support', { code: '123456' });
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'MFA_ENROLMENT_NOT_STARTED');
  assert.match(r.json.error, /new QR code/);

  const start = await call('POST', '/api/admin/mfa/enrol/start', 'tok-support', {});
  assert.equal(start.status, 200);
  r = await call('GET', '/api/admin/mfa/status', 'tok-support');
  assert.equal(r.json.data.pending_enrolment, true);
  assert.ok(r.json.data.pending_expires_at);

  clock += 31 * 60_000; // past the 30-minute pending window
  r = await call('POST', '/api/admin/mfa/enrol/confirm', 'tok-support',
    { code: codeFor(start.json.data.secret) });
  assert.equal(r.status, 410);
  assert.equal(r.json.code, 'MFA_ENROLMENT_EXPIRED');

  // The recovery path the UI now takes automatically: fresh start, confirm.
  const restart = await call('POST', '/api/admin/mfa/enrol/start', 'tok-support', {});
  assert.equal(restart.status, 200);
  assert.notEqual(restart.json.data.secret, start.json.data.secret);
  r = await call('POST', '/api/admin/mfa/enrol/confirm', 'tok-support',
    { code: codeFor(restart.json.data.secret) });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.recovery_codes.length, 10);
});

test('navigation after enrol/verify: repeated GETs and status need no new code', async () => {
  seed(); clock = AUTH_TIME * 1000 + 60_000;
  const { mfa_token: mfaToken } = await enrol('tok-super');
  // Simulate clicking through the console: every screen load is a GET
  // carrying the session token minted at enrolment.
  for (let round = 0; round < 3; round += 1) {
    let r = await call('GET', '/api/admin/mfa/status', 'tok-super', undefined, mfaToken);
    assert.equal(r.status, 200);
    assert.equal(r.json.data.session_valid, true, 'status sees the session token');
    r = await call('GET', '/api/admin/admins', 'tok-super', undefined, mfaToken);
    assert.equal(r.status, 200);
    r = await call('GET', '/api/admin/support', 'tok-super', undefined, mfaToken);
    assert.equal(r.status, 200);
    clock += 5 * 60_000; // time passes between clicks, still one login
  }
  // Past the 15-minute freshness window reads still pass; only
  // sensitive mutations step up.
  clock += 60_000;
  let r = await call('GET', '/api/admin/admins', 'tok-super', undefined, mfaToken);
  assert.equal(r.status, 200, 'stale-but-valid session still navigates');
  r = await call('POST', '/api/admin/admins', 'tok-super', {}, mfaToken);
  assert.equal(r.status, 403);
  assert.equal(r.json.code, 'MFA_STEP_UP_REQUIRED');
});


test('security settings: scoped admin status and own recovery only', async () => {
  seed(); clock = AUTH_TIME * 1000 + 60_000;
  const support = await enrol('tok-support');
  const sup = await enrol('tok-super');

  let r = await call('GET', '/api/admin/mfa/status', 'tok-support', undefined, support.mfa_token);
  assert.equal(r.status, 200);
  assert.equal(r.json.data.enrolled, true);
  assert.ok(r.json.data.enrolled_at, 'enrolled date is reported');
  assert.equal(r.json.data.session_valid, true);
  assert.equal(r.json.data.session_fresh, true);
  assert.ok(r.json.data.step_up_fresh_until);
  assert.ok(r.json.data.session_expires_at);
  assert.equal(r.json.data.recovery_codes_remaining, 10);
  assert.ok(!JSON.stringify(r.json.data).includes(support.secret), 'status never exposes the secret');
  assert.ok(!JSON.stringify(r.json.data).includes(support.mfa_token), 'status never echoes the session token');

  clock += 31_000;
  r = await call('POST', '/api/admin/mfa/recovery/regenerate', 'tok-support',
    { code: '000000' }, support.mfa_token);
  assert.equal(r.status, 400);
  assert.equal(r.json.code, 'MFA_CODE_INVALID');

  clock += 31_000;
  // A uid in the body is ignored: regeneration always targets the
  // signed-in admin, never another account.
  r = await call('POST', '/api/admin/mfa/recovery/regenerate', 'tok-support',
    { uid: 'super1', code: codeFor(support.secret) }, support.mfa_token);
  assert.equal(r.status, 200);
  assert.equal(r.json.data.recovery_codes.length, 10);
  r = await call('GET', '/api/admin/mfa/status', 'tok-super', undefined, sup.mfa_token);
  assert.equal(r.json.data.recovery_codes_remaining, 10, 'super admin codes untouched');

  // Cross-account reset stays denied for scoped admins.
  clock += 31_000;
  r = await call('POST', '/api/admin/mfa/reset', 'tok-support',
    { uid: 'super1', code: codeFor(support.secret) }, support.mfa_token);
  assert.equal(r.status, 403);
  assert.ok(db.store.get('adminMfa/super1'), 'target enrolment untouched');
});

test('security settings: unenrolled scoped admin is gated, cannot regenerate', async () => {
  seed(); clock = AUTH_TIME * 1000 + 60_000;
  let r = await call('GET', '/api/admin/mfa/status', 'tok-support');
  assert.equal(r.status, 200);
  assert.equal(r.json.data.enrolled, false);
  assert.equal(r.json.data.enrolled_at, null);
  assert.equal(r.json.data.session_valid, false);
  r = await call('POST', '/api/admin/mfa/recovery/regenerate', 'tok-support',
    { code: '123456' });
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'MFA_NOT_ENROLLED');
  r = await call('GET', '/api/admin/support', 'tok-support');
  assert.equal(r.status, 403);
  assert.equal(r.json.code, 'MFA_ENROLMENT_REQUIRED');
});

test('sign out everywhere revokes only the signed-in admin', async () => {
  seed(); clock = AUTH_TIME * 1000 + 60_000;
  const support = await enrol('tok-support');
  const r = await call('POST', '/api/auth/logout-all', 'tok-support',
    { uid: 'super1' }, support.mfa_token);
  assert.equal(r.status, 200);
  assert.deepEqual(fb.auth._revoked, ['sup1']);
});
