process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const Robase = require('../src/services/robase');
const PhoneOtp = require('../src/services/phoneOtp');
const { ApiError } = require('../src/utils/errors');

const EXISTING_PHONE = '+2348031234567'; // owned by phoneuser1
const NEW_PHONE = '+2349051234567'; // no account yet
const LINK_PHONE = '+2347012345678'; // free to link
const OWNED_PHONE = '+2348151234567'; // owned by owner1
const CODE = '123456';
const WRONG = '000000';

let db;
let fakeNow;
let sentOtps; // {phone, idempotencyKey, otpId}
let codeByOtpId; // mock Robase: otpId -> code it "texted"
let nextCode;
let authState;

function makeOtpFakeAuth() {
  const auth = makeFakeAuth({
    'tok-linker': { uid: 'linker1', email: 'linker@example.com' },
  });
  authState = {
    byPhone: new Map([
      [EXISTING_PHONE, { uid: 'phoneuser1', phoneNumber: EXISTING_PHONE }],
      [OWNED_PHONE, { uid: 'owner1', phoneNumber: OWNED_PHONE }],
    ]),
    created: [],
    updated: [],
  };
  auth.getUserByPhoneNumber = async (phone) => {
    const user = authState.byPhone.get(phone);
    if (!user) { const e = new Error('user not found'); e.code = 'auth/user-not-found'; throw e; }
    return { ...user };
  };
  auth.createUser = async ({ phoneNumber }) => {
    if (authState.byPhone.has(phoneNumber)) {
      const e = new Error('phone exists'); e.code = 'auth/phone-number-already-exists'; throw e;
    }
    const user = { uid: `created-${authState.created.length + 1}`, phoneNumber };
    authState.byPhone.set(phoneNumber, user);
    authState.created.push(user);
    return { ...user };
  };
  auth.updateUser = async (uid, { phoneNumber }) => {
    const owner = authState.byPhone.get(phoneNumber);
    if (owner && owner.uid !== uid) {
      const e = new Error('phone exists'); e.code = 'auth/phone-number-already-exists'; throw e;
    }
    authState.byPhone.set(phoneNumber, { uid, phoneNumber });
    authState.updated.push({ uid, phoneNumber });
    return { uid, phoneNumber };
  };
  auth.createCustomToken = async (uid) => `custom-token-for-${uid}`;
  return auth;
}

function clearOtpEnv() {
  for (const key of [
    'ROBASE_API_KEY', 'ROBASE_WEBHOOK_SECRET',
    'OTP_PEPPER', 'FILE_LINK_SECRET', 'TURNSTILE_SECRET_KEY',
  ]) delete process.env[key];
}

function configureRobase() {
  process.env.ROBASE_API_KEY = 'robe_test_placeholder_not_a_real_key';
  process.env.OTP_PEPPER = 'test-pepper';
}

function seedBase() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeOtpFakeAuth(), FieldValue: FakeFieldValue });
  db.seed('users/linker1', { uid: 'linker1', role: 'client', email: 'linker@example.com' });
  fakeNow = 1_700_000_000_000;
  sentOtps = [];
  codeByOtpId = new Map();
  nextCode = CODE;
  clearOtpEnv();
  Robase._resetForTests();
  PhoneOtp._resetForTests();
  // Mock Robase at the phoneOtp boundary: it "generates" nextCode and
  // verifies against it, exactly like the real send/verify contract.
  PhoneOtp._setDepsForTests({
    now: () => fakeNow,
    sendOtp: async ({ phone, idempotencyKey }) => {
      const otpId = `otp-${sentOtps.length + 1}`;
      sentOtps.push({ phone, idempotencyKey, otpId });
      codeByOtpId.set(otpId, nextCode);
      return { otpId, expiresAtMs: fakeNow + 10 * 60 * 1000 };
    },
    verifyOtp: async ({ otpId, code }) => ({ valid: codeByOtpId.get(otpId) === code }),
  });
}

const otpDoc = (phone) => db.get(`phoneOtps/${crypto.createHash('sha256').update(phone).digest('hex')}`);

let server; let base;
before(async () => {
  seedBase();
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/auth', require('../src/routes/auth'));
  app.use((err, req, res, _next) => res.status(err.status || 500)
    .json({
      success: false, error: err.message, message: err.message, code: err.code,
      ...(Number.isFinite(err.details?.retry_after) ? { retry_after: err.details.retry_after } : {}),
      ...(err.details ? { details: err.details } : {}),
    }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

let callSeq = 0;
async function call(method, path, token, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      // Rotating source IP per request: per-phone cap must still hold.
      'X-Forwarded-For': `10.0.0.${++callSeq}`,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const rejectsWith = (promise, status, code) => assert.rejects(promise, (err) => {
  assert.equal(err.status, status);
  assert.equal(err.code, code);
  return true;
});

// --- normalization ---------------------------------------------------------

test('normalizePhoneNG accepts +234/234/0-prefixed/10-digit, rejects junk', () => {
  for (const raw of ['+2348031234567', '2348031234567', '08031234567', '8031234567', '+234 803 123 4567', '0803-123-4567']) {
    assert.equal(PhoneOtp.normalizePhoneNG(raw), EXISTING_PHONE, raw);
  }
  for (const raw of ['', null, undefined, '123', '+14155552671', '06031234567', '0803123456', 'abcdefghijk']) {
    assert.equal(PhoneOtp.normalizePhoneNG(raw), null, String(raw));
  }
});

// --- status / configuration ------------------------------------------------

test('status enabled=false unconfigured, true with Robase key+pepper, FILE_LINK_SECRET fallback', async () => {
  seedBase();
  let res = await call('GET', '/api/auth/phone/status');
  assert.deepEqual(res.json, { success: true, data: { enabled: false } });

  process.env.ROBASE_API_KEY = 'robe_test_placeholder_not_a_real_key';
  res = await call('GET', '/api/auth/phone/status');
  assert.equal(res.json.data.enabled, false, 'key without pepper stays disabled');

  process.env.FILE_LINK_SECRET = 'fallback-secret';
  res = await call('GET', '/api/auth/phone/status');
  assert.equal(res.json.data.enabled, true, 'FILE_LINK_SECRET pepper fallback enables');

  delete process.env.FILE_LINK_SECRET;
  process.env.OTP_PEPPER = 'test-pepper';
  res = await call('GET', '/api/auth/phone/status');
  assert.equal(res.json.data.enabled, true);

  process.env.ROBASE_API_KEY = 'not-a-robase-key';
  res = await call('GET', '/api/auth/phone/status');
  assert.equal(res.json.data.enabled, false, 'malformed key never enables');
});

test('unconfigured send answers 503 SMS_NOT_CONFIGURED; missing pepper 503 OTP_NOT_CONFIGURED', async () => {
  seedBase();
  const res = await call('POST', '/api/auth/phone/send-otp', null, { phone: EXISTING_PHONE });
  assert.equal(res.status, 503);
  assert.equal(res.json.code, 'SMS_NOT_CONFIGURED');
  assert.equal(sentOtps.length, 0);

  process.env.ROBASE_API_KEY = 'robe_test_placeholder_not_a_real_key';
  await rejectsWith(PhoneOtp.requestOtp(EXISTING_PHONE), 503, 'OTP_NOT_CONFIGURED');
  assert.equal(sentOtps.length, 0);
});

test('invalid phone is 400 INVALID_PHONE and sends nothing', async () => {
  seedBase(); configureRobase();
  await rejectsWith(PhoneOtp.requestOtp('12345'), 400, 'INVALID_PHONE');
  await rejectsWith(PhoneOtp.requestOtp('+14155552671'), 400, 'INVALID_PHONE');
  assert.equal(sentOtps.length, 0);
});

// --- send / store ----------------------------------------------------------

test('send stores encrypted otp_id bound to phone+purpose, never code or full phone', async () => {
  seedBase(); configureRobase();
  await PhoneOtp.requestOtp('08031234567');
  assert.equal(sentOtps.length, 1);
  assert.equal(sentOtps[0].phone, EXISTING_PHONE);
  assert.match(sentOtps[0].idempotencyKey, /^artiva-otp-[0-9a-f]{64}-\d+-1$/);

  const doc = otpDoc(EXISTING_PHONE);
  assert.ok(doc, 'otp doc stored under sha256(phone)');
  assert.equal(doc.purpose, 'phone_auth');
  assert.equal(doc.phoneHash, crypto.createHash('sha256').update(EXISTING_PHONE).digest('hex'));
  assert.equal(doc.otpIdHash, crypto.createHash('sha256').update('otp-1').digest('hex'));
  assert.ok(doc.otpIdEnc && doc.otpIdEnc !== 'otp-1', 'otp_id stored encrypted');
  assert.equal(doc.expiresAt, fakeNow + 10 * 60 * 1000);
  assert.equal(doc.attempts, 0);
  assert.equal(doc.sendCount, 1);
  const serialized = JSON.stringify(doc);
  assert.ok(!serialized.includes(EXISTING_PHONE), 'full phone never stored');
  assert.ok(!Object.values(doc).includes(CODE), 'code never stored');
  assert.ok(!serialized.includes('otp-1'), 'plaintext otp_id never stored');
});

test('strict per-phone cap: 3 sends per rolling hour, 4th blocked before Robase', async () => {
  seedBase(); configureRobase();
  const firstAt = fakeNow;
  await PhoneOtp.requestOtp(EXISTING_PHONE);
  await rejectsWith(PhoneOtp.requestOtp(EXISTING_PHONE), 429, 'OTP_COOLDOWN');
  fakeNow += 59_000;
  await rejectsWith(PhoneOtp.requestOtp(EXISTING_PHONE), 429, 'OTP_COOLDOWN');
  // Formatting variants are the same normalized phone / same counter.
  fakeNow += 2_000;
  await PhoneOtp.requestOtp('0803 123 4567');
  fakeNow += 61_000;
  await PhoneOtp.requestOtp('2348031234567');
  assert.equal(sentOtps.length, 3);
  assert.ok(sentOtps.every((s) => s.phone === EXISTING_PHONE));

  fakeNow += 61_000;
  await assert.rejects(PhoneOtp.requestOtp('+234-803-123-4567'), (err) => {
    assert.equal(err.status, 429);
    assert.equal(err.code, 'OTP_PHONE_RATE_LIMIT');
    assert.equal(err.message, 'Too many verification requests for this phone number. Please try again later.');
    assert.equal(err.details.retry_after, Math.ceil((firstAt + 60 * 60 * 1000 - fakeNow) / 1000));
    return true;
  });
  assert.equal(sentOtps.length, 3, 'blocked send never reaches Robase / spends credit');

  const limitDoc = db.get(`phoneOtpRateLimits/${crypto.createHash('sha256').update(EXISTING_PHONE).digest('hex')}`);
  assert.equal(limitDoc.requestTimestamps.length, 3);
  assert.equal(limitDoc.blockedCount, 1);
  assert.equal(limitDoc.phoneLast4, '4567');
  assert.ok(!JSON.stringify(limitDoc).includes(EXISTING_PHONE), 'full phone never stored');

  // Rolling, not fixed-window: capacity returns exactly as the oldest
  // request leaves the 60-minute window, then the next oldest governs.
  fakeNow = firstAt + 60 * 60 * 1000;
  await PhoneOtp.requestOtp(EXISTING_PHONE);
  assert.equal(sentOtps.length, 4);
  await rejectsWith(PhoneOtp.requestOtp(EXISTING_PHONE), 429, 'OTP_PHONE_RATE_LIMIT');
  assert.equal(sentOtps.length, 4);
  const keys = new Set(sentOtps.map((s) => s.idempotencyKey));
  assert.equal(keys.size, 4, 'each claimed slot gets its own idempotency key');
});

test('verifying a code does not reset the per-phone send counter', async () => {
  seedBase(); configureRobase();
  for (let i = 0; i < 3; i++) {
    if (i) fakeNow += 61_000;
    await PhoneOtp.requestOtp(EXISTING_PHONE);
  }
  const { phone } = await PhoneOtp.verifyOtp(EXISTING_PHONE, CODE);
  assert.equal(phone, EXISTING_PHONE);
  assert.equal(otpDoc(EXISTING_PHONE), undefined, 'active OTP doc deleted');
  fakeNow += 61_000;
  await rejectsWith(PhoneOtp.requestOtp('8031234567'), 429, 'OTP_PHONE_RATE_LIMIT');
  assert.equal(sentOtps.length, 3, 'account/session change cannot reset the phone counter');
});

test('concurrent requests for one phone cannot exceed 3 sends', async () => {
  seedBase(); configureRobase();
  // Seed two sends already inside the window; five concurrent claims
  // (as from rotating IPs/accounts) may claim only the third slot.
  const hash = crypto.createHash('sha256').update(EXISTING_PHONE).digest('hex');
  db.seed(`phoneOtpRateLimits/${hash}`, {
    phoneHash: hash,
    phoneLast4: '4567',
    requestTimestamps: [fakeNow - 10 * 60 * 1000, fakeNow - 5 * 60 * 1000],
    totalRequests: 2,
    blockedCount: 0,
    lastRequestAt: fakeNow - 5 * 60 * 1000,
    createdAt: fakeNow - 10 * 60 * 1000,
    updatedAt: fakeNow - 5 * 60 * 1000,
  });
  const results = await Promise.allSettled(
    Array.from({ length: 5 }, () => PhoneOtp.requestOtp('08031234567')),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const blocked = results.filter((r) => r.status === 'rejected');
  assert.equal(blocked.length, 4);
  assert.ok(blocked.every((r) => r.reason.status === 429 && r.reason.code === 'OTP_PHONE_RATE_LIMIT'));
  assert.equal(sentOtps.length, 1, 'only the winning claim reaches Robase');
});

test('resend replaces otp_id: old code invalid, new code verifies, doc deleted', async () => {
  seedBase(); configureRobase();
  nextCode = '111111';
  await PhoneOtp.requestOtp(EXISTING_PHONE);
  fakeNow += 61_000;
  nextCode = '222222';
  await PhoneOtp.requestOtp(EXISTING_PHONE);
  await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, '111111'), 400, 'OTP_INVALID');
  const { phone } = await PhoneOtp.verifyOtp(EXISTING_PHONE, '222222');
  assert.equal(phone, EXISTING_PHONE);
  assert.equal(otpDoc(EXISTING_PHONE), undefined, 'doc deleted on success');
});

test('Robase send failure stores nothing verifiable but keeps rate-limit state', async () => {
  seedBase(); configureRobase();
  PhoneOtp._setDepsForTests({
    sendOtp: async () => { throw new ApiError(502, 'send failed', 'SMS_SEND_FAILED'); },
  });
  await rejectsWith(PhoneOtp.requestOtp(EXISTING_PHONE), 502, 'SMS_SEND_FAILED');
  const doc = otpDoc(EXISTING_PHONE);
  assert.equal(doc.otpIdEnc, null);
  assert.equal(doc.sendCount, 1, 'failed send still counts toward the cap');
  await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, CODE), 410, 'OTP_EXPIRED');
});

// --- verify ----------------------------------------------------------------

test('expiry: OTP older than 10 minutes is 410 OTP_EXPIRED and doc deleted', async () => {
  seedBase(); configureRobase();
  await PhoneOtp.requestOtp(EXISTING_PHONE);
  fakeNow += 10 * 60 * 1000 + 1;
  await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, CODE), 410, 'OTP_EXPIRED');
  assert.equal(otpDoc(EXISTING_PHONE), undefined);
});

test('wrong attempts increment, 5th locks out (429) and kills the OTP', async () => {
  seedBase(); configureRobase();
  await PhoneOtp.requestOtp(EXISTING_PHONE);
  for (let i = 1; i <= 4; i++) {
    await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, WRONG), 400, 'OTP_INVALID');
    assert.equal(otpDoc(EXISTING_PHONE).attempts, i);
  }
  await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, WRONG), 429, 'OTP_TOO_MANY_ATTEMPTS');
  assert.equal(otpDoc(EXISTING_PHONE), undefined, 'doc deleted on lockout');
  // Account lockout (docs/ACCOUNT_LOCKOUT.md) now also trips at 5
  // failures: even the correct code is 429 until the lock expires.
  await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, CODE), 429, 'ACCOUNT_LOCKED');
});

test('correct code on the 5th attempt still verifies', async () => {
  seedBase(); configureRobase();
  await PhoneOtp.requestOtp(EXISTING_PHONE);
  for (let i = 0; i < 4; i++) {
    await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, WRONG), 400, 'OTP_INVALID');
  }
  const { phone } = await PhoneOtp.verifyOtp(EXISTING_PHONE, CODE);
  assert.equal(phone, EXISTING_PHONE);
});

test('verify with no pending OTP / malformed input is generic OTP_INVALID', async () => {
  seedBase(); configureRobase();
  await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, CODE), 400, 'OTP_INVALID');
  await rejectsWith(PhoneOtp.verifyOtp('not-a-phone', CODE), 400, 'OTP_INVALID');
  await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, '12'), 400, 'OTP_INVALID');
});

test('Robase terminal verify states map and delete the stored OTP', async () => {
  seedBase(); configureRobase();
  await PhoneOtp.requestOtp(EXISTING_PHONE);
  PhoneOtp._setDepsForTests({
    verifyOtp: async () => { throw Robase.mapRobaseError({ type: 'otp_expired', status: 409 }, 'verify'); },
  });
  await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, CODE), 410, 'OTP_EXPIRED');
  assert.equal(otpDoc(EXISTING_PHONE), undefined);
});

// --- route contract ----------------------------------------------------------
// Route calls stay under the 10/hour otpLimiter shared by send+verify.

test('route: enumeration-safe send, sign-in custom token for existing and new users', async () => {
  seedBase(); configureRobase();

  const sendExisting = await call('POST', '/api/auth/phone/send-otp', null, { phone: '08031234567' });
  assert.equal(sendExisting.status, 200);
  assert.deepEqual(sendExisting.json, {
    success: true,
    message: 'If this number can receive SMS, a code has been sent.',
  });

  const verifyExisting = await call('POST', '/api/auth/phone/verify-otp', null,
    { phone: EXISTING_PHONE, code: CODE });
  assert.equal(verifyExisting.status, 200);
  assert.deepEqual(verifyExisting.json, {
    success: true, data: { customToken: 'custom-token-for-phoneuser1' },
  });
  assert.equal(authState.created.length, 0, 'existing user not recreated');

  const sendNew = await call('POST', '/api/auth/phone/send-otp', null, { phone: NEW_PHONE });
  assert.deepEqual(sendNew.json, sendExisting.json, 'same response for unknown number');

  const verifyNew = await call('POST', '/api/auth/phone/verify-otp', null,
    { phone: NEW_PHONE, code: CODE });
  assert.equal(verifyNew.status, 200);
  assert.equal(verifyNew.json.data.customToken, 'custom-token-for-created-1');
  assert.deepEqual(authState.created, [{ uid: 'created-1', phoneNumber: NEW_PHONE }]);
});

test('route: 4th send in rolling hour is 429 OTP_PHONE_RATE_LIMIT with retry_after', async () => {
  seedBase(); configureRobase();
  const firstAt = fakeNow;
  for (let i = 0; i < 3; i++) {
    if (i) fakeNow += 61_000;
    const res = await call('POST', '/api/auth/phone/send-otp', null, { phone: '08031234567' });
    assert.equal(res.status, 200);
  }
  fakeNow += 61_000;
  const blocked = await call('POST', '/api/auth/phone/send-otp', null, { phone: EXISTING_PHONE });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.json.success, false);
  assert.equal(blocked.json.code, 'OTP_PHONE_RATE_LIMIT');
  assert.equal(blocked.json.message, 'Too many verification requests for this phone number. Please try again later.');
  assert.equal(blocked.json.retry_after, Math.ceil((firstAt + 60 * 60 * 1000 - fakeNow) / 1000));
  assert.equal(sentOtps.length, 3, 'blocked route request never reaches Robase');
});

test('route: Bearer verify links phone; phone owned by another uid is 409 PHONE_IN_USE', async () => {
  seedBase(); configureRobase();

  await call('POST', '/api/auth/phone/send-otp', null, { phone: LINK_PHONE });
  const linked = await call('POST', '/api/auth/phone/verify-otp', 'tok-linker',
    { phone: LINK_PHONE, code: CODE });
  assert.equal(linked.status, 200);
  assert.deepEqual(linked.json, { success: true, data: { linked: true, phone: LINK_PHONE } });
  assert.deepEqual(authState.updated, [{ uid: 'linker1', phoneNumber: LINK_PHONE }]);
  assert.equal(db.get('users/linker1').phone, LINK_PHONE);

  await call('POST', '/api/auth/phone/send-otp', null, { phone: OWNED_PHONE });
  const conflict = await call('POST', '/api/auth/phone/verify-otp', 'tok-linker',
    { phone: OWNED_PHONE, code: CODE });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.json.code, 'PHONE_IN_USE');
  assert.equal(authState.updated.length, 1, 'conflicting link never written');
  assert.ok(otpDoc(OWNED_PHONE), 'code not consumed by the pre-check rejection');
});

// --- Robase adapter (mocked SDK client, no network, no real key) -------------

function mockRobaseClient(handlers) {
  const calls = [];
  Robase._setClientForTests({
    otp: {
      send: async (params, options) => { calls.push({ method: 'send', params, options }); return handlers.send(params, options); },
      verify: async (params, options) => { calls.push({ method: 'verify', params, options }); return handlers.verify(params, options); },
    },
  });
  return calls;
}

const robaseError = (type, status, retryAfter) => Object.assign(
  new Error(`robase ${type}`), { type, status, ...(retryAfter ? { retryAfter } : {}) },
);

test('robase send: SDK params, idempotency key, maxRetries 0, expiry parsed', async () => {
  seedBase(); configureRobase();
  const calls = mockRobaseClient({
    send: async () => ({
      id: 'otp-abc', phone_number: EXISTING_PHONE, country_code: 'NG',
      credit_cost: 1, status: 'pending', code_length: 6,
      expires_at: '2026-12-29T07:10:00Z', created_at: '2026-12-29T07:00:00Z',
    }),
    verify: async () => ({ valid: true, status: 'verified', attempts_used: 1 }),
  });
  const sent = await Robase.sendOtp({ phone: EXISTING_PHONE, idempotencyKey: 'slot-1' });
  assert.equal(sent.otpId, 'otp-abc');
  assert.equal(sent.expiresAtMs, Date.parse('2026-12-29T07:10:00Z'));
  assert.deepEqual(calls[0].params, { phone_number: EXISTING_PHONE, code_length: 6, ttl_seconds: 600 });
  assert.deepEqual(calls[0].options, { idempotencyKey: 'slot-1', maxRetries: 0 });

  const verified = await Robase.verifyOtp({ otpId: 'otp-abc', code: CODE });
  assert.deepEqual(verified, { valid: true });
  assert.deepEqual(calls[1].params, { otp_id: 'otp-abc', code: CODE });
  assert.deepEqual(calls[1].options, { maxRetries: 0 });
});

test('robase verify valid:false resolves, user can try again', async () => {
  seedBase(); configureRobase();
  mockRobaseClient({
    send: async () => { throw new Error('unused'); },
    verify: async () => ({ valid: false, status: 'sent', attempts_used: 1, attempts_remaining: 4 }),
  });
  assert.deepEqual(await Robase.verifyOtp({ otpId: 'otp-abc', code: WRONG }), { valid: false });
});

test('robase error mapping: 409s, insufficient credits, rate limit, unauthorized', async () => {
  seedBase(); configureRobase();
  const cases = [
    ['otp_expired', 409, 410, 'OTP_EXPIRED'],
    ['max_attempts_exceeded', 409, 429, 'OTP_TOO_MANY_ATTEMPTS'],
    ['otp_already_verified', 409, 400, 'OTP_INVALID'],
    ['otp_not_found', 404, 400, 'OTP_INVALID'],
    ['insufficient_credits', 402, 503, 'SMS_NOT_CONFIGURED'],
    ['unauthorized', 401, 503, 'SMS_NOT_CONFIGURED'],
    ['invalid_phone', 400, 400, 'INVALID_PHONE'],
    ['country_not_supported', 400, 400, 'INVALID_PHONE'],
    ['internal_error', 500, 502, 'SMS_SEND_FAILED'],
  ];
  for (const [type, status, expectedStatus, expectedCode] of cases) {
    mockRobaseClient({
      send: async () => { throw robaseError(type, status); },
      verify: async () => { throw robaseError(type, status); },
    });
    await rejectsWith(
      Robase.sendOtp({ phone: EXISTING_PHONE, idempotencyKey: 'k' }),
      expectedStatus, expectedCode,
    );
  }

  mockRobaseClient({
    send: async () => { throw robaseError('rate_limited', 429, 42); },
    verify: async () => { throw robaseError('rate_limited', 429, 42); },
  });
  await assert.rejects(
    Robase.sendOtp({ phone: EXISTING_PHONE, idempotencyKey: 'k' }),
    (err) => {
      assert.equal(err.status, 429);
      assert.equal(err.code, 'OTP_RATE_LIMITED');
      assert.deepEqual(err.details, { retryAfterSeconds: 42 });
      return true;
    },
  );
});

test('robase unconfigured is 503 and never calls the SDK', async () => {
  seedBase();
  assert.equal(Robase.isConfigured(), false);
  const calls = mockRobaseClient({
    send: async () => ({ id: 'never' }),
    verify: async () => ({ valid: true }),
  });
  await rejectsWith(
    Robase.sendOtp({ phone: EXISTING_PHONE, idempotencyKey: 'k' }),
    503, 'SMS_NOT_CONFIGURED',
  );
  await rejectsWith(Robase.verifyOtp({ otpId: 'x', code: CODE }), 503, 'SMS_NOT_CONFIGURED');
  assert.equal(calls.length, 0);
});
