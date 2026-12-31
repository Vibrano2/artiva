process.env.NODE_ENV = 'test';
process.env.FRONTEND_URL = 'https://app.example';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const Campaigns = require('../src/services/emailCampaigns');
const Mailer = require('../src/services/mailer');
const Consent = require('../src/services/consent');

const USERS = {
  'tok-finance': { uid: 'fin1', email: 'finance@example.com', admin: true, adminRoles: ['finance'] },
  'tok-support': { uid: 'sup1', email: 'support@example.com', admin: true, adminRoles: ['support'] },
  'tok-catalogue': { uid: 'cat1', email: 'catalogue@example.com', admin: true, adminRoles: ['catalogue'] },
  'tok-analytics': { uid: 'ana1', email: 'analytics@example.com', admin: true, adminRoles: ['analytics'] },
  'tok-client': { uid: 'client1', email: 'client@example.com' },
};

let db;
let sentMail;
let sleeps;

function seedBase() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  Mailer._resetForTests();
  Campaigns._resetForTests();
  sentMail = [];
  sleeps = [];
  Campaigns._setSleepForTests(async (ms) => { sleeps.push(ms); });
  // adminUsers is the authority record; claims alone grant nothing.
  for (const [uid, roles] of [['fin1', ['finance']], ['sup1', ['support']],
    ['cat1', ['catalogue']], ['ana1', ['analytics']]]) {
    db.seed(`adminUsers/${uid}`, { uid, roles, status: 'active' });
  }
  const optedIn = { marketingConsent: { email: true, whatsapp: false, sms: false } };
  db.seed('users/client1', { uid: 'client1', role: 'client', email: 'ada@example.com', ...optedIn });
  db.seed('users/client2', { uid: 'client2', role: 'client', email: 'bola@example.com', ...optedIn });
  db.seed('users/client3', { uid: 'client3', role: 'client', email: 'chidi@example.com' }); // never opted in
  db.seed('users/client4', { uid: 'client4', role: 'client', email: 'dara@example.com', ...optedIn }); // suppressed below
  db.seed('users/artisan1', { uid: 'artisan1', role: 'artisan', email: 'eze@example.com', ...optedIn });
  db.seed('users/artisan2', { uid: 'artisan2', role: 'artisan', email: 'funmi@example.com' }); // no opt-in
}

function configureSmtp() {
  process.env.SMTP_HOST = 'smtp.example.test';
  process.env.SMTP_PORT = '465';
  process.env.SMTP_USER = 'noreply@example.com';
  process.env.SMTP_PASS = 'test-password';
  process.env.UNSUBSCRIBE_SECRET = 'test-unsubscribe-secret';
  Mailer._setTransportForTests(async (mail) => {
    sentMail.push(mail);
    return { messageId: `msg-${sentMail.length}` };
  });
}

function unconfigureSmtp() {
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  Mailer._resetForTests();
}

let server; let base;
before(async () => {
  seedBase();
  const app = express();
  app.use(express.json());
  app.use('/api/admin/email-campaigns', require('../src/routes/emailCampaigns'));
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

const DRAFT = { subject: 'New artisans near you', bodyText: 'Hello,\n\nWe have new verified artisans in your area.', segment: 'clients' };

test('scoped roles: finance/support allowed, catalogue/analytics/client 403', async () => {
  seedBase(); configureSmtp();
  assert.equal((await call('GET', '/api/admin/email-campaigns', 'tok-finance')).status, 200);
  assert.equal((await call('GET', '/api/admin/email-campaigns', 'tok-support')).status, 200);
  const catalogue = await call('GET', '/api/admin/email-campaigns', 'tok-catalogue');
  assert.equal(catalogue.status, 403);
  assert.equal(catalogue.json.code, 'ADMIN_ROLE_REQUIRED');
  assert.equal((await call('POST', '/api/admin/email-campaigns', 'tok-analytics', DRAFT)).status, 403);
  assert.equal((await call('POST', '/api/admin/email-campaigns', 'tok-client', DRAFT)).status, 403);
  assert.equal((await call('GET', '/api/admin/email-campaigns', null)).status, 401);
});

test('audience counts only opted-in, non-suppressed, role-matched users', async () => {
  seedBase(); configureSmtp();
  await Consent.suppress('email', 'dara@example.com', { source: 'test' });
  const clients = await Campaigns.audiencePreview('clients');
  assert.equal(clients.eligible, 2); // ada + bola; chidi no opt-in, dara suppressed
  const artisans = await Campaigns.audiencePreview('artisans');
  assert.equal(artisans.eligible, 1);
  const all = await Campaigns.audiencePreview('all');
  assert.equal(all.eligible, 3);
});

test('draft validation + preview renders unsubscribe footer, sends nothing', async () => {
  seedBase(); configureSmtp();
  const bad = await call('POST', '/api/admin/email-campaigns', 'tok-finance', { subject: 'x', bodyText: 'short', segment: 'everyone' });
  assert.equal(bad.status, 400);
  const created = await call('POST', '/api/admin/email-campaigns', 'tok-finance', DRAFT);
  assert.equal(created.status, 201);
  const preview = await call('GET', `/api/admin/email-campaigns/${created.json.data.id}/preview`, 'tok-finance');
  assert.equal(preview.status, 200);
  assert.match(preview.json.data.text, /Unsubscribe: https:\/\/app\.example\/unsubscribe\?token=PREVIEW-ONLY/);
  assert.match(preview.json.data.html, /Unsubscribe from marketing email/);
  assert.equal(sentMail.length, 0);
});

test('SMTP unconfigured: test-send and queue fail closed 503, nothing sent', async () => {
  seedBase(); configureSmtp();
  const created = await call('POST', '/api/admin/email-campaigns', 'tok-finance', DRAFT);
  unconfigureSmtp();
  const testSend = await call('POST', `/api/admin/email-campaigns/${created.json.data.id}/test-send`, 'tok-finance', {});
  assert.equal(testSend.status, 503);
  assert.equal(testSend.json.code, 'SMTP_NOT_CONFIGURED');
  const queue = await call('POST', `/api/admin/email-campaigns/${created.json.data.id}/queue`, 'tok-finance', {});
  assert.equal(queue.status, 503);
  const processed = await Campaigns.processQueue();
  assert.equal(processed.status, 'skipped-unconfigured');
  assert.equal(sentMail.length, 0);
});

test('test-send goes only to the requesting admin inbox with [TEST] subject', async () => {
  seedBase(); configureSmtp();
  const created = await call('POST', '/api/admin/email-campaigns', 'tok-support', DRAFT);
  const res = await call('POST', `/api/admin/email-campaigns/${created.json.data.id}/test-send`, 'tok-support', { to: 'victim@example.com' });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.sentTo, 'support@example.com');
  assert.equal(sentMail.length, 1);
  assert.equal(sentMail[0].to, 'support@example.com');
  assert.match(sentMail[0].subject, /^\[TEST\] /);
  assert.match(sentMail[0].text, /unsubscribe\?token=/);
  assert.ok(sentMail[0].headers['List-Unsubscribe']);
});

test('queue + process: eligible only, per-recipient unsubscribe, honest counts, audit', async () => {
  seedBase(); configureSmtp();
  await Consent.suppress('email', 'dara@example.com', { source: 'test' });
  process.env.EMAIL_CAMPAIGN_RATE_PER_MINUTE = '20';
  const created = await call('POST', '/api/admin/email-campaigns', 'tok-finance', DRAFT);
  const id = created.json.data.id;
  const queued = await call('POST', `/api/admin/email-campaigns/${id}/queue`, 'tok-finance', {});
  assert.equal(queued.json.data.recipients, 2);
  // Re-queue is refused (not a draft anymore): no double delivery path.
  assert.equal((await call('POST', `/api/admin/email-campaigns/${id}/queue`, 'tok-finance', {})).status, 409);

  const processed = await call('POST', `/api/admin/email-campaigns/${id}/process`, 'tok-finance', {});
  assert.equal(processed.json.data.sent, 2);
  assert.deepEqual(sentMail.map((m) => m.to).sort(), ['ada@example.com', 'bola@example.com']);
  // Each recipient gets their OWN unsubscribe token.
  const tokens = sentMail.map((m) => m.text.match(/token=([^\s]+)/)[1]);
  assert.notEqual(tokens[0], tokens[1]);
  // Rate pacing: one delay between the two sends at 20/minute.
  assert.deepEqual(sleeps, [3000]);

  const list = await call('GET', '/api/admin/email-campaigns', 'tok-finance');
  const campaign = list.json.data.campaigns.find((c) => c.id === id);
  assert.equal(campaign.status, 'completed');
  assert.deepEqual(campaign.counts, { queued: 0, sent: 2, failed: 0, skipped: 0 });

  const auditActions = [...db.store.entries()]
    .filter(([p]) => p.startsWith('adminAuditLog/')).map(([, d]) => d.action);
  assert.ok(auditActions.includes('email_campaign_create'));
  assert.ok(auditActions.includes('email_campaign_queue'));
  assert.ok(auditActions.includes('email_campaign_process'));
  delete process.env.EMAIL_CAMPAIGN_RATE_PER_MINUTE;
});

test('unsubscribe between queue and send wins: recipient skipped, never emailed', async () => {
  seedBase(); configureSmtp();
  const created = await call('POST', '/api/admin/email-campaigns', 'tok-finance', DRAFT);
  const id = created.json.data.id;
  await call('POST', `/api/admin/email-campaigns/${id}/queue`, 'tok-finance', {});
  // Ada unsubscribes after queueing (suppression + consent revocation).
  await Consent.setMarketingConsent('client1', { email: false }, { source: 'app', email: 'ada@example.com' });
  const processed = await Campaigns.processQueue({ campaignId: id });
  assert.equal(processed.sent, 2); // bola + dara (dara not suppressed in this seed)
  assert.equal(processed.skipped, 1);
  assert.ok(!sentMail.some((m) => m.to === 'ada@example.com'));
  const delivery = db.get(`emailCampaignDeliveries/${id}_client1`);
  assert.equal(delivery.status, 'skipped');
});

test('unsubscribe token from a sent email suppresses future campaigns', async () => {
  seedBase(); configureSmtp();
  const created = await call('POST', '/api/admin/email-campaigns', 'tok-finance', DRAFT);
  const id = created.json.data.id;
  await call('POST', `/api/admin/email-campaigns/${id}/queue`, 'tok-finance', {});
  await Campaigns.processQueue({ campaignId: id });
  const adaMail = sentMail.find((m) => m.to === 'ada@example.com');
  const token = decodeURIComponent(adaMail.text.match(/token=([^\s]+)/)[1]);
  const res = await call('POST', '/api/notifications/unsubscribe', null, { token });
  assert.equal(res.status, 200);
  assert.equal(await Consent.isSuppressed('email', 'ada@example.com'), true);
  const audience = await Campaigns.audiencePreview('clients');
  assert.equal(audience.eligible, 2); // bola + dara; ada now suppressed
});

test('transport failure marks delivery failed, others still send', async () => {
  seedBase(); configureSmtp();
  Mailer._setTransportForTests(async (mail) => {
    if (mail.to === 'ada@example.com') throw new Error('SMTP rejected');
    sentMail.push(mail);
    return { messageId: 'ok' };
  });
  const created = await call('POST', '/api/admin/email-campaigns', 'tok-finance', DRAFT);
  const id = created.json.data.id;
  await call('POST', `/api/admin/email-campaigns/${id}/queue`, 'tok-finance', {});
  const processed = await Campaigns.processQueue({ campaignId: id });
  assert.equal(processed.failed, 1);
  assert.equal(processed.sent, 2);
  assert.equal(db.get(`emailCampaignDeliveries/${id}_client1`).status, 'failed');
});

test('no unsubscribe secret: queue refuses even with SMTP configured', async () => {
  seedBase(); configureSmtp();
  delete process.env.UNSUBSCRIBE_SECRET;
  delete process.env.FILE_LINK_SECRET;
  const created = await call('POST', '/api/admin/email-campaigns', 'tok-finance', DRAFT);
  const queue = await call('POST', `/api/admin/email-campaigns/${created.json.data.id}/queue`, 'tok-finance', {});
  assert.equal(queue.status, 503);
  assert.equal(queue.json.code, 'UNSUBSCRIBE_NOT_CONFIGURED');
  assert.equal(sentMail.length, 0);
});
