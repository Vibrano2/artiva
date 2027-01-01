process.env.NODE_ENV = 'test';
process.env.ADMIN_UID = 'admin1';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('fs');
const path = require('path');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { UPLOAD_ROOT } = require('../src/middleware/upload');

const USERS = {
  'tok-client': { uid: 'client1', phone_number: '+2348000000001' },
  'tok-client2': { uid: 'client2' },
  'tok-a1': { uid: 'a1' },
  'tok-free': { uid: 'free1', phone_number: '+2348000000009' },
};
let db; let server; let base;
function jpegWithExif() {
  const payload = Buffer.from('Exif\0\0GPSDATA', 'latin1');
  const seg = Buffer.alloc(4 + payload.length);
  seg[0] = 0xff; seg[1] = 0xe1; seg.writeUInt16BE(payload.length + 2, 2); payload.copy(seg, 4);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), seg, Buffer.from([0xff, 0xd9])]);
}
function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada' });
  db.seed('users/client2', { uid: 'client2', role: 'client', first_name: 'Grace' });
  db.seed('users/free1', { uid: 'free1', role: 'client', first_name: 'Free' });
  db.seed('users/a1', { uid: 'a1', role: 'artisan', first_name: 'A1' });
  db.seed('artisanProfiles/a1', {
    uid: 'a1', name: 'A1 Artisan', trade: 'Plumbers', isVerified: true, verified: true,
    is_available: true, available: true, location: { city: 'Abuja', area: 'Life Camp' },
  });
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'a1', trade: 'Plumbers', title: 'Fix leak',
    status: 'in_progress', escrowStatus: 'HELD', budget: 10000, createdAt: new Date(),
  });
  db.seed('payments/pay1', {
    jobId: 'job1', clientId: 'client1', artisanId: 'a1', reference: 'ref1',
    status: 'paid', escrowStatus: 'HELD', totalPaidKobo: 1_060_000, createdAt: new Date(),
  });
  db.seed('notifications/n1', {
    userId: 'client1', recipient_uid: 'client1', type: 'quote_received',
    message: 'New quote on Fix leak', jobId: 'job1', read: false, createdAt: new Date(),
  });
  db.seed('notifications/n2', {
    userId: 'client2', recipient_uid: 'client2', type: 'update',
    message: 'Not yours', read: false, createdAt: new Date(),
  });
  db.seed('ratings/r1', {
    artisanId: 'a1', clientId: 'client1', jobId: 'job1', score: 5,
    review: 'Great work, fixed the leak fast.', createdAt: new Date(),
  });
}
before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/chat', require('../src/routes/chat'));
  app.use('/api/notifications', require('../src/routes/notifications'));
  app.use('/api/artisans', require('../src/routes/artisans'));
  app.use('/api/auth', require('../src/routes/auth'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code, details: err.details || undefined,
  }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(method, p, token, body) {
  const res = await fetch(`${base}${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
async function upload(p, token, bytes, name, type, fields = {}) {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  const res = await fetch(`${base}${p}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

test('chat attachment: participant only, EXIF stripped, shared media, stranger blocked, delete removes file', async () => {
  seed();
  assert.equal((await upload('/api/chat/job/job1/attachment', 'tok-client2',
    jpegWithExif(), 'p.jpg', 'image/jpeg')).status, 403);
  const up = await upload('/api/chat/job/job1/attachment', 'tok-client',
    jpegWithExif(), 'leak.jpg', 'image/jpeg', { caption: 'The leak' });
  assert.equal(up.status, 201, JSON.stringify(up.json));
  assert.equal(up.json.data.message.type, 'attachment');
  assert.equal(up.json.data.message.attachment.kind, 'photo');
  assert.equal(JSON.stringify(up.json).includes('uploads/'), false, 'no stored path leaks');
  const stored = db.get('jobs/job1/messages/' + up.json.data.message.id).attachment.path;
  const bytes = fs.readFileSync(path.join(UPLOAD_ROOT, 'chat-attachments', path.basename(stored)));
  assert.equal(bytes.includes(Buffer.from('Exif')), false, 'EXIF stripped');
  const shared = await call('GET', '/api/chat/job/job1/shared-media', 'tok-a1');
  assert.equal(shared.json.count, 1);
  assert.equal((await call('GET', '/api/chat/job/job1/shared-media', 'tok-client2')).status, 403);
  const img = await fetch(`${base}${shared.json.data.media[0].attachment.url}`);
  assert.equal(img.status, 200);
  const del = await call('DELETE', `/api/chat/job/job1/messages/${up.json.data.message.id}`, 'tok-client');
  assert.equal(del.status, 200);
  assert.equal(fs.existsSync(path.join(UPLOAD_ROOT, 'chat-attachments', path.basename(stored))), false);
  const shared2 = await call('GET', '/api/chat/job/job1/shared-media', 'tok-a1');
  assert.equal(shared2.json.count, 0);
});

test('notifications: own list/detail/read only, category preferences', async () => {
  seed();
  const list = await call('GET', '/api/notifications/inbox', 'tok-client');
  assert.equal(list.json.data.unread_count, 1);
  assert.equal(list.json.data.notifications[0].id, 'n1');
  assert.equal((await call('GET', '/api/notifications/inbox/n2', 'tok-client')).status, 404);
  const detail = await call('GET', '/api/notifications/inbox/n1', 'tok-client');
  assert.equal(detail.json.data.notification.job_id, 'job1');
  const read = await call('POST', '/api/notifications/inbox/n1/read', 'tok-client', {});
  assert.equal(read.json.data.notification.read, true);
  const prefs = await call('GET', '/api/notifications/preferences', 'tok-client');
  assert.equal(prefs.json.data.categories.payments, true);
  const set = await call('PATCH', '/api/notifications/preferences/categories', 'tok-client',
    { categories: { payments: false, bogus: true } });
  assert.equal(set.json.data.categories.payments, false);
  assert.equal(set.json.data.categories.messages, true);
  assert.equal((await call('PATCH', '/api/notifications/preferences/categories', 'tok-client',
    { categories: {} })).status, 400);
});

test('review detail public, report queues once, own review blocked', async () => {
  seed();
  const detail = await call('GET', '/api/artisans/a1/reviews/r1');
  assert.equal(detail.status, 200, JSON.stringify(detail.json));
  assert.equal(detail.json.data.review.rating, 5);
  assert.equal((await call('GET', '/api/artisans/a1/reviews/nope')).status, 404);
  assert.equal((await call('POST', '/api/artisans/a1/reviews/r1/report', 'tok-client',
    { description: 'This is my own review, should block.' })).status, 400);
  const rep = await call('POST', '/api/artisans/a1/reviews/r1/report', 'tok-a1',
    { description: 'This review mentions the wrong job entirely.' });
  assert.equal(rep.status, 201, JSON.stringify(rep.json));
  const dupe = await call('POST', '/api/artisans/a1/reviews/r1/report', 'tok-a1',
    { description: 'Reporting the same review again here.' });
  assert.equal(dupe.json.data.duplicate, true);
});

test('privacy/security settings and delete-account fail-closed with grace + cancel', async () => {
  seed();
  const priv = await call('GET', '/api/auth/me/privacy', 'tok-client');
  assert.equal(priv.json.data.privacy.contact_details_public, false);
  const set = await call('PATCH', '/api/auth/me/privacy', 'tok-client', { marketing_messages: true });
  assert.equal(set.json.data.privacy.marketing_messages, true);
  const sec = await call('GET', '/api/auth/me/security', 'tok-client');
  assert.equal(sec.json.data.security.sign_in_method, 'phone_otp');
  // Active job + held funds block deletion.
  const blocked = await call('POST', '/api/auth/me/delete-request', 'tok-client', { confirm: 'DELETE' });
  assert.equal(blocked.status, 409, JSON.stringify(blocked.json));
  const codes = blocked.json.details.blockers.map((b) => b.code);
  assert.ok(codes.includes('ACTIVE_JOBS') && codes.includes('HELD_FUNDS'));
  assert.equal((await call('POST', '/api/auth/me/delete-request', 'tok-free', {})).status, 400);
  const ok = await call('POST', '/api/auth/me/delete-request', 'tok-free', { confirm: 'DELETE' });
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  assert.equal(ok.json.data.deletion.grace_days, 30);
  const again = await call('POST', '/api/auth/me/delete-request', 'tok-free', { confirm: 'DELETE' });
  assert.equal(again.json.data.deletion.already_requested, true);
  const cancel = await call('POST', '/api/auth/me/delete-request/cancel', 'tok-free', {});
  assert.equal(cancel.json.data.deletion.cancelled, true);
  const status = await call('GET', '/api/auth/me/delete-request', 'tok-free');
  assert.equal(status.json.data.deletion.can_request, true);
});
