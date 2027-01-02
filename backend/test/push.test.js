process.env.NODE_ENV = 'test';
process.env.FRONTEND_URL = 'https://app.example';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const PushService = require('../src/services/push');
const NotificationService = require('../src/services/notifications');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-artisan': { uid: 'artisan1', email: 'artisan@example.com' },
};

const SUB = {
  endpoint: 'https://fcm.googleapis.com/sub/abc123',
  keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) },
};
const SUB2 = {
  endpoint: 'https://fcm.googleapis.com/sub/def456',
  keys: { p256dh: 'C'.repeat(87), auth: 'b'.repeat(22) },
};

let db;
let sentPayloads;

function seedBase() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  PushService._resetForTests();
  NotificationService._resetForTests();
  sentPayloads = [];
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada' });
  db.seed('users/artisan1', { uid: 'artisan1', role: 'artisan' });
}

function configureVapid() {
  process.env.VAPID_PUBLIC_KEY = 'test-public-key';
  process.env.VAPID_PRIVATE_KEY = 'test-private-key';
}

function unconfigureVapid() {
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
}

function subDocs() {
  return [...db.store.entries()].filter(([p]) => p.startsWith('pushSubscriptions/'));
}

const EXPO_TOKEN = 'ExponentPushToken[abc123XYZ_-]';
const EXPO_TOKEN2 = 'ExpoPushToken[def456UVW]';

function expoDocs() {
  return [...db.store.entries()].filter(([p]) => p.startsWith('expoPushTokens/'));
}

let server; let base;
before(async () => {
  seedBase();
  const app = express();
  app.use(express.json());
  app.use('/api/notifications', require('../src/routes/notifications'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({ success: false, error: err.message, code: err.code }));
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

test('unconfigured VAPID: status honest, subscribe/test 503, event push skipped', async () => {
  seedBase(); unconfigureVapid();
  const status = await call('GET', '/api/notifications/push/status', 'tok-client');
  assert.equal(status.status, 200);
  assert.equal(status.json.data.configured, false);
  assert.equal(status.json.data.publicKey, null);

  const sub = await call('POST', '/api/notifications/push/subscribe', 'tok-client', { subscription: SUB });
  assert.equal(sub.status, 503);
  assert.equal(sub.json.code, 'PUSH_NOT_CONFIGURED');
  assert.equal(subDocs().length, 0);

  const testPush = await call('POST', '/api/notifications/push/test', 'tok-client', {});
  assert.equal(testPush.status, 503);

  const result = await PushService.notifyPush({ uid: 'client1', event: 'chat_message', message: 'hi' });
  assert.equal(result.status, 'skipped-unconfigured');
});

test('subscribe stores per-user device, upserts same endpoint, status counts devices', async () => {
  seedBase(); configureVapid();
  const first = await call('POST', '/api/notifications/push/subscribe', 'tok-client', { subscription: SUB });
  assert.equal(first.status, 200);
  assert.equal(first.json.data.subscribed, true);
  await call('POST', '/api/notifications/push/subscribe', 'tok-client', { subscription: SUB });
  assert.equal(subDocs().length, 1, 'same endpoint upserts, no duplicate');
  await call('POST', '/api/notifications/push/subscribe', 'tok-client', { subscription: SUB2 });
  assert.equal(subDocs().length, 2);

  const status = await call('GET', '/api/notifications/push/status', 'tok-client');
  assert.equal(status.json.data.configured, true);
  assert.equal(status.json.data.publicKey, 'test-public-key');
  assert.equal(status.json.data.devices, 2);
  const other = await call('GET', '/api/notifications/push/status', 'tok-artisan');
  assert.equal(other.json.data.devices, 0);
});

test('invalid subscriptions rejected; unauthenticated rejected', async () => {
  seedBase(); configureVapid();
  const bad = await call('POST', '/api/notifications/push/subscribe', 'tok-client', {
    subscription: { endpoint: 'http://insecure.example/sub', keys: SUB.keys },
  });
  assert.equal(bad.status, 400);
  const noKeys = await call('POST', '/api/notifications/push/subscribe', 'tok-client', {
    subscription: { endpoint: SUB.endpoint, keys: {} },
  });
  assert.equal(noKeys.status, 400);
  const anon = await call('POST', '/api/notifications/push/subscribe', null, { subscription: SUB });
  assert.equal(anon.status, 401);
  assert.equal(subDocs().length, 0);
});

test('unsubscribe removes only own subscription', async () => {
  seedBase(); configureVapid();
  await PushService.subscribe('client1', SUB, 'test-agent');
  const wrongUser = await call('DELETE', '/api/notifications/push/subscribe', 'tok-artisan', { endpoint: SUB.endpoint });
  assert.equal(wrongUser.json.data.unsubscribed, false);
  assert.equal(subDocs().length, 1);
  const own = await call('DELETE', '/api/notifications/push/subscribe', 'tok-client', { endpoint: SUB.endpoint });
  assert.equal(own.json.data.unsubscribed, true);
  assert.equal(subDocs().length, 0);
});

test('sendPushToUser delivers to all devices and prunes 410 dead subscriptions', async () => {
  seedBase(); configureVapid();
  await PushService.subscribe('client1', SUB, '');
  await PushService.subscribe('client1', SUB2, '');
  PushService._setSenderForTests(async (subscription, payload) => {
    sentPayloads.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload) });
    if (subscription.endpoint === SUB2.endpoint) {
      const err = new Error('gone'); err.statusCode = 410; throw err;
    }
    return { statusCode: 201 };
  });
  const result = await PushService.sendPushToUser('client1', {
    title: 'New message', body: 'Hello', event: 'chat_message', jobId: 'job1',
  });
  assert.equal(result.status, 'sent');
  assert.equal(result.sent, 1);
  assert.equal(result.removed, 1);
  assert.equal(subDocs().length, 1, 'dead subscription deleted');
  assert.equal(sentPayloads[0].payload.title, 'New message');
  assert.equal(sentPayloads[0].payload.url, '/');
});

test('transient push failure keeps subscription and counts failure', async () => {
  seedBase(); configureVapid();
  await PushService.subscribe('client1', SUB, '');
  PushService._setSenderForTests(async () => {
    const err = new Error('push service down'); err.statusCode = 503; throw err;
  });
  const result = await PushService.sendPushToUser('client1', { title: 'x', body: 'y' });
  assert.equal(result.status, 'failed');
  assert.equal(result.failed, 1);
  assert.equal(subDocs().length, 1);
  assert.equal(subDocs()[0][1].failureCount, 1);
});

test('notifyUser mirrors push-worthy events once; dedupe prevents double push', async () => {
  seedBase(); configureVapid();
  await PushService.subscribe('artisan1', SUB, '');
  PushService._setSenderForTests(async (subscription, payload) => {
    sentPayloads.push(JSON.parse(payload));
    return { statusCode: 201 };
  });
  const first = await NotificationService.notifyUser({
    uid: 'artisan1', event: 'job_matched', message: 'You have a new job match.', jobId: 'job9',
  });
  assert.equal(first.push, 'sent');
  assert.equal(sentPayloads.length, 1);
  assert.equal(sentPayloads[0].title, 'New job match');

  const replay = await NotificationService.notifyUser({
    uid: 'artisan1', event: 'job_matched', message: 'You have a new job match.', jobId: 'job9',
  });
  assert.equal(replay.status, 'deduped');
  assert.equal(sentPayloads.length, 1, 'replay does not double-push');

  const quiet = await NotificationService.notifyUser({
    uid: 'artisan1', event: 'proforma_submitted', message: 'internal', jobId: 'job9',
  });
  assert.equal(quiet.push, 'in-app-only');
  assert.equal(sentPayloads.length, 1);
});

test('test push endpoint sends only to caller devices', async () => {
  seedBase(); configureVapid();
  await PushService.subscribe('client1', SUB, '');
  await PushService.subscribe('artisan1', SUB2, '');
  PushService._setSenderForTests(async (subscription) => {
    sentPayloads.push(subscription.endpoint);
    return { statusCode: 201 };
  });
  const res = await call('POST', '/api/notifications/push/test', 'tok-client', {});
  assert.equal(res.status, 200);
  assert.deepEqual(sentPayloads, [SUB.endpoint]);
});

test('expo token validation accepts both spellings, rejects malformed tokens', async () => {
  seedBase(); unconfigureVapid();
  assert.deepEqual(
    PushService.validateExpoToken({ token: EXPO_TOKEN, platform: 'Android' }),
    { token: EXPO_TOKEN, platform: 'android' },
  );
  assert.deepEqual(
    PushService.validateExpoToken({ token: EXPO_TOKEN2 }),
    { token: EXPO_TOKEN2, platform: 'unknown' },
  );
  for (const bad of ['', 'ExponentPushToken[]', 'ExponentPushToken[has space]',
    'not-a-token', 'ExponentPushToken[abc', 42, null, undefined]) {
    assert.throws(
      () => PushService.validateExpoToken({ token: bad }),
      (err) => err.status === 400 && err.code === 'INVALID_EXPO_PUSH_TOKEN',
      `rejects ${String(bad)}`,
    );
  }
  const httpBad = await call('POST', '/api/notifications/push/expo-token', 'tok-client',
    { token: 'garbage', platform: 'android' });
  assert.equal(httpBad.status, 400);
  assert.equal(httpBad.json.code, 'INVALID_EXPO_PUSH_TOKEN');
  const anon = await call('POST', '/api/notifications/push/expo-token', null,
    { token: EXPO_TOKEN, platform: 'android' });
  assert.equal(anon.status, 401);
  assert.equal(expoDocs().length, 0);
});

test('expo register upserts same token, status counts devices, delete is own-only', async () => {
  seedBase(); unconfigureVapid(); // Expo needs no VAPID keys
  const first = await call('POST', '/api/notifications/push/expo-token', 'tok-client',
    { token: EXPO_TOKEN, platform: 'ios' });
  assert.equal(first.status, 200);
  assert.equal(first.json.data.registered, true);
  assert.equal(first.json.data.platform, 'ios');
  await call('POST', '/api/notifications/push/expo-token', 'tok-client',
    { token: EXPO_TOKEN, platform: 'ios' });
  assert.equal(expoDocs().length, 1, 'same token upserts, no duplicate');
  assert.equal(expoDocs()[0][1].uid, 'client1');
  assert.equal(expoDocs()[0][1].token, EXPO_TOKEN);
  assert.equal(expoDocs()[0][1].failureCount, 0);

  const status = await call('GET', '/api/notifications/push/expo-status', 'tok-client');
  assert.deepEqual(status.json.data, { configured: true, devices: 1, registered: true });
  const other = await call('GET', '/api/notifications/push/expo-status', 'tok-artisan');
  assert.deepEqual(other.json.data, { configured: true, devices: 0, registered: false });

  const wrongUser = await call('DELETE', '/api/notifications/push/expo-token', 'tok-artisan',
    { token: EXPO_TOKEN });
  assert.equal(wrongUser.json.data.removed, false);
  assert.equal(expoDocs().length, 1);
  const own = await call('DELETE', '/api/notifications/push/expo-token', 'tok-client',
    { token: EXPO_TOKEN });
  assert.equal(own.json.data.removed, true);
  assert.equal(expoDocs().length, 0);
});

test('notifyPush sends expo batch and prunes DeviceNotRegistered tokens', async () => {
  seedBase(); configureVapid();
  await PushService.registerExpoToken('artisan1', { token: EXPO_TOKEN, platform: 'android' });
  await PushService.registerExpoToken('artisan1', { token: EXPO_TOKEN2, platform: 'ios' });
  let batch = null;
  PushService._setExpoSenderForTests(async (messages) => {
    batch = messages;
    return messages.map((m) => (m.to === EXPO_TOKEN2
      ? { status: 'error', message: 'not registered', details: { error: 'DeviceNotRegistered' } }
      : { status: 'ok', id: 'ticket-1' }));
  });
  const result = await PushService.notifyPush({
    uid: 'artisan1', event: 'job_matched', message: 'You have a new job match.', jobId: 'job9',
  });
  assert.equal(result.status, 'sent');
  assert.equal(result.sent, 1);
  assert.equal(result.removed, 1);
  assert.deepEqual(result.expo, { status: 'sent', sent: 1, failed: 0, removed: 1 });
  assert.equal(expoDocs().length, 1, 'dead token deleted, live token kept');
  assert.equal(expoDocs()[0][1].token, EXPO_TOKEN);
  assert.equal(batch.length, 2);
  assert.equal(batch[0].title, 'New job match');
  assert.equal(batch[0].body, 'You have a new job match.');
  assert.deepEqual(batch[0].data, { event: 'job_matched', jobId: 'job9', url: '/' });
  assert.equal(batch[0].channelId, 'default');
  assert.equal(batch[0].priority, 'high');
  assert.equal(batch[0].ttl, 86400);
});

test('unconfigured web push still sends expo', async () => {
  seedBase(); unconfigureVapid();
  await PushService.registerExpoToken('client1', { token: EXPO_TOKEN, platform: 'android' });
  PushService._setExpoSenderForTests(async (messages) => messages.map(() => ({ status: 'ok' })));
  const result = await PushService.notifyPush({ uid: 'client1', event: 'chat_message', message: 'hi' });
  assert.equal(result.status, 'sent');
  assert.equal(result.web.status, 'skipped-unconfigured');
  assert.deepEqual(result.expo, { status: 'sent', sent: 1, failed: 0, removed: 0 });
});

test('expo failures never throw, keep the token and count failures', async () => {
  seedBase(); unconfigureVapid();
  await PushService.registerExpoToken('artisan1', { token: EXPO_TOKEN, platform: 'android' });
  PushService._setExpoSenderForTests(async () => { throw new Error('exp.host unreachable'); });
  const down = await PushService.notifyPush({ uid: 'artisan1', event: 'chat_message', message: 'hi' });
  assert.equal(down.status, 'failed');
  assert.equal(down.expo.failed, 1);
  assert.equal(expoDocs().length, 1);
  assert.equal(expoDocs()[0][1].failureCount, 1);

  PushService._setExpoSenderForTests(async () => [
    { status: 'error', message: 'too big', details: { error: 'MessageTooBig' } },
  ]);
  const ticketError = await PushService.sendExpoToUser('artisan1', { title: 'x', body: 'y' });
  assert.equal(ticketError.status, 'failed');
  assert.equal(ticketError.failed, 1);
  assert.equal(expoDocs().length, 1, 'non-DeviceNotRegistered errors keep the token');
  assert.equal(expoDocs()[0][1].failureCount, 2);
});

test('expo-test endpoint is honest with no tokens and sends only to caller', async () => {
  seedBase(); unconfigureVapid();
  const none = await call('POST', '/api/notifications/push/expo-test', 'tok-client', {});
  assert.equal(none.status, 200);
  assert.deepEqual(none.json.data, { status: 'no-subscriptions', sent: 0, failed: 0, removed: 0 });

  await PushService.registerExpoToken('artisan1', { token: EXPO_TOKEN, platform: 'ios' });
  await PushService.registerExpoToken('client1', { token: EXPO_TOKEN2, platform: 'android' });
  const sentTo = [];
  PushService._setExpoSenderForTests(async (messages) => {
    sentTo.push(...messages.map((m) => m.to));
    return messages.map(() => ({ status: 'ok' }));
  });
  const res = await call('POST', '/api/notifications/push/expo-test', 'tok-artisan', {});
  assert.equal(res.status, 200);
  assert.equal(res.json.data.status, 'sent');
  assert.deepEqual(sentTo, [EXPO_TOKEN], 'only the caller\'s own tokens');
});
