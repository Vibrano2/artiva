process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const Sms = require('../src/services/sms');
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
let sentSms;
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

function clearSmsEnv() {
  for (const key of [
    'SMS_PROVIDER', 'TERMII_API_KEY', 'TERMII_SENDER_ID',
    'KYA_SMS_API_KEY', 'KYA_SMS_SENDER_ID',
    'SMS_WEBHOOK_URL', 'SMS_WEBHOOK_TOKEN',
    'OTP_PEPPER', 'FILE_LINK_SECRET', 'TURNSTILE_SECRET_KEY',
  ]) delete process.env[key];
}

function configureSms() {
  process.env.SMS_PROVIDER = 'generic';
  process.env.SMS_WEBHOOK_URL = 'https://relay.example.test/sms';
  process.env.OTP_PEPPER = 'test-pepper';
}

function seedBase() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeOtpFakeAuth(), FieldValue: FakeFieldValue });
  db.seed('users/linker1', { uid: 'linker1', role: 'client', email: 'linker@example.com' });
  fakeNow = 1_700_000_000_000;
  sentSms = [];
  clearSmsEnv();
  Sms._resetForTests();
  PhoneOtp._resetForTests();
  PhoneOtp._setDepsForTests({
    now: () => fakeNow,
    randomCode: () => CODE,
    sendSms: async ({ to, message }) => { sentSms.push({ to, message }); return { provider: 'generic' }; },
  });
}

const otpDoc = (phone) => db.get(`phoneOtps/${crypto.createHash('sha256').update(phone).digest('hex')}`);

let server; let base;
before(async () => {
  seedBase();
  const app = express();
  app.use(express.json());
  app.use('/api/auth', require('../src/routes/auth'));
  app.use((err, req, res, _next) => res.status(err.status || 500)
    .json({ success: false, error: err.message, code: err.code }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(method, path, token, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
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

test('status enabled=false unconfigured, true with provider+pepper, FILE_LINK_SECRET fallback', async () => {
  seedBase();
  let res = await call('GET', '/api/auth/phone/status');
  assert.deepEqual(res.json, { success: true, data: { enabled: false } });

  process.env.SMS_PROVIDER = 'generic';
  process.env.SMS_WEBHOOK_URL = 'https://relay.example.test/sms';
  res = await call('GET', '/api/auth/phone/status');
  assert.equal(res.json.data.enabled, false, 'provider without pepper stays disabled');

  process.env.FILE_LINK_SECRET = 'fallback-secret';
  res = await call('GET', '/api/auth/phone/status');
  assert.equal(res.json.data.enabled, true, 'FILE_LINK_SECRET pepper fallback enables');

  delete process.env.FILE_LINK_SECRET;
  process.env.OTP_PEPPER = 'test-pepper';
  res = await call('GET', '/api/auth/phone/status');
  assert.equal(res.json.data.enabled, true);
});

test('unconfigured send answers 503 SMS_NOT_CONFIGURED; missing pepper 503 OTP_NOT_CONFIGURED', async () => {
  seedBase();
  const res = await call('POST', '/api/auth/phone/send-otp', null, { phone: EXISTING_PHONE });
  assert.equal(res.status, 503);
  assert.equal(res.json.code, 'SMS_NOT_CONFIGURED');
  assert.equal(sentSms.length, 0);

  process.env.SMS_PROVIDER = 'generic';
  process.env.SMS_WEBHOOK_URL = 'https://relay.example.test/sms';
  await rejectsWith(PhoneOtp.requestOtp(EXISTING_PHONE), 503, 'OTP_NOT_CONFIGURED');
  assert.equal(sentSms.length, 0);
});

test('invalid phone is 400 INVALID_PHONE and sends nothing', async () => {
  seedBase(); configureSms();
  await rejectsWith(PhoneOtp.requestOtp('12345'), 400, 'INVALID_PHONE');
  await rejectsWith(PhoneOtp.requestOtp('+14155552671'), 400, 'INVALID_PHONE');
  assert.equal(sentSms.length, 0);
});

// --- send / store ----------------------------------------------------------

test('send stores HMAC hash only (no code, no full phone) and texts the code', async () => {
  seedBase(); configureSms();
  await PhoneOtp.requestOtp('08031234567');
  assert.equal(sentSms.length, 1);
  assert.equal(sentSms[0].to, EXISTING_PHONE);
  assert.match(sentSms[0].message, new RegExp(CODE));

  const doc = otpDoc(EXISTING_PHONE);
  assert.ok(doc, 'otp doc stored under sha256(phone)');
  const expectedHash = crypto.createHmac('sha256', 'test-pepper')
    .update(`${EXISTING_PHONE}:${CODE}`).digest('hex');
  assert.equal(doc.codeHash, expectedHash);
  assert.equal(doc.phoneHash, crypto.createHash('sha256').update(EXISTING_PHONE).digest('hex'));
  assert.equal(doc.expiresAt, fakeNow + 10 * 60 * 1000);
  assert.equal(doc.attempts, 0);
  assert.equal(doc.sendCount, 1);
  const serialized = JSON.stringify(doc);
  assert.ok(!serialized.includes(EXISTING_PHONE), 'full phone never stored');
  assert.ok(!Object.values(doc).includes(CODE), 'plaintext code never stored');
});

test('resend cooldown 60s, then hourly cap of 5 sends', async () => {
  seedBase(); configureSms();
  await PhoneOtp.requestOtp(EXISTING_PHONE);
  await rejectsWith(PhoneOtp.requestOtp(EXISTING_PHONE), 429, 'OTP_COOLDOWN');
  fakeNow += 59_000;
  await rejectsWith(PhoneOtp.requestOtp(EXISTING_PHONE), 429, 'OTP_COOLDOWN');
  for (let i = 0; i < 4; i++) {
    fakeNow += 61_000;
    await PhoneOtp.requestOtp(EXISTING_PHONE);
  }
  assert.equal(sentSms.length, 5);
  fakeNow += 61_000;
  await rejectsWith(PhoneOtp.requestOtp(EXISTING_PHONE), 429, 'OTP_RATE_LIMITED');
  assert.equal(sentSms.length, 5, 'capped send never reaches the provider');
  // Window rolls: an hour after the first send, sending works again.
  fakeNow += 60 * 60 * 1000;
  await PhoneOtp.requestOtp(EXISTING_PHONE);
  assert.equal(sentSms.length, 6);
});

test('resend overwrites: old code invalid, new code verifies, doc deleted', async () => {
  seedBase(); configureSms();
  const codes = ['111111', '222222'];
  PhoneOtp._setDepsForTests({ randomCode: () => codes.shift() });
  await PhoneOtp.requestOtp(EXISTING_PHONE);
  fakeNow += 61_000;
  await PhoneOtp.requestOtp(EXISTING_PHONE);
  await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, '111111'), 400, 'OTP_INVALID');
  const { phone } = await PhoneOtp.verifyOtp(EXISTING_PHONE, '222222');
  assert.equal(phone, EXISTING_PHONE);
  assert.equal(otpDoc(EXISTING_PHONE), undefined, 'doc deleted on success');
});

test('provider send failure invalidates the stored code but keeps rate-limit state', async () => {
  seedBase(); configureSms();
  PhoneOtp._setDepsForTests({
    sendSms: async () => { throw new ApiError(502, 'send failed', 'SMS_SEND_FAILED'); },
  });
  await rejectsWith(PhoneOtp.requestOtp(EXISTING_PHONE), 502, 'SMS_SEND_FAILED');
  const doc = otpDoc(EXISTING_PHONE);
  assert.equal(doc.codeHash, null);
  assert.equal(doc.sendCount, 1, 'failed send still counts toward the cap');
  await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, CODE), 410, 'OTP_EXPIRED');
});

// --- verify ----------------------------------------------------------------

test('expiry: code older than 10 minutes is 410 OTP_EXPIRED and doc deleted', async () => {
  seedBase(); configureSms();
  await PhoneOtp.requestOtp(EXISTING_PHONE);
  fakeNow += 10 * 60 * 1000 + 1;
  await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, CODE), 410, 'OTP_EXPIRED');
  assert.equal(otpDoc(EXISTING_PHONE), undefined);
});

test('wrong attempts increment, 5th locks out (429) and kills the code', async () => {
  seedBase(); configureSms();
  await PhoneOtp.requestOtp(EXISTING_PHONE);
  for (let i = 1; i <= 4; i++) {
    await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, WRONG), 400, 'OTP_INVALID');
    assert.equal(otpDoc(EXISTING_PHONE).attempts, i);
  }
  await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, WRONG), 429, 'OTP_TOO_MANY_ATTEMPTS');
  assert.equal(otpDoc(EXISTING_PHONE), undefined, 'doc deleted on lockout');
  await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, CODE), 400, 'OTP_INVALID');
});

test('verify with no pending code / malformed input is generic OTP_INVALID', async () => {
  seedBase(); configureSms();
  await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, CODE), 400, 'OTP_INVALID');
  await rejectsWith(PhoneOtp.verifyOtp('not-a-phone', CODE), 400, 'OTP_INVALID');
  await rejectsWith(PhoneOtp.verifyOtp(EXISTING_PHONE, '12'), 400, 'OTP_INVALID');
});

// --- route contract ----------------------------------------------------------
// Route calls stay under the 10/hour otpLimiter shared by send+verify.

test('route: enumeration-safe send, sign-in custom token for existing and new users', async () => {
  seedBase(); configureSms();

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

test('route: Bearer verify links phone; phone owned by another uid is 409 PHONE_IN_USE', async () => {
  seedBase(); configureSms();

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

// --- SMS adapters ------------------------------------------------------------

function fakeFetch(response) {
  const calls = [];
  Sms._setFetchForTests(async (url, opts) => {
    calls.push({ url, opts });
    return {
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      json: async () => response.body,
    };
  });
  return calls;
}

test('sms termii adapter: payload shape, ok code, failure is 502', async () => {
  seedBase();
  process.env.SMS_PROVIDER = 'termii';
  process.env.TERMII_API_KEY = 'termii-key';
  assert.equal(Sms.isConfigured(), true);

  let calls = fakeFetch({ status: 200, body: { code: 'ok', message_id: 'm1' } });
  const sent = await Sms.sendSms({ to: EXISTING_PHONE, message: 'hello' });
  assert.equal(sent.providerMessageId, 'm1');
  assert.equal(calls[0].url, 'https://api.ng.termii.com/api/sms/send');
  assert.deepEqual(JSON.parse(calls[0].opts.body), {
    api_key: 'termii-key', to: '2348031234567', from: 'Artiva',
    sms: 'hello', type: 'plain', channel: 'generic',
  });

  fakeFetch({ status: 200, body: { code: 'error', message: 'insufficient balance' } });
  await rejectsWith(Sms.sendSms({ to: EXISTING_PHONE, message: 'hello' }), 502, 'SMS_SEND_FAILED');
});

test('sms kyasms adapter: APIKEY header, digits-only array, success shape required', async () => {
  seedBase();
  process.env.SMS_PROVIDER = 'kyasms';
  process.env.KYA_SMS_API_KEY = 'kya-key';

  const calls = fakeFetch({ status: 200, body: { reason: 'success', data: [{ id: 'k1' }] } });
  const sent = await Sms.sendSms({ to: EXISTING_PHONE, message: 'hello' });
  assert.equal(sent.providerMessageId, 'k1');
  assert.equal(calls[0].url, 'https://route.kyasms.com/api/v3/sms/send');
  assert.equal(calls[0].opts.headers.APIKEY, 'kya-key');
  assert.match(calls[0].opts.headers['User-Agent'], /^Artiva\/1\.0/);
  assert.deepEqual(JSON.parse(calls[0].opts.body), {
    from: 'Artiva', to: ['2348031234567'], type: 'text', message: 'hello',
  });

  fakeFetch({ status: 200, body: { reason: 'success', data: [] } });
  await rejectsWith(Sms.sendSms({ to: EXISTING_PHONE, message: 'hello' }), 502, 'SMS_SEND_FAILED');
  fakeFetch({ status: 401, body: { reason: 'unauthorized' } });
  await rejectsWith(Sms.sendSms({ to: EXISTING_PHONE, message: 'hello' }), 502, 'SMS_SEND_FAILED');
});

test('sms generic adapter: webhook payload + bearer; unconfigured is 503', async () => {
  seedBase();
  assert.equal(Sms.isConfigured(), false);
  await rejectsWith(Sms.sendSms({ to: EXISTING_PHONE, message: 'hello' }), 503, 'SMS_NOT_CONFIGURED');

  process.env.SMS_PROVIDER = 'generic';
  process.env.SMS_WEBHOOK_URL = 'https://relay.example.test/sms';
  process.env.SMS_WEBHOOK_TOKEN = 'relay-token';
  const calls = fakeFetch({ status: 202, body: { id: 'g1' } });
  await Sms.sendSms({ to: EXISTING_PHONE, message: 'hello' });
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer relay-token');
  assert.deepEqual(JSON.parse(calls[0].opts.body), { to: EXISTING_PHONE, message: 'hello' });

  process.env.SMS_PROVIDER = 'carrier-pigeon';
  assert.equal(Sms.isConfigured(), false, 'unknown provider is unconfigured, never guessed');
});
