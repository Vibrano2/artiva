process.env.NODE_ENV = 'test';
process.env.FRONTEND_URL = 'https://app.example';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const LanguageService = require('../src/services/language');
const NotificationService = require('../src/services/notifications');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-artisan': { uid: 'artisan1', phone_number: '+2348030000001' },
};

let db;
let server;
let base;
let fetchCalls;

function seedBase() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  NotificationService._resetForTests();
  fetchCalls = [];
  db.seed('users/client1', {
    uid: 'client1', role: 'client', first_name: 'Ada', phone: '08030000002', language: 'ha',
  });
  db.seed('users/artisan1', { uid: 'artisan1', role: 'artisan', phone: '+2348030000001', language: 'ha' });
  db.seed('artisanProfiles/artisan1', { uid: 'artisan1', trade: 'Plumbers' });
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Plumbing',
    budget: 10000, status: 'matched', escrowStatus: 'HELD',
  });
}

function inAppDocs() {
  return [...db.store.entries()]
    .filter(([path]) => path.startsWith('notifications/')).map(([, doc]) => doc);
}

before(async () => {
  seedBase();
  const app = express();
  app.use(express.json());
  app.use('/api/auth', require('../src/routes/auth'));
  app.use((err, req, res, _next) => res
    .status(err.status || 500)
    .json({ success: false, error: err.message, code: err.code }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('language preference: own-only PATCH validates and persists; /me returns it', async () => {
  seedBase();
  const patch = (token, language) => fetch(`${base}/api/auth/me/language`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ language }),
  });

  const ok = await patch('tok-artisan', 'yo');
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).data.language, 'yo');
  assert.equal(db.get('users/artisan1').language, 'yo');
  assert.equal(db.get('users/client1').language, 'ha', 'other user untouched');

  const bad = await patch('tok-artisan', 'fr');
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).code, 'INVALID_LANGUAGE');
  assert.equal(db.get('users/artisan1').language, 'yo', 'invalid value not stored');

  const unauth = await patch(null, 'ig');
  assert.equal(unauth.status, 401);

  const me = await fetch(`${base}/api/auth/me`, {
    headers: { Authorization: 'Bearer tok-artisan' },
  });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.language, 'yo');
});

test('localized in-app message for core events; English kept alongside', async () => {
  seedBase();
  delete process.env.WHATSAPP_ACCESS_TOKEN;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  const result = await NotificationService.notifyUser({
    uid: 'client1', event: 'payment_held_client', jobId: 'job1', amount: 10500,
    message: 'Payment held in escrow for your Plumbing job.',
  });
  assert.equal(result.status, 'skipped-unconfigured');
  const [doc] = inAppDocs();
  assert.equal(doc.message_language, 'ha');
  assert.match(doc.message, /ajiya mai tsaro/);
  assert.match(doc.message, /₦10,500/);
  assert.match(doc.message, /Plumbing/);
  assert.equal(doc.message_en, 'Payment held in escrow for your Plumbing job.');
});

test('events without a template fall back to the English message', async () => {
  seedBase();
  await NotificationService.notifyUser({
    uid: 'client1', event: 'chat_message', jobId: 'job1',
    message: 'You have a new message.',
  });
  const [doc] = inAppDocs();
  assert.equal(doc.message, 'You have a new message.');
  assert.equal(doc.message_language, 'en');
  assert.equal(doc.message_en, undefined);
});

test('WhatsApp template language only when owner marked it approved', async () => {
  seedBase();
  process.env.WHATSAPP_ACCESS_TOKEN = 'test-token-not-real';
  process.env.WHATSAPP_PHONE_NUMBER_ID = '1234567890';
  NotificationService._setFetchForTests(async (url, options) => {
    fetchCalls.push(JSON.parse(options.body));
    return {
      ok: true, status: 200,
      json: async () => ({ messages: [{ id: `wamid.${fetchCalls.length}` }] }),
    };
  });
  try {
    // Not approved for ha yet: default language is sent, never a guess.
    delete process.env.WHATSAPP_APPROVED_TEMPLATE_LANGUAGES;
    await NotificationService.notifyUser({
      uid: 'artisan1', event: 'job_matched', jobId: 'job1', amount: 10000,
      message: 'Matched.',
    });
    assert.equal(fetchCalls[0].template.language.code, 'en');

    // Owner confirms Meta approved the Hausa version: now ha is used.
    process.env.WHATSAPP_APPROVED_TEMPLATE_LANGUAGES = 'ha, yo';
    await NotificationService.notifyUser({
      uid: 'artisan1', event: 'job_accepted', jobId: 'job1',
      message: 'Accepted.',
    });
    assert.equal(fetchCalls[1].template.language.code, 'ha');
  } finally {
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_APPROVED_TEMPLATE_LANGUAGES;
    NotificationService._resetForTests();
  }
});

test('language service: normalization and template coverage', () => {
  assert.equal(LanguageService.normalizeLanguage('HA'), 'ha');
  assert.equal(LanguageService.normalizeLanguage('pcm'), 'pcm');
  assert.equal(LanguageService.normalizeLanguage('fr'), null);
  assert.equal(LanguageService.normalizeLanguage(null), null);
  for (const [event, templates] of Object.entries(LanguageService.MESSAGE_TEMPLATES)) {
    for (const code of ['ha', 'yo', 'ig', 'pcm']) {
      assert.ok(templates[code]?.length > 10, `${event}.${code} template present`);
    }
  }
  assert.equal(LanguageService.localizedMessage('chat_message', 'ha', {}), null);
  assert.equal(LanguageService.localizedMessage('job_matched', 'en', {}), null);
});
