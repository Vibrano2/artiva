process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'super1';
process.env.FRONTEND_URL = 'https://artiva.example';
delete process.env.TURNSTILE_SECRET_KEY;
delete process.env.SENTRY_DSN;
delete process.env.META_PIXEL_ID;
delete process.env.META_CAPI_ACCESS_TOKEN;
delete process.env.UNSUBSCRIBE_SECRET;
process.env.FILE_LINK_SECRET = 'test-file-link-secret';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('fs');
const path = require('path');
const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const security = require('../src/middleware/security');
const turnstile = require('../src/middleware/turnstile');
const errorTracking = require('../src/utils/errorTracking');
const { sanitizeAttribution, firstTouchAttribution } = require('../src/utils/attribution');
const Consent = require('../src/services/consent');
const Conversions = require('../src/services/conversionEvents');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-other': { uid: 'other1', email: 'other@example.com' },
  'tok-new': { uid: 'new1', email: 'new@example.com' },
  'tok-analytics': { uid: 'ana1', email: 'ana@example.com', admin: true, adminRoles: ['analytics'] },
};
let db; let server; let base;

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  db.seed('users/client1', { uid: 'client1', role: 'client', email: 'client@example.com' });
  db.seed('users/other1', { uid: 'other1', role: 'client', email: 'other@example.com' });
  db.seed('supportTickets/t1', {
    reference: 'SUP-1', requesterUid: 'other1', status: 'open', subject: 'private',
  });
}

before(async () => {
  seed();
  const app = express();
  app.use(security.helmetMiddleware);
  app.use(express.json());
  app.get('/headers', (req, res) => res.json({ ok: true }));
  app.get('/limited', security.limiter(60 * 1000, 3, 'TEST_LIMIT'), (req, res) => res.json({ ok: true }));
  app.use('/api/auth', require('../src/routes/auth'));
  app.use('/api/support', require('../src/routes/support').supportRouter);
  app.use('/api/notifications', require('../src/routes/notifications'));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use((err, req, res, _n) => res.status(err.status || 500)
    .json({ success: false, error: err.message, code: err.code }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(method, pathName, token, body, headers = {}) {
  const res = await fetch(`${base}${pathName}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, headers: res.headers, json: await res.json().catch(() => ({})) };
}

/* Item 1: rules are deny-by-default; backend cross-user access is denied. */
test('firestore/storage rules: deny-by-default, notifications participant-only', (t) => {
  const candidates = [
    path.join(__dirname, '..', '..', 'firestore.rules'),
    path.join(__dirname, '..', '..', '..', 'firestore.rules'),
  ];
  const rulesPath = candidates.find((p) => fs.existsSync(p));
  if (!rulesPath) return t.skip('rules file not present in this copy');
  const rules = fs.readFileSync(rulesPath, 'utf8');
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  assert.match(rules, /resource\.data\.recipient_uid == request\.auth\.uid/);
  assert.doesNotMatch(rules, /allow [^:]*: if true/);
  const storage = fs.readFileSync(path.join(path.dirname(rulesPath), 'storage.rules'), 'utf8');
  assert.match(storage, /allow read, write: if false;/);
  assert.doesNotMatch(storage, /allow [^:]*: if true/);
});

test('cross-user: another user\'s support ticket and consent are not accessible', async () => {
  seed();
  const ticket = await call('GET', '/api/support/tickets/t1', 'tok-client');
  assert.ok([403, 404].includes(ticket.status), `expected denial, got ${ticket.status}`);
  await call('PATCH', '/api/notifications/consent', 'tok-client', { email: true });
  const otherConsent = await call('GET', '/api/notifications/consent', 'tok-other');
  assert.equal(otherConsent.json.data.email, false);
  const noAuth = await call('GET', '/api/notifications/consent', null);
  assert.equal(noAuth.status, 401);
});

/* Item 3: RBAC gaps — analytics is read-only, non-admins get nothing. */
test('admin RBAC: analytics cannot write, plain client cannot read admin', async () => {
  seed();
  const write = await call('POST', '/api/admin/promos', 'tok-analytics', { code: 'X' });
  assert.equal(write.status, 403);
  const read = await call('GET', '/api/admin/admins', 'tok-client');
  assert.equal(read.status, 403);
  const anon = await call('GET', '/api/admin/admins', null);
  assert.equal(anon.status, 401);
});

/* Item 4: rate limiting actually trips. */
test('rate limiter returns 429 with standard headers after the cap', async () => {
  let last;
  for (let i = 0; i < 4; i += 1) last = await call('GET', '/limited', null);
  assert.equal(last.status, 429);
  assert.equal(last.json.code, 'TEST_LIMIT');
});

test('OTP endpoint is rate-limited (10/hour) and validates the phone', async () => {
  seed();
  let last;
  for (let i = 0; i < 11; i += 1) {
    last = await call('POST', '/api/auth/phone/send-otp', null, {});
    if (i < 10) assert.equal(last.status, 400); // INVALID_PHONE, no SMS sent
  }
  assert.equal(last.status, 429);
  assert.equal(last.json.code, 'OTP_RATE_LIMIT_EXCEEDED');
});

/* Item 5: Turnstile env-gated, fail-closed when configured. */
test('turnstile: no-op unconfigured, fail-closed configured, guest-only scope', async () => {
  seed();
  delete process.env.TURNSTILE_SECRET_KEY;
  const open = await call('POST', '/api/support/tickets', null, {});
  assert.notEqual(open.json.code, 'TURNSTILE_REQUIRED');

  process.env.TURNSTILE_SECRET_KEY = 'test-secret';
  try {
    const missing = await call('POST', '/api/support/tickets', null, {});
    assert.equal(missing.status, 403);
    assert.equal(missing.json.code, 'TURNSTILE_REQUIRED');

    turnstile._setFetchForTests(async () => ({ ok: true, json: async () => ({ success: false }) }));
    const rejected = await call('POST', '/api/support/tickets', null, { turnstile_token: 'bad' });
    assert.equal(rejected.status, 403);
    assert.equal(rejected.json.code, 'TURNSTILE_FAILED');

    turnstile._setFetchForTests(async () => { throw new Error('network down'); });
    const unavailable = await call('POST', '/api/support/tickets', null, { turnstile_token: 'x' });
    assert.equal(unavailable.status, 403);
    assert.equal(unavailable.json.code, 'TURNSTILE_UNAVAILABLE');

    turnstile._setFetchForTests(async () => ({ ok: true, json: async () => ({ success: true }) }));
    const passed = await call('POST', '/api/support/tickets', null, { turnstile_token: 'good' });
    assert.notEqual(passed.status, 403); // reached ticket validation

    // Signed-in users skip the guest check entirely.
    const signedIn = await call('POST', '/api/support/tickets', 'tok-client', {});
    assert.notEqual(signedIn.json.code, 'TURNSTILE_REQUIRED');

    // Registration is checked too.
    const reg = await call('POST', '/api/auth/register/client', null, { idToken: 'tok-new', first_name: 'New' });
    assert.equal(reg.status, 403);
    assert.equal(reg.json.code, 'TURNSTILE_REQUIRED');
  } finally {
    delete process.env.TURNSTILE_SECRET_KEY;
    turnstile._resetForTests();
  }
});

/* Items 6+8: headers + HTTPS redirect. */
test('helmet: strict CSP, HSTS, frame deny, nosniff, no powered-by', async () => {
  const res = await call('GET', '/headers', null);
  assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(res.headers.get('strict-transport-security'), /max-age=15552000/);
  assert.match(res.headers.get('strict-transport-security'), /includeSubDomains/);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('https redirect: only production + trusted proxy, webhooks exempt', async () => {
  const run = (env, headers, pathName = '/api/jobs') => new Promise((resolve) => {
    Object.assign(process.env, env);
    const req = { headers, path: pathName, originalUrl: pathName };
    const res = { redirect: (status, url) => resolve({ status, url }) };
    security.httpsRedirect(req, res, () => resolve({ status: null }));
  });
  const http = { 'x-forwarded-proto': 'http', host: 'api.myartiva.app' };
  assert.deepEqual(
    await run({ NODE_ENV: 'production', TRUST_PROXY: '1' }, http),
    { status: 301, url: 'https://api.myartiva.app/api/jobs' },
  );
  assert.equal((await run({ NODE_ENV: 'production', TRUST_PROXY: '1' }, http, '/api/payments/webhook')).status, null);
  assert.equal((await run({ NODE_ENV: 'production', TRUST_PROXY: '' }, http)).status, null);
  assert.equal((await run({ NODE_ENV: 'test', TRUST_PROXY: '1' }, http)).status, null);
  process.env.NODE_ENV = 'test';
  delete process.env.TRUST_PROXY;
  assert.equal(security.trustProxySetting(), false);
  process.env.TRUST_PROXY = '1';
  assert.equal(security.trustProxySetting(), 1);
  delete process.env.TRUST_PROXY;
});

/* Item 9: error tracking scrubbing + envelope. */
test('error tracking: PII scrubbed, DSN parsed, envelope sent only when configured', async () => {
  const dirty = 'fail for ada@example.com phone +2348012345678 Bearer abc.def.ghi sk_live_1234567890';
  const clean = errorTracking.scrub(dirty);
  assert.doesNotMatch(clean, /ada@example\.com|8012345678|abc\.def|sk_live_1234/);
  assert.equal(errorTracking.parseDsn('not a dsn'), null);
  assert.equal(
    errorTracking.parseDsn('https://pubkey@o1.ingest.sentry.io/42').envelopeUrl,
    'https://o1.ingest.sentry.io/api/42/envelope/',
  );
  delete process.env.SENTRY_DSN;
  let fetchCalls = 0;
  errorTracking._setFetchForTests(async () => { fetchCalls += 1; return { ok: true }; });
  try {
    const loggedOnly = await errorTracking.captureException(new Error(dirty), { route: '/x', status: 500 });
    assert.deepEqual(loggedOnly, { logged: true, sent: false });
    assert.equal(fetchCalls, 0);
    process.env.SENTRY_DSN = 'https://pubkey@o1.ingest.sentry.io/42';
    let sentBody = '';
    errorTracking._setFetchForTests(async (url, opts) => { fetchCalls += 1; sentBody = opts.body; return { ok: true }; });
    const sent = await errorTracking.captureException(new Error(dirty), { route: '/x', status: 500 });
    assert.equal(sent.sent, true);
    assert.doesNotMatch(sentBody, /ada@example\.com|sk_live_1234/);
  } finally {
    delete process.env.SENTRY_DSN;
    errorTracking._resetForTests();
  }
});

/* Item 10: backup encryption round-trip + tamper detection. */
test('backup crypto: AES-GCM round-trip, tamper and wrong key rejected', async () => {
  const backup = await import('../scripts/backup-firestore.mjs');
  const key = backup.loadKey({ BACKUP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') });
  assert.equal(backup.loadKey({}), null);
  assert.throws(() => backup.loadKey({ BACKUP_ENCRYPTION_KEY: 'aGk=' }), /32 bytes/);
  const payload = { exportedAt: '2026-12-24T00:00:00Z', documents: { 'users/u1': { role: 'client' } } };
  const encrypted = backup.encryptPayload(payload, key);
  assert.doesNotMatch(encrypted.toString('latin1'), /client/);
  assert.deepEqual(backup.decryptPayload(encrypted, key), payload);
  const tampered = Buffer.from(encrypted);
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => backup.decryptPayload(tampered, key));
  assert.throws(() => backup.decryptPayload(encrypted, Buffer.alloc(32, 9)));
});

test('backup types: Timestamp/GeoPoint/Bytes survive export-restore, legacy maps revive', async () => {
  const backup = await import('../scripts/backup-firestore.mjs');
  class FakeTimestamp {
    constructor(seconds, nanoseconds) { this.seconds = seconds; this.nanoseconds = nanoseconds; }
    toDate() { return new Date(this.seconds * 1000); }
  }
  class FakeGeoPoint {
    constructor(latitude, longitude) { this.latitude = latitude; this.longitude = longitude; }
  }
  const types = { Timestamp: FakeTimestamp, GeoPoint: FakeGeoPoint, doc: (p) => ({ path: p }) };
  const doc = {
    createdAt: new FakeTimestamp(1767225600, 123),
    place: new FakeGeoPoint(9.07, 7.49),
    blob: Buffer.from('artiva'),
    nested: { at: new FakeTimestamp(1767225601, 0) },
    plain: { seconds: 5, note: 'not a timestamp' },
  };
  const encoded = JSON.parse(JSON.stringify(backup.encodeValue(doc)));
  const restored = backup.decodeValue(encoded, types);
  assert.ok(restored.createdAt instanceof FakeTimestamp);
  assert.equal(restored.createdAt.seconds, 1767225600);
  assert.equal(restored.createdAt.nanoseconds, 123);
  assert.ok(restored.place instanceof FakeGeoPoint);
  assert.equal(restored.blob.toString(), 'artiva');
  assert.ok(restored.nested.at instanceof FakeTimestamp);
  assert.deepEqual(restored.plain, { seconds: 5, note: 'not a timestamp' });
  const legacy = backup.decodeValue({ at: { _seconds: 42, _nanoseconds: 7 } }, types);
  assert.ok(legacy.at instanceof FakeTimestamp);
  assert.equal(legacy.at.seconds, 42);
});

/* Items 21-23: consent defaults off, suppression hashed, unsubscribe token. */
test('marketing consent: default off, gate, suppression, unsubscribe', async () => {
  seed();
  assert.deepEqual(
    await Consent.canSendMarketing('client1', 'email', 'client@example.com'),
    { allowed: false, reason: 'no_marketing_consent' },
  );
  await Consent.setMarketingConsent('client1', { email: true, whatsapp: true }, {
    source: 'test', email: 'client@example.com', phone: '08012345678',
  });
  assert.equal((await Consent.canSendMarketing('client1', 'email', 'client@example.com')).allowed, true);
  // Audit record appended.
  const records = [...db.store.keys()].filter((k) => k.startsWith('consentRecords/'));
  assert.equal(records.length, 1);

  const token = Consent.makeUnsubscribeToken('email', 'Client@Example.com');
  assert.ok(token && !token.includes('client@example.com'));
  const applied = await call('POST', '/api/notifications/unsubscribe', null, { token });
  assert.equal(applied.status, 200);
  assert.deepEqual(
    await Consent.canSendMarketing('client1', 'email', 'client@example.com'),
    { allowed: false, reason: 'suppressed' },
  );
  // Suppression stored hashed only.
  const suppression = [...db.store.entries()].find(([k]) => k.startsWith('marketingSuppressions/'));
  assert.ok(suppression && !JSON.stringify(suppression[1]).includes('client@example.com'));

  const forged = await call('POST', '/api/notifications/unsubscribe', null, { token: `${token}x` });
  assert.equal(forged.status, 400);

  // Fresh explicit opt-in lifts the suppression.
  await Consent.setMarketingConsent('client1', { email: true }, { email: 'client@example.com' });
  assert.equal((await Consent.canSendMarketing('client1', 'email', 'client@example.com')).allowed, true);
  // Revoking re-suppresses.
  await Consent.setMarketingConsent('client1', { email: false }, { email: 'client@example.com' });
  assert.equal(await Consent.isSuppressed('email', 'client@example.com'), true);
});

/* Items 28-29: conversion events consent/config gated, hashed, deduped. */
test('meta CAPI: nothing sent without consent or config; hashed when sent', async () => {
  let calls = 0; let lastBody = null;
  Conversions._setFetchForTests(async (url, opts) => {
    calls += 1; lastBody = JSON.parse(opts.body); return { ok: true };
  });
  try {
    delete process.env.META_PIXEL_ID; delete process.env.META_CAPI_ACCESS_TOKEN;
    assert.equal((await Conversions.sendMetaConversion({
      consent: true, eventName: 'Lead', eventId: 'e1', email: 'a@example.com',
    })).reason, 'not_configured');
    process.env.META_PIXEL_ID = '123'; process.env.META_CAPI_ACCESS_TOKEN = 'tok';
    assert.equal((await Conversions.sendMetaConversion({
      consent: false, eventName: 'Lead', eventId: 'e1', email: 'a@example.com',
    })).reason, 'no_consent');
    assert.equal(calls, 0);
    const sent = await Conversions.sendMetaConversion({
      consent: true, eventName: 'Purchase', eventId: 'order-1',
      email: ' Ada@Example.com ', phone: '08012345678', valueKobo: 500000,
    });
    assert.equal(sent.sent, true);
    assert.equal(calls, 1);
    const event = lastBody.data[0];
    assert.equal(event.event_id, 'order-1');
    assert.match(event.user_data.em[0], /^[a-f0-9]{64}$/);
    assert.match(event.user_data.ph[0], /^[a-f0-9]{64}$/);
    assert.doesNotMatch(JSON.stringify(lastBody), /Ada@Example|08012345678/);
    assert.equal(event.custom_data.value, 5000);
  } finally {
    delete process.env.META_PIXEL_ID; delete process.env.META_CAPI_ACCESS_TOKEN;
    Conversions._resetForTests();
  }
});

test('google enhanced conversions: honest blocked/not-configured, hashed payload', async () => {
  assert.equal((await Conversions.sendGoogleEnhancedConversion({
    consent: true, eventId: 'o1', email: 'a@example.com',
  })).reason, 'not_configured');
  const payload = Conversions.buildGoogleConversion({
    eventId: 'o1', email: 'a@example.com', phone: '08012345678', valueKobo: 100000,
  });
  assert.equal(payload.orderId, 'o1');
  assert.doesNotMatch(JSON.stringify(payload), /a@example\.com|08012345678/);
});

/* Item 30: UTM sanitize + first-touch immutability. */
test('attribution: sanitized, junk dropped, first-touch immutable', async () => {
  assert.deepEqual(
    sanitizeAttribution({ utm_source: 'google', utm_campaign: 'lagos-launch', evil: 'x' }),
    { utm_source: 'google', utm_campaign: 'lagos-launch' },
  );
  assert.equal(sanitizeAttribution({ utm_source: '<script>alert(1)</script>' }), null);
  assert.equal(sanitizeAttribution({ utm_source: 'https://evil.example/?a=b' }), null);
  assert.equal(sanitizeAttribution(null), null);
  assert.deepEqual(
    sanitizeAttribution({ attribution: { utm_medium: 'cpc', landing_page: '/artisans?x=1' } }),
    { utm_medium: 'cpc' },
  );
  const first = firstTouchAttribution(null, { utm_source: 'google' });
  assert.equal(first.utm_source, 'google');
  assert.ok(first.captured_at);
  assert.equal(firstTouchAttribution(first, { utm_source: 'facebook' }), null);

  // End-to-end: signup stores it once; a second register call cannot change it.
  seed();
  const reg1 = await call('POST', '/api/auth/register/client', null, {
    idToken: 'tok-new', first_name: 'New', utm_source: 'google', utm_campaign: 'launch',
    marketing_consent: { email: true },
  });
  assert.equal(reg1.status, 201);
  assert.equal(db.get('users/new1').attribution.utm_source, 'google');
  assert.equal(db.get('users/new1').marketingConsent.email, true);
  const reg2 = await call('POST', '/api/auth/register/client', null, {
    idToken: 'tok-new', first_name: 'New', utm_source: 'facebook',
  });
  assert.equal(reg2.status, 200);
  assert.equal(db.get('users/new1').attribution.utm_source, 'google');
});

test('CORS production defaults include admin subdomains', () => {
  const { allowedOrigins } = require('../src/middleware/security');
  const prevEnv = process.env.CORS_ORIGINS;
  const prevNode = process.env.NODE_ENV;
  delete process.env.CORS_ORIGINS;
  process.env.NODE_ENV = 'production';
  try {
    const origins = allowedOrigins();
    assert.ok(origins.includes('https://myartiva.app'));
    assert.ok(origins.includes('https://admin.myartiva.app'));
    assert.ok(origins.includes('https://superadmin.myartiva.app'));
    assert.ok(!origins.includes('https://evil.example'));
  } finally {
    if (prevEnv === undefined) delete process.env.CORS_ORIGINS; else process.env.CORS_ORIGINS = prevEnv;
    process.env.NODE_ENV = prevNode;
  }
});
