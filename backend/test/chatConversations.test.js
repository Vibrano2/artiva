process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const Notifications = require('../src/services/notifications');

const USERS = {
  'tok-admin': { uid: 'admin1', email: 'admin@example.com', admin: true, adminRoles: ['super_admin'] },
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-artisan': { uid: 'artisan1' },
  'tok-demo': { uid: 'demo1' },
  'tok-stranger': { uid: 'stranger1' },
};

let db; let server; let base;
const at = (minsAgo) => new Date(Date.now() - minsAgo * 60000);

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  Notifications._resetForTests();
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada' });
  db.seed('users/artisan1', { uid: 'artisan1', role: 'artisan', first_name: 'Tunde' });
  db.seed('artisanProfiles/artisan1', {
    name: 'Tunde Bello', trade: 'Plumbing', isVerified: true,
    phone: '+2348000000000', nin: '12345678901',
  });
  db.seed('artisanProfiles/demo1', {
    name: 'Demo Artisan: Plumber', trade: 'Plumbing', isDemo: true, isVerified: false,
  });
  // Legacy job: no chatSummary, messages only (backfill path).
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Plumbing',
    title: 'Fix kitchen leak', status: 'matched', createdAt: at(500), updatedAt: at(500),
  });
  db.seed('jobs/job1/messages/m1', {
    jobId: 'job1', senderUid: 'client1', senderRole: 'client', type: 'text',
    content: 'Hello, the sink is leaking', text: 'Hello, the sink is leaking',
    read: true, sentAt: at(120), createdAt: at(120),
  });
  db.seed('jobs/job1/messages/m2', {
    jobId: 'job1', senderUid: 'artisan1', senderRole: 'artisan', type: 'voice',
    content: '', text: '', read: false,
    voice: { path: 'uploads/chat-voice/x.webm', durationSeconds: 12, mimeType: 'audio/webm' },
    sentAt: at(60), createdAt: at(60),
  });
  db.seed('jobs/job1/messages/m3', {
    jobId: 'job1', senderUid: 'artisan1', senderRole: 'artisan', type: 'text',
    content: 'I can come tomorrow', text: 'I can come tomorrow',
    read: false, sentAt: at(30), createdAt: at(30),
  });
  // DEMO job, most recent, last message deleted.
  db.seed('jobs/job2', {
    clientId: 'client1', artisanId: 'demo1', trade: 'Plumbing', demoArtisan: true,
    title: 'Demo job', status: 'matched', createdAt: at(400), updatedAt: at(400),
  });
  db.seed('jobs/job2/messages/d1', {
    jobId: 'job2', senderUid: 'demo1', senderRole: 'artisan', type: 'text',
    content: '', text: '', read: false, deleted: true, deletedAt: at(10),
    sentAt: at(10), createdAt: at(10),
  });
  // Unmatched job: no artisan, must not appear.
  db.seed('jobs/job3', {
    clientId: 'client1', artisanId: null, trade: 'Painting',
    title: 'Open job', status: 'open', createdAt: at(5), updatedAt: at(5),
  });
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/chat', require('../src/routes/chat'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code,
  }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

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

test('conversations: auth required, stranger sees empty inbox', async () => {
  assert.equal((await call('GET', '/api/chat/conversations')).status, 401);
  const stranger = await call('GET', '/api/chat/conversations', 'tok-stranger');
  assert.equal(stranger.status, 200);
  assert.equal(stranger.json.data.conversations.length, 0);
  assert.equal(stranger.json.data.total_unread, 0);
});

test('conversations: rows, preview voice/deleted, DEMO, unread, privacy, sort', async () => {
  const res = await call('GET', '/api/chat/conversations', 'tok-client');
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const rows = res.json.data.conversations;
  assert.equal(rows.length, 2); // unmatched job3 excluded
  assert.equal(rows[0].job_id, 'job2'); // most recent first
  assert.equal(rows[0].job.is_demo, true);
  assert.equal(rows[0].counterpart.is_demo, true);
  assert.equal(rows[0].last_message.preview, 'Message deleted');
  assert.equal(rows[0].unread_count, 0); // deleted-before-read not unread
  assert.equal(rows[1].job_id, 'job1');
  assert.equal(rows[1].counterpart.name, 'Tunde Bello');
  assert.equal(rows[1].counterpart.trade, 'Plumbing');
  assert.equal(rows[1].last_message.preview, 'I can come tomorrow');
  assert.equal(rows[1].last_message.sender_role, 'artisan');
  assert.equal(rows[1].unread_count, 2);
  assert.equal(res.json.data.total_unread, 2);
  const raw = JSON.stringify(res.json);
  assert.ok(!raw.includes('+2348000000000'), 'phone must not leak');
  assert.ok(!raw.includes('12345678901'), 'NIN must not leak');
  // Legacy summary was backfilled onto the job doc.
  assert.equal(db.get('jobs/job1').chatSummary.unreadClient, 2);
  assert.equal(db.get('jobs/job1').chatSummary.lastPreview, 'I can come tomorrow');
});

test('conversations: artisan side gets role label for client, own unread', async () => {
  const res = await call('GET', '/api/chat/conversations', 'tok-artisan');
  const rows = res.json.data.conversations;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].counterpart.role, 'client');
  assert.equal(rows[0].counterpart.name, null); // never invented/exposed
  assert.equal(rows[0].unread_count, 0); // m1 already read
});

test('conversations: pagination cap and has_more', async () => {
  const page1 = await call('GET', '/api/chat/conversations?limit=1&offset=0', 'tok-client');
  assert.equal(page1.json.data.conversations.length, 1);
  assert.equal(page1.json.data.has_more, true);
  assert.equal(page1.json.data.total_unread, 2); // total is pre-pagination
  const page2 = await call('GET', '/api/chat/conversations?limit=1&offset=1', 'tok-client');
  assert.equal(page2.json.data.conversations[0].job_id, 'job1');
  assert.equal(page2.json.data.has_more, false);
  const capped = await call('GET', '/api/chat/conversations?limit=999', 'tok-client');
  assert.equal(capped.json.data.limit, 50);
});

test('mark-read: participant only, only counterpart, idempotent, receipts real', async () => {
  assert.equal((await call('POST', '/api/chat/job/job1/read', 'tok-stranger', {})).status, 403);
  assert.equal((await call('POST', '/api/chat/job/job1/read', 'tok-admin', {})).status, 403);
  assert.equal((await call('POST', '/api/chat/job/nope/read', 'tok-client', {})).status, 404);

  const first = await call('POST', '/api/chat/job/job1/read', 'tok-client', {});
  assert.equal(first.status, 200);
  assert.equal(first.json.data.marked_read, 2);
  assert.equal(first.json.data.unread_count, 0);
  assert.equal(db.get('jobs/job1/messages/m2').read, true);
  assert.ok(db.get('jobs/job1/messages/m2').readAt instanceof Date);
  assert.equal(db.get('jobs/job1').chatSummary.unreadClient, 0);

  const again = await call('POST', '/api/chat/job/job1/read', 'tok-client', {});
  assert.equal(again.json.data.marked_read, 0); // idempotent

  // Artisan now sees real Read receipts on own messages.
  const list = await call('GET', '/api/chat/job/job1', 'tok-artisan');
  const mine = list.json.data.messages.filter((m) => m.sender_uid === 'artisan1');
  assert.ok(mine.every((m) => m.read === true && m.read_at));

  const inbox = await call('GET', '/api/chat/conversations', 'tok-client');
  assert.equal(inbox.json.data.total_unread, 0);
});

test('send maintains summary unread for recipient only', async () => {
  const sent = await call('POST', '/api/chat/job/job1', 'tok-artisan', { content: 'On my way now' });
  assert.equal(sent.status, 201);
  const summary = db.get('jobs/job1').chatSummary;
  assert.equal(summary.unreadClient, 1);
  assert.equal(summary.unreadArtisan, 0);
  assert.equal(summary.lastPreview, 'On my way now');
  const inbox = await call('GET', '/api/chat/conversations', 'tok-client');
  assert.equal(inbox.json.data.conversations.find((c) => c.job_id === 'job1').unread_count, 1);
});

test('typing heartbeat: participant only, fresh shows, stale expires', async () => {
  assert.equal((await call('POST', '/api/chat/job/job1/typing', 'tok-stranger', { typing: true })).status, 403);
  const set = await call('POST', '/api/chat/job/job1/typing', 'tok-artisan', { typing: true });
  assert.equal(set.status, 200);
  const list = await call('GET', '/api/chat/job/job1', 'tok-client');
  assert.equal(list.json.data.counterpart_typing, true);
  const inbox = await call('GET', '/api/chat/conversations', 'tok-client');
  assert.equal(inbox.json.data.conversations.find((c) => c.job_id === 'job1').counterpart_typing, true);

  // Age the heartbeat past the TTL: no longer typing, nothing faked.
  db.seed('jobs/job1/chatPresence/artisan1', {
    typing: true, typingAt: new Date(Date.now() - 60000), uid: 'artisan1',
  });
  const stale = await call('GET', '/api/chat/job/job1', 'tok-client');
  assert.equal(stale.json.data.counterpart_typing, false);
});

test('conversations: voice last message preview', async () => {
  db.seed('jobs/job4', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Plumbing',
    title: 'Voice job', status: 'matched', createdAt: at(20), updatedAt: at(20),
  });
  db.seed('jobs/job4/messages/v1', {
    jobId: 'job4', senderUid: 'artisan1', senderRole: 'artisan', type: 'voice',
    content: '', text: '', read: false,
    voice: { path: 'uploads/chat-voice/y.webm', durationSeconds: 65, mimeType: 'audio/webm' },
    sentAt: at(1), createdAt: at(1),
  });
  const inbox = await call('GET', '/api/chat/conversations', 'tok-client');
  const row = inbox.json.data.conversations.find((c) => c.job_id === 'job4');
  assert.equal(row.last_message.type, 'voice');
  assert.equal(row.last_message.preview, 'Voice note · 1:05');
  assert.equal(row.unread_count, 1);
});
