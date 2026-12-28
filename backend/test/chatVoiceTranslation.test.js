process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
for (const key of [
  'TRANSLATION_PROVIDER', 'TRANSLATION_API_KEY', 'TRANSLATION_API_URL',
  'TRANSLATION_REGION', 'TRANSLATION_SUPPORTED_LANGUAGES',
  'TRANSLATION_RATE_LIMIT_PER_HOUR', 'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
]) delete process.env[key];

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('fs');
const path = require('path');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { ApiError } = require('../src/utils/errors');
const Translation = require('../src/services/translation');
const Safety = require('../src/services/safety');
const Notifications = require('../src/services/notifications');
const { UPLOAD_ROOT } = require('../src/middleware/upload');

const USERS = {
  'tok-admin': { uid: 'admin1', email: 'admin@example.com', admin: true, adminRoles: ['super_admin'] },
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-artisan': { uid: 'artisan1' },
  'tok-stranger': { uid: 'stranger1' },
};

let db; let server; let base;
const voiceDir = path.join(UPLOAD_ROOT, 'chat-voice');
const voiceFiles = () => (fs.existsSync(voiceDir) ? fs.readdirSync(voiceDir).sort() : []);
let preExistingVoiceFiles = [];

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  Notifications._resetForTests();
  Translation._resetForTests();
  for (const key of [
    'TRANSLATION_PROVIDER', 'TRANSLATION_API_KEY', 'TRANSLATION_API_URL',
    'TRANSLATION_SUPPORTED_LANGUAGES', 'TRANSLATION_RATE_LIMIT_PER_HOUR',
  ]) delete process.env[key];
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada', language: 'ha' });
  db.seed('users/artisan1', { uid: 'artisan1', role: 'artisan', first_name: 'Tunde', language: 'yo' });
  db.seed('users/stranger1', { uid: 'stranger1', role: 'client', first_name: 'Eve' });
  db.seed('users/admin1', { uid: 'admin1', role: 'admin', first_name: 'Admin' });
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Plumbing',
    status: 'matched', escrowStatus: 'HELD', createdAt: new Date(),
  });
}

before(async () => {
  preExistingVoiceFiles = voiceFiles();
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/chat', require('../src/routes/chat'));
  app.use('/api/safety', require('../src/routes/safety'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code,
  }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  for (const file of voiceFiles()) {
    if (!preExistingVoiceFiles.includes(file)) {
      try { fs.unlinkSync(path.join(voiceDir, file)); } catch { /* gone */ }
    }
  }
});

async function call(method, pathName, token, body) {
  const res = await fetch(`${base}${pathName}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64, 7)]);
const OGG = Buffer.concat([Buffer.from('OggS', 'latin1'), Buffer.alloc(64, 3)]);
const M4A = Buffer.concat([
  Buffer.from([0, 0, 0, 24]), Buffer.from('ftypM4A ', 'latin1'), Buffer.alloc(64, 5),
]);

async function uploadVoice(token, {
  bytes = WEBM, type = 'audio/webm', name = 'note.webm',
  duration = '12.34', language = 'en', jobId = 'job1',
} = {}) {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  if (duration !== null) form.append('duration_seconds', String(duration));
  if (language !== null) form.append('language', language);
  const res = await fetch(`${base}/api/chat/job/${jobId}/voice`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function sendText(token, content, language) {
  const res = await call('POST', '/api/chat/job/job1', token, { content, language });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  return res.json.data.message;
}

function mockProvider(overrides = {}) {
  const calls = [];
  Translation._setProviderForTests({
    name: 'mock',
    supportedLanguages: ['en', 'ha', 'yo', 'ig'],
    translate: async (input) => {
      calls.push(input);
      return {
        text: `[${input.targetLanguage}] ${input.text}`,
        detectedSourceLanguage: input.sourceLanguage ? null : 'yo',
      };
    },
    ...overrides,
  });
  return calls;
}

test('voice note: webm/ogg/m4a upload, message type + duration, signed URL, list + notify', async () => {
  seed();
  db.seed('jobs/job1', {
    ...db.get('jobs/job1'), noResponseDeadline: new Date(Date.now() + 3600e3),
  });
  const beforeFiles = voiceFiles();
  const res = await uploadVoice('tok-artisan');
  assert.equal(res.status, 201, JSON.stringify(res.json));
  const msg = res.json.data.message;
  assert.equal(msg.type, 'voice');
  assert.equal(msg.content, '');
  assert.equal(msg.voice.duration_seconds, 12.3);
  assert.equal(msg.voice.mime_type, 'audio/webm');
  assert.equal(msg.voice.size_bytes, WEBM.length);
  assert.match(msg.voice.url, /^\/api\/chat\/job\/job1\/messages\/.+\/voice\?exp=\d+&iat=\d+&sig=[a-f0-9]+$/);
  assert.equal(voiceFiles().length, beforeFiles.length + 1);
  // Artisan first contact clears the no-response deadline, like text.
  assert.equal(db.get('jobs/job1').noResponseDeadline, undefined);
  const stored = db.get(`jobs/job1/messages/${msg.id}`);
  assert.match(stored.voice.path, /^uploads\/chat-voice\/[a-f0-9]+\.webm$/);
  assert.equal(stored.language, 'en');

  const ogg = await uploadVoice('tok-client', { bytes: OGG, type: 'audio/ogg', name: 'n.ogg', duration: 3 });
  assert.equal(ogg.status, 201);
  assert.equal(ogg.json.data.message.voice.mime_type, 'audio/ogg');
  const m4a = await uploadVoice('tok-client', { bytes: M4A, type: 'audio/mp4', name: 'n.m4a', duration: 120 });
  assert.equal(m4a.status, 201);
  assert.match(db.get(`jobs/job1/messages/${m4a.json.data.message.id}`).voice.path, /\.m4a$/);
  // Codec parameters in the declared type are accepted and normalized.
  const codecs = await uploadVoice('tok-client', { type: 'audio/webm;codecs=opus' });
  assert.equal(codecs.status, 201, JSON.stringify(codecs.json));

  const list = await call('GET', '/api/chat/job/job1', 'tok-client');
  assert.equal(list.json.data.messages.filter((m) => m.type === 'voice').length, 4);
  const notes = [...db.store.values()].filter((v) => v.type === 'chat_message');
  assert.ok(notes.some((n) => /voice note/i.test(n.message || '')));
});

test('voice validation: mime allowlist, container sniff, duration cap, 5MB cap, no orphans', async () => {
  seed();
  const beforeFiles = voiceFiles();

  let res = await uploadVoice('tok-client', { bytes: Buffer.from('hello'), type: 'text/plain', name: 'x.txt' });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'INVALID_FILE_TYPE');

  res = await uploadVoice('tok-client', { type: 'audio/mpeg', name: 'x.mp3' });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'INVALID_FILE_TYPE');

  // Declared webm but the bytes are not a webm container.
  res = await uploadVoice('tok-client', { bytes: Buffer.from('not audio at all........') });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'INVALID_FILE_CONTENT');

  res = await uploadVoice('tok-client', { duration: 121 });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'INVALID_DURATION');
  res = await uploadVoice('tok-client', { duration: 0 });
  assert.equal(res.status, 400);
  res = await uploadVoice('tok-client', { duration: null });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'INVALID_DURATION');

  const big = Buffer.concat([WEBM, Buffer.alloc(5 * 1024 * 1024, 1)]);
  res = await uploadVoice('tok-client', { bytes: big });
  assert.equal(res.status, 413);
  assert.equal(res.json.code, 'FILE_TOO_LARGE');

  assert.deepEqual(voiceFiles(), beforeFiles, 'rejected uploads leave no files');
  const list = await call('GET', '/api/chat/job/job1', 'tok-client');
  assert.equal(list.json.data.messages.length, 0);
});

test('voice access is participant-only: signed link or auth, stranger 403, anon 401', async () => {
  seed();
  const up = await uploadVoice('tok-client');
  const msg = up.json.data.message;

  // Signed URL works without an auth header (audio element).
  let res = await fetch(`${base}${msg.voice.url}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'audio/webm');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), WEBM);

  // Participant auth without a signature works too.
  res = await fetch(`${base}/api/chat/job/job1/messages/${msg.id}/voice`, {
    headers: { Authorization: 'Bearer tok-artisan' },
  });
  assert.equal(res.status, 200);
  await res.arrayBuffer();

  // Stranger auth -> 403; no auth -> 401; tampered signature -> 401.
  res = await fetch(`${base}/api/chat/job/job1/messages/${msg.id}/voice`, {
    headers: { Authorization: 'Bearer tok-stranger' },
  });
  assert.equal(res.status, 403);
  res = await fetch(`${base}/api/chat/job/job1/messages/${msg.id}/voice`);
  assert.equal(res.status, 401);
  res = await fetch(`${base}${msg.voice.url.replace(/sig=[a-f0-9]+/, 'sig=deadbeef')}`);
  assert.equal(res.status, 401);

  // Stranger cannot list, send voice/text, translate, or read preferences.
  assert.equal((await call('GET', '/api/chat/job/job1', 'tok-stranger')).status, 403);
  assert.equal((await uploadVoice('tok-stranger')).status, 403);
  assert.equal((await call('POST', '/api/chat/job/job1', 'tok-stranger', { content: 'hi' })).status, 403);
  assert.equal((await call('POST', `/api/chat/job/job1/messages/${msg.id}/translate`,
    'tok-stranger', { target_language: 'ha' })).status, 403);
  assert.equal((await call('GET', '/api/chat/job/job1/preferences', 'tok-stranger')).status, 403);
});

test('delete own message: tombstone, audio file removed, other participant 403, idempotent', async () => {
  seed();
  const up = await uploadVoice('tok-client');
  const voice = up.json.data.message;
  const text = await sendText('tok-client', 'Please come at 9', 'en');
  const storedPath = db.get(`jobs/job1/messages/${voice.id}`).voice.path;
  const absPath = path.join(UPLOAD_ROOT, '..', storedPath);
  assert.ok(fs.existsSync(absPath));

  // Counterparty and stranger cannot delete someone else's message.
  assert.equal((await call('DELETE', `/api/chat/job/job1/messages/${voice.id}`, 'tok-artisan')).status, 403);
  assert.equal((await call('DELETE', `/api/chat/job/job1/messages/${voice.id}`, 'tok-stranger')).status, 403);
  assert.ok(fs.existsSync(absPath));

  const del = await call('DELETE', `/api/chat/job/job1/messages/${voice.id}`, 'tok-client');
  assert.equal(del.status, 200);
  assert.equal(del.json.data.message.deleted, true);
  assert.equal(del.json.data.message.voice.url, null);
  assert.equal(del.json.data.message.voice.duration_seconds, 12.3, 'metadata kept for evidence');
  assert.ok(!fs.existsSync(absPath), 'audio file removed on delete');
  assert.equal(db.get(`jobs/job1/messages/${voice.id}`).voice.path, undefined);

  const serve = await fetch(`${base}${voice.voice.url}`);
  assert.equal(serve.status, 404, 'even a previously signed link dies with the message');

  const again = await call('DELETE', `/api/chat/job/job1/messages/${voice.id}`, 'tok-client');
  assert.equal(again.status, 200);
  assert.equal(again.json.data.already_deleted, true);

  const delText = await call('DELETE', `/api/chat/job/job1/messages/${text.id}`, 'tok-client');
  assert.equal(delText.status, 200);
  const list = await call('GET', '/api/chat/job/job1', 'tok-artisan');
  const tombstones = list.json.data.messages.filter((m) => m.deleted);
  assert.equal(tombstones.length, 2);
  assert.ok(tombstones.every((m) => m.content === '' && m.text === ''));
});

test('blocked pair cannot start a chat with a voice note; existing chat unaffected', async () => {
  seed();
  db.seed('userBlocks/client1_artisan1', { blockerId: 'client1', blockedId: 'artisan1' });
  const res = await uploadVoice('tok-artisan');
  assert.equal(res.status, 403);
  assert.equal(res.json.code, 'BLOCKED');

  await sendText('tok-client', 'Existing conversation', 'en').catch(() => null);
  // Seed an existing message directly (send above is also blocked-new).
  db.seed('jobs/job1/messages/m0', {
    jobId: 'job1', senderUid: 'client1', senderRole: 'client', type: 'text',
    content: 'hi', text: 'hi', sentAt: new Date(), createdAt: new Date(),
  });
  const ok = await uploadVoice('tok-artisan');
  assert.equal(ok.status, 201);
});

test('translation unconfigured: honest 503, no fake output, original untouched', async () => {
  seed();
  const msg = await sendText('tok-artisan', 'Ina zuwa gobe', 'ha');

  const status = await call('GET', '/api/chat/translation/status', 'tok-client');
  assert.equal(status.json.data.translation.configured, false);
  assert.equal(status.json.data.translation.provider, null);
  assert.deepEqual(status.json.data.translation.supported_languages, []);

  const res = await call('POST', `/api/chat/job/job1/messages/${msg.id}/translate`,
    'tok-client', { target_language: 'en' });
  assert.equal(res.status, 503);
  assert.equal(res.json.code, 'TRANSLATION_UNAVAILABLE');
  assert.match(res.json.error, /unavailable/i);
  const stored = db.get(`jobs/job1/messages/${msg.id}`);
  assert.equal(stored.content, 'Ina zuwa gobe');
  assert.equal(stored.translations, undefined, 'nothing fabricated or cached');

  // Provider named but key missing (or unknown provider) is still off.
  process.env.TRANSLATION_PROVIDER = 'google';
  assert.equal(Translation.translationStatus().configured, false);
  process.env.TRANSLATION_PROVIDER = 'not-a-provider';
  process.env.TRANSLATION_API_KEY = 'whatever';
  assert.equal(Translation.translationStatus().configured, false);
  delete process.env.TRANSLATION_PROVIDER;
  delete process.env.TRANSLATION_API_KEY;

  // Auto-translate preference persists, but listing fabricates nothing.
  const pref = await call('PUT', '/api/chat/job/job1/preferences', 'tok-client',
    { auto_translate_enabled: true, target_language: 'en' });
  assert.equal(pref.status, 200);
  assert.equal(pref.json.data.preference.translation.configured, false);
  const list = await call('GET', '/api/chat/job/job1', 'tok-client');
  assert.deepEqual(list.json.data.messages[0].translations, {});
  assert.equal(list.json.data.messages[0].content, 'Ina zuwa gobe');
});

test('mocked provider: translate + cache + original preserved + unsupported/invalid guards', async () => {
  seed();
  const calls = mockProvider();
  const msg = await sendText('tok-artisan', 'I will come tomorrow', 'en');
  assert.equal(db.get(`jobs/job1/messages/${msg.id}`).language, 'en');

  const res = await call('POST', `/api/chat/job/job1/messages/${msg.id}/translate`,
    'tok-client', { target_language: 'ha' });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const tr = res.json.data.translation;
  assert.equal(tr.text, '[ha] I will come tomorrow');
  assert.equal(tr.original_text, 'I will come tomorrow');
  assert.equal(tr.provider, 'mock');
  assert.equal(tr.source_language, 'en', 'sender-declared language passed through');
  assert.equal(tr.cached, false);
  assert.ok(tr.translated_at);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    text: 'I will come tomorrow', sourceLanguage: 'en', targetLanguage: 'ha',
  });

  const stored = db.get(`jobs/job1/messages/${msg.id}`);
  assert.equal(stored.content, 'I will come tomorrow', 'original never overwritten');
  assert.equal(stored.translations.ha.text, '[ha] I will come tomorrow');
  assert.equal(stored.translations.ha.provider, 'mock');
  assert.ok(stored.translations.ha.translatedAt);

  const again = await call('POST', `/api/chat/job/job1/messages/${msg.id}/translate`,
    'tok-artisan', { target_language: 'ha' });
  assert.equal(again.json.data.translation.cached, true);
  assert.equal(calls.length, 1, 'cache hit does not call the provider');

  const list = await call('GET', '/api/chat/job/job1', 'tok-client');
  assert.equal(list.json.data.messages[0].content, 'I will come tomorrow');
  assert.equal(list.json.data.messages[0].translations.ha.text, '[ha] I will come tomorrow');

  // pcm is a valid Artiva language but not declared by this provider.
  const pcm = await call('POST', `/api/chat/job/job1/messages/${msg.id}/translate`,
    'tok-client', { target_language: 'pcm' });
  assert.equal(pcm.status, 503);
  assert.equal(pcm.json.code, 'TRANSLATION_LANGUAGE_UNSUPPORTED');
  assert.equal(db.get(`jobs/job1/messages/${msg.id}`).translations.pcm, undefined);

  const bad = await call('POST', `/api/chat/job/job1/messages/${msg.id}/translate`,
    'tok-client', { target_language: 'fr' });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.code, 'INVALID_LANGUAGE');

  // Voice notes are never transcribed/translated.
  const voice = (await uploadVoice('tok-artisan')).json.data.message;
  const voiceTr = await call('POST', `/api/chat/job/job1/messages/${voice.id}/translate`,
    'tok-client', { target_language: 'ha' });
  assert.equal(voiceTr.status, 400);
  assert.equal(voiceTr.json.code, 'TRANSLATION_TEXT_ONLY');
});

test('language detection only via provider when sender declared none; same-language is identity', async () => {
  seed();
  const calls = mockProvider();
  const undeclared = await sendText('tok-artisan', 'Mo n bo lola');
  assert.equal(db.get(`jobs/job1/messages/${undeclared.id}`).language, null);
  const res = await call('POST', `/api/chat/job/job1/messages/${undeclared.id}/translate`,
    'tok-client', { target_language: 'en' });
  assert.equal(res.status, 200);
  assert.equal(calls[0].sourceLanguage, null, 'provider asked to detect');
  assert.equal(res.json.data.translation.detected_source_language, 'yo');
  assert.equal(res.json.data.translation.source_language, null);

  const hausa = await sendText('tok-artisan', 'Sannu', 'ha');
  const same = await call('POST', `/api/chat/job/job1/messages/${hausa.id}/translate`,
    'tok-client', { target_language: 'ha' });
  assert.equal(same.status, 200);
  assert.equal(same.json.data.translation.same_language, true);
  assert.equal(same.json.data.translation.text, 'Sannu');
  assert.equal(calls.length, 1, 'no provider call for same language');

  // Invalid declared language on send is stored as unknown, not claimed.
  const odd = await sendText('tok-artisan', 'Bonjour', 'fr');
  assert.equal(db.get(`jobs/job1/messages/${odd.id}`).language, null);
});

test('translation rate limit: uncached calls capped per user, cache still served', async () => {
  seed();
  process.env.TRANSLATION_RATE_LIMIT_PER_HOUR = '2';
  const calls = mockProvider();
  const msgs = [];
  for (let i = 0; i < 3; i++) msgs.push(await sendText('tok-artisan', `Message ${i}`, 'en'));

  assert.equal((await call('POST', `/api/chat/job/job1/messages/${msgs[0].id}/translate`,
    'tok-client', { target_language: 'ha' })).status, 200);
  assert.equal((await call('POST', `/api/chat/job/job1/messages/${msgs[1].id}/translate`,
    'tok-client', { target_language: 'ha' })).status, 200);
  const limited = await call('POST', `/api/chat/job/job1/messages/${msgs[2].id}/translate`,
    'tok-client', { target_language: 'ha' });
  assert.equal(limited.status, 429);
  assert.equal(limited.json.code, 'TRANSLATION_RATE_LIMITED');
  assert.equal(calls.length, 2);

  const cached = await call('POST', `/api/chat/job/job1/messages/${msgs[0].id}/translate`,
    'tok-client', { target_language: 'ha' });
  assert.equal(cached.status, 200);
  assert.equal(cached.json.data.translation.cached, true);
});

test('provider failure: 502, nothing cached, original intact', async () => {
  seed();
  mockProvider({
    translate: async () => {
      throw new ApiError(502, 'Translation provider returned an error.', 'TRANSLATION_PROVIDER_ERROR');
    },
  });
  const msg = await sendText('tok-artisan', 'Hello', 'en');
  const res = await call('POST', `/api/chat/job/job1/messages/${msg.id}/translate`,
    'tok-client', { target_language: 'ha' });
  assert.equal(res.status, 502);
  assert.equal(db.get(`jobs/job1/messages/${msg.id}`).translations, undefined);
  assert.equal(db.get(`jobs/job1/messages/${msg.id}`).content, 'Hello');
});

test('auto-translate preference: persisted per user+chat, incoming only, cached on re-list', async () => {
  seed();
  const calls = mockProvider();

  // Default target = profile language (client1: ha), auto off.
  let pref = await call('GET', '/api/chat/job/job1/preferences', 'tok-client');
  assert.equal(pref.json.data.preference.auto_translate_enabled, false);
  assert.equal(pref.json.data.preference.target_language, 'ha');
  assert.equal(pref.json.data.preference.translation.configured, true);
  assert.deepEqual(pref.json.data.preference.translation.supported_languages,
    ['en', 'ha', 'yo', 'ig']);

  const incoming = await sendText('tok-artisan', 'I am on my way', 'en');
  const own = await sendText('tok-client', 'Okay, waiting', 'en');
  let list = await call('GET', '/api/chat/job/job1', 'tok-client');
  assert.deepEqual(list.json.data.messages[0].translations, {}, 'auto off: nothing translated');
  assert.equal(calls.length, 0);

  pref = await call('PUT', '/api/chat/job/job1/preferences', 'tok-client',
    { auto_translate_enabled: true });
  assert.equal(pref.json.data.preference.auto_translate_enabled, true);
  assert.equal(pref.json.data.preference.target_language, 'ha');
  assert.equal(db.get('chatPreferences/job1_client1').autoTranslate, true);
  // The other participant's preference is untouched.
  const other = await call('GET', '/api/chat/job/job1/preferences', 'tok-artisan');
  assert.equal(other.json.data.preference.auto_translate_enabled, false);
  assert.equal(other.json.data.preference.target_language, 'yo');

  list = await call('GET', '/api/chat/job/job1', 'tok-client');
  const byId = Object.fromEntries(list.json.data.messages.map((m) => [m.id, m]));
  assert.equal(byId[incoming.id].translations.ha.text, '[ha] I am on my way');
  assert.equal(byId[incoming.id].content, 'I am on my way', 'original still present');
  assert.deepEqual(byId[own.id].translations, {}, 'own messages are not auto-translated');
  assert.equal(calls.length, 1);
  assert.equal(list.json.data.preference.auto_translate_enabled, true);

  list = await call('GET', '/api/chat/job/job1', 'tok-client');
  assert.equal(calls.length, 1, 're-list serves cache, no new provider calls');

  // Turning auto off stops translating new incoming messages.
  await call('PUT', '/api/chat/job/job1/preferences', 'tok-client',
    { auto_translate_enabled: false, target_language: 'ig' });
  const later = await sendText('tok-artisan', 'I have arrived', 'en');
  list = await call('GET', '/api/chat/job/job1', 'tok-client');
  const laterView = list.json.data.messages.find((m) => m.id === later.id);
  assert.deepEqual(laterView.translations, {});
  assert.equal(calls.length, 1);

  const badPref = await call('PUT', '/api/chat/job/job1/preferences', 'tok-client',
    { auto_translate_enabled: 'yes' });
  assert.equal(badPref.status, 400);
  const badLang = await call('PUT', '/api/chat/job/job1/preferences', 'tok-client',
    { target_language: 'fr' });
  assert.equal(badLang.status, 400);
});

test('report/block evidence: voice notes flagged metadata-only, no text or audio path copied', async () => {
  seed();
  const voice = (await uploadVoice('tok-artisan')).json.data.message;
  const text = await sendText('tok-artisan', 'Secret address talk', 'en');

  const report = await call('POST', '/api/safety/report', 'tok-client', {
    reported_id: 'artisan1', category: 'harassment',
    description: 'Abusive voice notes in chat, please review.',
    job_id: 'job1', message_ids: [voice.id, text.id],
  });
  assert.equal(report.status, 201, JSON.stringify(report.json));
  assert.equal(report.json.data.evidence_messages, 2);
  const stored = [...db.store.entries()]
    .find(([p]) => p.startsWith('safetyReports/'))[1];
  assert.equal(stored.evidenceMessages.length, 2);
  const voiceEvidence = stored.evidenceMessages.find((e) => e.messageId === voice.id);
  assert.equal(voiceEvidence.type, 'voice');
  assert.equal(voiceEvidence.isVoiceNote, true);
  assert.equal(voiceEvidence.voice.durationSeconds, 12.3);
  const serialized = JSON.stringify(stored.evidenceMessages);
  assert.ok(!serialized.includes('uploads/'), 'no audio path in evidence');
  assert.ok(!serialized.includes('Secret address'), 'no message text in evidence');

  const queue = await Safety.adminSafetyQueue();
  const adminReport = queue.reports.find((r) => r.id === report.json.data.id);
  assert.equal(adminReport.evidence_messages[0].is_voice_note, true);
  assert.equal(adminReport.evidence_messages[0].voice.mime_type, 'audio/webm');

  // Bogus message id / missing job are rejected, nothing stored.
  const bogus = await call('POST', '/api/safety/report', 'tok-client', {
    reported_id: 'artisan1', category: 'spam',
    description: 'Spam messages in this chat here.',
    job_id: 'job1', message_ids: ['nope'],
  });
  assert.equal(bogus.status, 400);
  assert.equal(bogus.json.code, 'EVIDENCE_MESSAGE_NOT_FOUND');
  const noJob = await call('POST', '/api/safety/report', 'tok-client', {
    reported_id: 'artisan1', category: 'spam',
    description: 'Spam messages in this chat here.',
    message_ids: [voice.id],
  });
  assert.equal(noJob.status, 400);

  const block = await call('POST', '/api/safety/block', 'tok-client', {
    user_id: 'artisan1', job_id: 'job1', message_ids: [voice.id],
  });
  assert.equal(block.status, 201, JSON.stringify(block.json));
  assert.equal(block.json.data.evidence_messages, 1);
  const blockDoc = db.get('userBlocks/client1_artisan1');
  assert.equal(blockDoc.evidenceMessages[0].isVoiceNote, true);
  assert.ok(!JSON.stringify(blockDoc).includes('uploads/'));
});
