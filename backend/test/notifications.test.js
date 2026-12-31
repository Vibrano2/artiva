process.env.NODE_ENV = 'test';
process.env.FRONTEND_URL = 'https://app.example';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const NotificationService = require('../src/services/notifications');
const { EscrowService } = require('../src/services/escrow');
const { PaystackService } = require('../src/services/paystack');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-artisan': { uid: 'artisan1', phone_number: '+2348030000001' },
};

let db;
let fetchCalls;

function seedBase() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  NotificationService._resetForTests();
  fetchCalls = [];
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada', phone: '08030000002' });
  db.seed('users/artisan1', { uid: 'artisan1', role: 'artisan', phone: '+2348030000001' });
  db.seed('privateArtisans/artisan1', {
    uid: 'artisan1', phone: '0803 000 0001',
    bankDetails: { accountNumber: '0123456789', bankCode: '001', recipientCode: 'RCP_fake' },
  });
  db.seed('artisanProfiles/artisan1', { uid: 'artisan1', first_name: 'Bola', trade: 'Electricians', phone: '+2349999999999' });
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electricians',
    budget: 10000, locked_job_value: 10000, status: 'matched', escrowStatus: 'HELD',
    paymentReference: 'ref1',
  });
}

function configureWhatsApp() {
  process.env.WHATSAPP_ACCESS_TOKEN = 'test-token-not-real';
  process.env.WHATSAPP_PHONE_NUMBER_ID = '1234567890';
  delete process.env.WHATSAPP_APP_SECRET;
  process.env.WHATSAPP_VERIFY_TOKEN = 'verify-me';
  NotificationService._setFetchForTests(async (url, options) => {
    fetchCalls.push({ url, options, body: JSON.parse(options.body) });
    return {
      ok: true, status: 200,
      json: async () => ({ messages: [{ id: `wamid.${fetchCalls.length}` }] }),
    };
  });
}

function unconfigureWhatsApp() {
  delete process.env.WHATSAPP_ACCESS_TOKEN;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  delete process.env.WHATSAPP_APP_SECRET;
  NotificationService._resetForTests();
  NotificationService._setFetchForTests(async () => { throw new Error('must not be called'); });
}

function logDocs() {
  return [...db.store.entries()].filter(([p]) => p.startsWith('notificationLog/')).map(([, d]) => d);
}
function inAppDocs() {
  return [...db.store.entries()].filter(([p]) => p.startsWith('notifications/')).map(([, d]) => d);
}

let server; let base;
before(async () => {
  seedBase();
  const app = express();
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use('/api/notifications', require('../src/routes/notifications'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({ success: false, error: err.message, code: err.code }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('normalizePhoneNG: Nigerian variants to E.164 digits, junk rejected', () => {
  assert.equal(NotificationService.normalizePhoneNG('08030000001'), '2348030000001');
  assert.equal(NotificationService.normalizePhoneNG('+234 803 000 0001'), '2348030000001');
  assert.equal(NotificationService.normalizePhoneNG('2348030000001'), '2348030000001');
  assert.equal(NotificationService.normalizePhoneNG('8030000001'), '2348030000001');
  assert.equal(NotificationService.normalizePhoneNG('12345'), null);
  assert.equal(NotificationService.normalizePhoneNG('+14155552671'), null);
  assert.equal(NotificationService.normalizePhoneNG(''), null);
  assert.equal(NotificationService.normalizePhoneNG(null), null);
});

test('unconfigured: in-app written, WhatsApp skipped honestly, no fetch', async () => {
  seedBase(); unconfigureWhatsApp();
  const result = await NotificationService.notifyUser({
    uid: 'artisan1', event: 'job_matched', jobId: 'job1', amount: 10000,
    message: 'You have been selected for a Electricians job.',
  });
  assert.equal(result.status, 'skipped-unconfigured');
  assert.equal(inAppDocs().length, 1);
  assert.equal(inAppDocs()[0].recipient_uid, 'artisan1');
  assert.equal(inAppDocs()[0].type, 'job_matched');
  assert.equal(inAppDocs()[0].read, false);
  assert.equal(logDocs()[0].status, 'skipped-unconfigured');
  assert.equal(logDocs()[0].providerMessageId, undefined);
});

test('configured: sends template to normalized private phone; dedupe blocks replay', async () => {
  seedBase(); configureWhatsApp();
  const args = {
    uid: 'artisan1', event: 'payment_held_artisan', jobId: 'job1', amount: 10500,
    dedupeState: 'ref1', message: 'Payment held.',
  };
  const first = await NotificationService.notifyUser(args);
  assert.equal(first.status, 'sent');
  assert.equal(fetchCalls.length, 1);
  const { url, options, body } = fetchCalls[0];
  assert.match(url, /graph\.facebook\.com\/v22\.0\/1234567890\/messages$/);
  assert.equal(options.headers.Authorization, 'Bearer test-token-not-real');
  assert.equal(body.messaging_product, 'whatsapp');
  assert.equal(body.to, '2348030000001'); // privateArtisans phone, never the public profile one
  assert.equal(body.type, 'template');
  assert.equal(body.template.name, 'artiva_payment_held');
  assert.deepEqual(
    body.template.components[0].parameters.map((p) => p.text),
    ['Bola', '₦10,500', 'Electricians', 'https://app.example'],
  );
  assert.equal(logDocs()[0].status, 'sent');
  assert.equal(logDocs()[0].providerMessageId, 'wamid.1');
  assert.equal(logDocs()[0].phoneLast4, '0001');

  const replay = await NotificationService.notifyUser(args);
  assert.equal(replay.status, 'deduped');
  assert.equal(fetchCalls.length, 1, 'no second WhatsApp send');
  assert.equal(inAppDocs().length, 1, 'no duplicate in-app notification');
});

test('opt-out blocks WhatsApp but not in-app; preferences endpoint is own-only', async () => {
  seedBase(); configureWhatsApp();
  const patch = await fetch(`${base}/api/notifications/preferences`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-artisan' },
    body: JSON.stringify({ whatsappOptIn: false }),
  });
  assert.equal(patch.status, 200);
  assert.equal((await patch.json()).data.whatsappOptIn, false);
  assert.equal(db.get('users/artisan1').whatsappOptIn, false);
  assert.equal(db.get('privateArtisans/artisan1').whatsappOptIn, false);

  const result = await NotificationService.notifyUser({
    uid: 'artisan1', event: 'job_matched', jobId: 'job1', amount: 10000, message: 'Selected.',
  });
  assert.equal(result.status, 'skipped-no-optin');
  assert.equal(fetchCalls.length, 0);
  assert.equal(inAppDocs().length, 1);

  const unauth = await fetch(`${base}/api/notifications/preferences`);
  assert.equal(unauth.status, 401);
  const bad = await fetch(`${base}/api/notifications/preferences`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-client' },
    body: JSON.stringify({ whatsappOptIn: 'yes' }),
  });
  assert.equal(bad.status, 400);
});

test('invalid phone is skipped to the log, in-app still written', async () => {
  seedBase(); configureWhatsApp();
  db.seed('privateArtisans/artisan1', { uid: 'artisan1', phone: 'not-a-number' });
  db.seed('users/artisan1', { uid: 'artisan1', role: 'artisan', phone: 'not-a-number' });
  const result = await NotificationService.notifyUser({
    uid: 'artisan1', event: 'payout_released', jobId: 'job1', amount: 10500, message: 'Paid.',
  });
  assert.equal(result.status, 'skipped-invalid-phone');
  assert.equal(fetchCalls.length, 0);
  assert.equal(inAppDocs().length, 1);
});

test('STOP toggles opt-in off, START back on (inbound webhook)', async () => {
  seedBase(); configureWhatsApp();
  const payload = (text) => ({
    entry: [{ changes: [{ value: { messages: [{ from: '2348030000001', type: 'text', text: { body: text } }] } }] }],
  });
  process.env.WHATSAPP_APP_SECRET = 'app-secret-not-real';
  const post = (body, headers = {}) => {
    const raw = JSON.stringify(body);
    const signature = `sha256=${crypto.createHmac('sha256', 'app-secret-not-real').update(raw).digest('hex')}`;
    return fetch(`${base}/api/notifications/whatsapp/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signature, ...headers },
      body: raw,
    });
  };

  let res = await post(payload('STOP'));
  assert.equal(res.status, 200);
  assert.equal(db.get('users/artisan1').whatsappOptIn, false);
  assert.equal(db.get('privateArtisans/artisan1').whatsappOptIn, false);

  res = await post(payload('start'));
  assert.equal(res.status, 200);
  assert.equal(db.get('users/artisan1').whatsappOptIn, true);
  delete process.env.WHATSAPP_APP_SECRET;
});

test('webhook verify handshake + signature fails closed when app secret set', async () => {
  seedBase(); configureWhatsApp();
  const ok = await fetch(`${base}/api/notifications/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=abc123`);
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), 'abc123');
  const bad = await fetch(`${base}/api/notifications/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=abc123`);
  assert.equal(bad.status, 403);

  process.env.WHATSAPP_APP_SECRET = 'app-secret-not-real';
  const body = JSON.stringify({ entry: [] });
  const unsigned = await fetch(`${base}/api/notifications/whatsapp/webhook`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
  });
  assert.equal(unsigned.status, 401);
  const signature = `sha256=${crypto.createHmac('sha256', 'app-secret-not-real').update(body).digest('hex')}`;
  const signed = await fetch(`${base}/api/notifications/whatsapp/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signature },
    body,
  });
  assert.equal(signed.status, 200);
  delete process.env.WHATSAPP_APP_SECRET;
});

test('status callback updates the log delivery state', async () => {
  seedBase(); configureWhatsApp();
  await NotificationService.notifyUser({
    uid: 'artisan1', event: 'job_matched', jobId: 'job1', message: 'New job.',
  });
  assert.equal(logDocs()[0].providerMessageId, 'wamid.1');
  const updated = await NotificationService.handleStatusCallbacks([
    { id: 'wamid.1', status: 'delivered' },
    { id: 'wamid.unknown', status: 'read' },
  ]);
  assert.equal(updated, 1);
  assert.equal(logDocs()[0].deliveryStatus, 'delivered');
  assert.equal(logDocs()[0].status, 'sent');
});

test('WhatsApp failure never fails escrow release', async () => {
  seedBase(); configureWhatsApp();
  NotificationService._setFetchForTests(async () => { throw new Error('Meta is down'); });
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electricians',
    budget: 10000, locked_job_value: 10000, status: 'completed', escrowStatus: 'HELD',
    paymentReference: 'ref1',
  });
  db.seed('payments/ref1', {
    reference: 'ref1', jobId: 'job1', clientId: 'client1', artisanId: 'artisan1',
    jobValue: 10000, platformFee: 500, commission: 1000, artisanLabor: 9000,
    amount: 10500, currency: 'NGN', status: 'paid', escrowStatus: 'HELD',
    proformaDisbursedTotal: 0,
  });
  const transfers = [];
  PaystackService.initiateTransfer = async (args) => {
    transfers.push(args);
    return { status: 'success', transfer_code: 'TRF_1' };
  };

  const result = await EscrowService.releaseEscrowPayout('job1', { uid: 'client1', isAdmin: false });
  assert.equal(result.success, true);
  assert.equal(result.escrowStatus, 'RELEASED');
  assert.equal(transfers.length, 1);
  assert.equal(db.get('payments/ref1').escrowStatus, 'RELEASED');
  const payoutLog = logDocs().find((d) => d.event === 'payout_released');
  assert.equal(payoutLog.status, 'failed');
  assert.match(payoutLog.error, /Meta is down/);
  assert.equal(inAppDocs().filter((d) => d.type === 'payout_released').length, 1);
});

test('WhatsApp job alerts are artisan-only: client send skipped, client opt-in rejected', async () => {
  seedBase(); configureWhatsApp();
  const result = await NotificationService.notifyUser({
    uid: 'client1', event: 'refund_issued', jobId: 'job1', amount: 10500, message: 'Refunded.',
  });
  assert.equal(result.status, 'skipped-not-artisan');
  assert.equal(fetchCalls.length, 0, 'no WhatsApp send to a client');
  assert.equal(inAppDocs().length, 1, 'in-app still written for client');

  const prefs = await NotificationService.getPreferences('client1');
  assert.equal(prefs.whatsappJobAlertsEligible, false);
  assert.equal(prefs.whatsappOptIn, false);

  const patch = await fetch(`${base}/api/notifications/preferences`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-client' },
    body: JSON.stringify({ whatsappOptIn: true }),
  });
  assert.equal(patch.status, 403);
  assert.equal((await patch.json()).code, 'WHATSAPP_ARTISAN_ONLY');

  const artisanPrefs = await NotificationService.getPreferences('artisan1');
  assert.equal(artisanPrefs.whatsappJobAlertsEligible, true);
});
