process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const Lockout = require('../src/services/accountLockout');
const EmailLogin = require('../src/services/emailLogin');
const PhoneOtp = require('../src/services/phoneOtp');

let db;
let fakeNow;
const T0 = 1_700_000_000_000;

function seed() {
  db = new FakeDb();
  const auth = makeFakeAuth({});
  auth.createCustomToken = async (uid) => `custom-token-for-${uid}`;
  fb._setForTests({ db, auth, FieldValue: FakeFieldValue });
  fakeNow = T0;
  process.env.OTP_PEPPER = 'test-pepper';
  delete process.env.FIREBASE_WEB_API_KEY;
  Lockout._test.setNow(() => fakeNow);
  EmailLogin._test.setFetch(null);
  PhoneOtp._resetForTests();
}

const rejectsWith = (promise, status, code) => assert.rejects(promise, (err) => {
  assert.equal(err.status, status);
  assert.equal(err.code, code);
  return true;
});

async function failTimes(kind, id, n) {
  for (let i = 0; i < n; i += 1) await Lockout.recordFailure(kind, id);
}

test('threshold: 5 failures lock, correct attempt blocked while locked, expiry unlocks', async () => {
  seed();
  await failTimes('email', 'admin@example.com', 4);
  await Lockout.assertNotLocked('email', 'admin@example.com'); // 4 < 5: still open
  await Lockout.recordFailure('email', 'admin@example.com'); // 5th locks
  await rejectsWith(Lockout.assertNotLocked('email', 'admin@example.com'), 429, 'ACCOUNT_LOCKED');
  await rejectsWith(Lockout.claimAttempt('email', 'admin@example.com'), 429, 'ACCOUNT_LOCKED');
  fakeNow += Lockout.BASE_LOCK_MS + 1;
  await Lockout.assertNotLocked('email', 'admin@example.com');
  const claim = await Lockout.claimAttempt('email', 'admin@example.com');
  assert.ok(claim.claimedAt);
});

test('success resets failures and escalation', async () => {
  seed();
  await failTimes('phone', '+2348031234567', 4);
  await Lockout.recordSuccess('phone', '+2348031234567');
  await failTimes('phone', '+2348031234567', 4);
  await Lockout.assertNotLocked('phone', '+2348031234567');
});

test('concurrent failures cannot bypass the threshold', async () => {
  seed();
  const results = await Promise.allSettled(
    Array.from({ length: 12 }, () => Lockout.claimAttempt('email', 'race@example.com')),
  );
  const claimed = results.filter((r) => r.status === 'fulfilled').length;
  const locked = results.filter((r) => r.status === 'rejected' && r.reason.code === 'ACCOUNT_LOCKED').length;
  assert.equal(claimed, Lockout.MAX_FAILURES);
  assert.equal(locked, 12 - Lockout.MAX_FAILURES);
});

test('normalization variants share one bucket; other accounts unaffected', async () => {
  seed();
  await failTimes('email', 'Admin@Example.com ', 3);
  await failTimes('email', 'admin@example.COM', 2);
  await rejectsWith(Lockout.assertNotLocked('email', 'ADMIN@example.com'), 429, 'ACCOUNT_LOCKED');
  await Lockout.assertNotLocked('email', 'other@example.com');
  await failTimes('phone', '+234 803 123 4567', 5);
  await rejectsWith(Lockout.assertNotLocked('phone', '+2348031234567'), 429, 'ACCOUNT_LOCKED');
  await Lockout.assertNotLocked('phone', '+2349051234567');
});

test('no plain identifier is stored in lockout docs or audit', async () => {
  seed();
  await failTimes('email', 'secret-admin@example.com', 5);
  const stored = JSON.stringify([...db.store.entries()]);
  assert.ok(!stored.includes('secret-admin@example.com'));
  assert.ok(!stored.includes('secret-admin'));
});

test('second lock within 24h escalates duration', async () => {
  seed();
  await failTimes('email', 'esc@example.com', 5);
  fakeNow += Lockout.BASE_LOCK_MS + 1;
  await failTimes('email', 'esc@example.com', 5);
  fakeNow += Lockout.BASE_LOCK_MS + 1; // first-lock duration no longer enough
  await rejectsWith(Lockout.assertNotLocked('email', 'esc@example.com'), 429, 'ACCOUNT_LOCKED');
  fakeNow += Lockout.BASE_LOCK_MS;
  await Lockout.assertNotLocked('email', 'esc@example.com');
});

test('released claim does not count toward lockout', async () => {
  seed();
  for (let i = 0; i < 6; i += 1) {
    const claim = await Lockout.claimAttempt('email', 'rel@example.com');
    await Lockout.releaseClaim(claim);
  }
  await Lockout.assertNotLocked('email', 'rel@example.com');
});

test('store error fails closed with 503, never silently open', async () => {
  seed();
  const broken = { collection: () => ({ doc: () => ({ get: async () => { throw new Error('firestore down'); } }) }) };
  fb._setForTests({ db: broken, auth: makeFakeAuth({}), FieldValue: FakeFieldValue });
  await rejectsWith(Lockout.assertNotLocked('email', 'a@example.com'), 503, 'LOGIN_UNAVAILABLE');
});

test('email login: wrong passwords lock before Firebase is reached again', async () => {
  seed();
  process.env.FIREBASE_WEB_API_KEY = 'test-web-key';
  let providerCalls = 0;
  EmailLogin._test.setFetch(async () => {
    providerCalls += 1;
    return { ok: false, status: 400, json: async () => ({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }) };
  });
  for (let i = 0; i < 5; i += 1) {
    await rejectsWith(EmailLogin.emailLogin('Admin@Example.com', 'wrong'), 400, 'INVALID_CREDENTIALS');
  }
  assert.equal(providerCalls, 5);
  // 6th attempt, even with the correct password, never reaches Firebase.
  await rejectsWith(EmailLogin.emailLogin('admin@example.com', 'correct'), 429, 'ACCOUNT_LOCKED');
  assert.equal(providerCalls, 5);
  fakeNow += Lockout.BASE_LOCK_MS + 1;
  EmailLogin._test.setFetch(async () => {
    providerCalls += 1;
    return { ok: true, status: 200, json: async () => ({ localId: 'uid-admin-1' }) };
  });
  const ok = await EmailLogin.emailLogin('admin@example.com', 'correct');
  assert.equal(ok.customToken, 'custom-token-for-uid-admin-1');
  await Lockout.assertNotLocked('email', 'admin@example.com');
});

test('email login unconfigured answers 503 EMAIL_LOGIN_NOT_CONFIGURED', async () => {
  seed();
  await rejectsWith(EmailLogin.emailLogin('a@example.com', 'pw'), 503, 'EMAIL_LOGIN_NOT_CONFIGURED');
});

test('OTP: wrong codes across fresh codes lock the phone; send blocked while locked; send cap unchanged', async () => {
  seed();
  process.env.ROBASE_API_KEY = 'robe_test_key';
  let sent = 0;
  let verifyCalls = 0;
  PhoneOtp._setDepsForTests({
    now: () => fakeNow,
    sendOtp: async () => { sent += 1; return { otpId: `otp-${sent}`, expiresAtMs: fakeNow + 600000 }; },
    verifyOtp: async ({ code }) => { verifyCalls += 1; return { valid: code === '123456' }; },
  });
  const phone = '+2348031234567';
  // 3 sends (the unchanged hourly cap), wrong code each time plus
  // extra guesses against the last code: 5 failures total lock it.
  for (let round = 0; round < 3; round += 1) {
    await PhoneOtp.requestOtp(phone);
    await rejectsWith(PhoneOtp.verifyOtp(phone, '000000'), 400, 'OTP_INVALID');
    fakeNow += 61000; // past resend cooldown, inside lockout window
  }
  await rejectsWith(PhoneOtp.verifyOtp(phone, '000000'), 400, 'OTP_INVALID');
  await rejectsWith(PhoneOtp.verifyOtp(phone, '000000'), 400, 'OTP_INVALID'); // 5th failure: account locks
  const verifyCallsAtLock = verifyCalls;
  // Correct code now blocked by account lockout before Robase.
  await rejectsWith(PhoneOtp.verifyOtp(phone, '123456'), 429, 'ACCOUNT_LOCKED');
  assert.equal(verifyCalls, verifyCallsAtLock);
  // No SMS spend while locked.
  await rejectsWith(PhoneOtp.requestOtp(phone), 429, 'ACCOUNT_LOCKED');
  assert.equal(sent, 3);
  // After lock expiry the strict send cap still applies (3/hour).
  fakeNow += Lockout.BASE_LOCK_MS + 1;
  await rejectsWith(PhoneOtp.requestOtp(phone), 429, 'OTP_PHONE_RATE_LIMIT');
  delete process.env.ROBASE_API_KEY;
});

/* IP limiter still applies in front of the login endpoints, and is
 * per-IP: a different source address keeps its own budget while the
 * account lockout above is address-independent. */
let server; let base;
before(async () => {
  seed();
  process.env.FIREBASE_WEB_API_KEY = 'test-web-key';
  EmailLogin._test.setFetch(async () => ({
    ok: false, status: 400, json: async () => ({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }),
  }));
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use('/api/auth', require('../src/routes/auth'));
  app.use((err, req, res, _next) => res.status(err.status || 500)
    .json({ success: false, error: err.message, code: err.code }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function emailLoginCall(ip, email) {
  const res = await fetch(`${base}/api/auth/email-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: JSON.stringify({ email, password: 'wrong' }),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

function routeSeed() {
  seed();
  process.env.FIREBASE_WEB_API_KEY = 'test-web-key';
  EmailLogin._test.setFetch(async () => ({
    ok: false, status: 400, json: async () => ({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }),
  }));
}

test('IP rate limiting still applies; different IP and different account keep working', async () => {
  routeSeed();
  // authLimiter: 30 per 15 min per IP. Distinct accounts each time so
  // only the IP layer can trip.
  let last;
  for (let i = 0; i < 31; i += 1) {
    last = await emailLoginCall('203.0.113.9', `user${i}@example.com`);
  }
  assert.equal(last.status, 429);
  assert.equal(last.json.code, 'AUTH_RATE_LIMIT_EXCEEDED');
  const otherIp = await emailLoginCall('203.0.113.10', 'fresh@example.com');
  assert.equal(otherIp.status, 400); // credential failure, not IP-limited
  assert.equal(otherIp.json.code, 'INVALID_CREDENTIALS');
});

test('same account from a different IP is still locked', async () => {
  routeSeed();
  for (let i = 0; i < 5; i += 1) {
    await emailLoginCall('198.51.100.1', 'victim@example.com');
  }
  const fromElsewhere = await emailLoginCall('198.51.100.2', 'victim@example.com');
  assert.equal(fromElsewhere.status, 429);
  assert.equal(fromElsewhere.json.code, 'ACCOUNT_LOCKED');
});
