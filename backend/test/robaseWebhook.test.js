process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const RobaseWebhook = require('../src/services/robaseWebhook');
const { robaseWebhookHandler } = require('../src/routes/webhooks');

const SECRET = 'test-webhook-secret';
const PHONE = '+2348031234567';
const OTP_ID = 'otp-webhook-1';
const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const sign = (raw, secret = SECRET) => crypto.createHmac('sha256', secret).update(raw).digest('hex');

let db;
function seedBase() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth({}), FieldValue: FakeFieldValue });
  delete process.env.ROBASE_WEBHOOK_SECRET;
  RobaseWebhook._resetForTests();
}

let server; let base;
before(async () => {
  seedBase();
  const app = express();
  // Same mount as server.js: raw body before any JSON parser.
  app.post('/api/webhooks/robase', express.raw({ type: '*/*', limit: '256kb' }), robaseWebhookHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function post(raw, signature) {
  const res = await fetch(`${base}/api/webhooks/robase`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(signature ? { 'X-Robase-Signature': signature } : {}),
    },
    body: raw,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const otpPayload = (event = 'otp.delivered', status = 'delivered') => JSON.stringify({
  event,
  timestamp: '2026-12-29T10:20:00Z',
  data: { id: OTP_ID, phone_number: PHONE, country_code: 'NG', status, credit_cost: 1 },
});

test('unconfigured secret answers 503 and processes nothing', async () => {
  seedBase();
  const raw = otpPayload();
  const res = await post(raw, sign(raw));
  assert.equal(res.status, 503);
  assert.equal(db.store.size, 0);
});

test('unsigned and bad-signature deliveries answer 401, no event stored', async () => {
  seedBase();
  process.env.ROBASE_WEBHOOK_SECRET = SECRET;
  const raw = otpPayload();
  assert.equal((await post(raw, null)).status, 401);
  assert.equal((await post(raw, sign(raw, 'wrong-secret'))).status, 401);
  assert.equal((await post(raw, 'abcd')).status, 401);
  // Tampered body with the original signature fails too.
  assert.equal((await post(otpPayload('otp.failed', 'failed'), sign(raw))).status, 401);
  // No webhook event data is stored; only bounded securityEvents
  // (signature-failure detection, hashed IP, no payload) are recorded.
  const keys = [...db.store.keys()];
  assert.ok(keys.every((k) => k.startsWith('securityEvents/')), keys.join(','));
  assert.equal(keys.length, 4);
  assert.ok(!JSON.stringify([...db.store.values()]).includes(PHONE));
});

test('signed otp.delivered links delivery status to the phoneOtps send record, hashes only', async () => {
  seedBase();
  process.env.ROBASE_WEBHOOK_SECRET = SECRET;
  const phoneHash = sha256(PHONE);
  db.seed(`phoneOtps/${phoneHash}`, {
    phoneHash, purpose: 'phone_auth', otpIdEnc: 'enc', otpIdHash: sha256(OTP_ID),
    expiresAt: Date.now() + 600000, attempts: 0,
  });
  const raw = otpPayload();
  const res = await post(raw, sign(raw));
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { received: true, duplicate: false });

  const otpDoc = db.get(`phoneOtps/${phoneHash}`);
  assert.equal(otpDoc.deliveryStatus, 'delivered');
  assert.equal(otpDoc.lastWebhookEvent, 'otp.delivered');
  assert.ok(otpDoc.deliveryUpdatedAt > 0);
  assert.equal(otpDoc.otpIdEnc, 'enc', 'webhook never consumes or deletes the OTP');

  const events = [...db.store.entries()].filter(([p]) => p.startsWith('robaseWebhookEvents/'));
  assert.equal(events.length, 1);
  const record = events[0][1];
  assert.equal(record.event, 'otp.delivered');
  assert.equal(record.dataIdHash, sha256(OTP_ID));
  assert.equal(record.phoneHash, phoneHash);
  assert.equal(record.phoneLast4, '4567');
  assert.equal(record.creditCost, 1);
  assert.equal(record.linked, true);
  assert.ok(record.processedAt > 0);
  const serialized = JSON.stringify(record);
  assert.ok(!serialized.includes(PHONE), 'full phone never stored');
  assert.ok(!serialized.includes(OTP_ID), 'plaintext otp id never stored');

  const audits = [...db.store.entries()].filter(([p]) => p.startsWith('adminAuditLog/'));
  assert.equal(audits.length, 1);
  assert.equal(audits[0][1].action, 'robase.webhook');
});

test('replay of the same event+id is acked duplicate and processed once', async () => {
  seedBase();
  process.env.ROBASE_WEBHOOK_SECRET = SECRET;
  const raw = otpPayload('otp.sent', 'sent');
  const first = await post(raw, sign(raw));
  const replay = await post(raw, sign(raw));
  assert.equal(first.json.duplicate, false);
  assert.equal(replay.status, 200);
  assert.equal(replay.json.duplicate, true);
  const events = [...db.store.keys()].filter((p) => p.startsWith('robaseWebhookEvents/'));
  assert.equal(events.length, 1, 'one stored event despite two deliveries');
  const audits = [...db.store.keys()].filter((p) => p.startsWith('adminAuditLog/'));
  assert.equal(audits.length, 1, 'one audit entry despite replay');
  // A different event for the same OTP is not a duplicate.
  const delivered = otpPayload('otp.delivered', 'delivered');
  assert.equal((await post(delivered, sign(delivered))).json.duplicate, false);
});

test('sms and credit events store hashed records; credit dedupes on workspace+timestamp', async () => {
  seedBase();
  process.env.ROBASE_WEBHOOK_SECRET = SECRET;
  const sms = JSON.stringify({
    event: 'sms.failed', timestamp: '2026-12-29T10:21:00Z',
    data: { id: 'sms-1', phone_number: PHONE, country_code: 'NG', status: 'failed', credit_cost: 1 },
  });
  assert.equal((await post(sms, sign(sms))).status, 200);
  const credit = JSON.stringify({
    event: 'credit_balance.low', timestamp: '2026-12-29T10:22:00Z',
    data: { workspace_id: 'ws-1' },
  });
  assert.equal((await post(credit, sign(credit))).json.duplicate, false);
  assert.equal((await post(credit, sign(credit))).json.duplicate, true);
  const records = [...db.store.entries()]
    .filter(([p]) => p.startsWith('robaseWebhookEvents/')).map(([, v]) => v);
  assert.equal(records.length, 2);
  const creditRecord = records.find((r) => r.event === 'credit_balance.low');
  assert.equal(creditRecord.workspaceIdHash, sha256('ws-1'));
  assert.equal(creditRecord.dataIdHash, null);
  assert.ok(!JSON.stringify(records).includes(PHONE));
});

test('signed invalid JSON / missing event answer 400; unknown event acked and recorded', async () => {
  seedBase();
  process.env.ROBASE_WEBHOOK_SECRET = SECRET;
  assert.equal((await post('not json', sign('not json'))).status, 400);
  const noEvent = JSON.stringify({ timestamp: '2026-12-29T10:20:00Z', data: {} });
  assert.equal((await post(noEvent, sign(noEvent))).status, 400);
  const unknown = JSON.stringify({
    event: 'future.event', timestamp: '2026-12-29T10:23:00Z', data: { id: 'x-1' },
  });
  const res = await post(unknown, sign(unknown));
  assert.equal(res.status, 200);
  const record = [...db.store.values()].find((v) => v.event === 'future.event');
  assert.equal(record.known, false);
});

test('verifySignature is exact over raw bytes (re-serialized JSON fails)', () => {
  seedBase();
  process.env.ROBASE_WEBHOOK_SECRET = SECRET;
  const raw = Buffer.from('{ "event": "otp.sent",  "data": {"id":"a"} }');
  assert.equal(RobaseWebhook.verifySignature(raw, sign(raw)), true);
  const reserialized = Buffer.from(JSON.stringify(JSON.parse(raw.toString())));
  assert.equal(RobaseWebhook.verifySignature(reserialized, sign(raw)), false);
  delete process.env.ROBASE_WEBHOOK_SECRET;
  assert.equal(RobaseWebhook.verifySignature(raw, sign(raw)), false, 'no secret never verifies');
});
