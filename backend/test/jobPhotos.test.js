process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('fs');
const path = require('path');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const JobPhotos = require('../src/services/jobPhotos');
const { UPLOAD_ROOT } = require('../src/middleware/upload');

const USERS = {
  'tok-client': { uid: 'client1', phone_number: '+2348000000002' },
  'tok-client2': { uid: 'client2', phone_number: '+2348000000003' },
  'tok-client3': { uid: 'client3', phone_number: '+2348000000004' },
  'tok-artisan': { uid: 'artisan1', phone_number: '+2348000000001' },
  'tok-stranger': { uid: 'stranger1', phone_number: '+2348000000005' },
};

let db; let server; let base;

// Minimal JPEG: SOI, APP1 with EXIF payload, APP0 JFIF, EOI.
function jpegWithExif() {
  const exif = Buffer.from('Exif\0\0GPSDATA-SECRET', 'latin1');
  const app1 = Buffer.alloc(4 + exif.length);
  app1[0] = 0xff; app1[1] = 0xe1; app1.writeUInt16BE(exif.length + 2, 2); exif.copy(app1, 4);
  const jfif = Buffer.from('JFIF\0', 'latin1');
  const app0 = Buffer.alloc(4 + jfif.length);
  app0[0] = 0xff; app0[1] = 0xe0; app0.writeUInt16BE(jfif.length + 2, 2); jfif.copy(app0, 4);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app1, app0, Buffer.from([0xff, 0xd9])]);
}

function seedBase() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  db.seed('users/client1', { uid: 'client1', role: 'client' });
  db.seed('users/client2', { uid: 'client2', role: 'client' });
  db.seed('users/artisan1', { uid: 'artisan1', role: 'artisan' });
}

before(async () => {
  seedBase();
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use((err, req, res, _next) => res.status(err.status || 500)
    .json({ success: false, error: err.message, code: err.code }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  // Remove files this suite uploaded (gitignored runtime dir).
  const dir = path.join(UPLOAD_ROOT, 'job-photos');
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
  }
});

async function upload(token, bytes, type = 'image/jpeg', name = 'photo.jpg') {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  const res = await fetch(`${base}/api/jobs/photos`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function createJob(token, extra = {}) {
  const res = await fetch(`${base}/api/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      trade: 'Plumbers', title: 'Leaking pipe', description: 'Pipe leaks under the sink.',
      budget: 20000, location: { city: 'Abuja', area: 'Life Camp', address: '' },
      mode: 'match', ...extra,
    }),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

test('upload requires auth; spoofed content and oversize are rejected', async () => {
  seedBase();
  assert.equal((await upload(null, jpegWithExif())).status, 401);
  const spoof = await upload('tok-client', Buffer.from('not an image at all'), 'image/jpeg');
  assert.equal(spoof.status, 400);
  assert.equal(spoof.json.code, 'INVALID_FILE_CONTENT');
  const big = Buffer.concat([jpegWithExif(), Buffer.alloc(5 * 1024 * 1024)]);
  const over = await upload('tok-client', big);
  assert.equal(over.status, 413);
  assert.equal(over.json.code, 'FILE_TOO_LARGE');
});

test('happy path: upload, attach on create, signed + participant serving, EXIF stripped', async () => {
  seedBase();
  const up1 = await upload('tok-client', jpegWithExif());
  assert.equal(up1.status, 201, JSON.stringify(up1.json));
  assert.ok(up1.json.data.photo_id);
  assert.ok(up1.json.data.expires_at);
  assert.equal(JSON.stringify(up1.json).includes('uploads/'), false, 'no filesystem path leaks');
  const up2 = await upload('tok-client', jpegWithExif());
  assert.equal(up2.status, 201);

  const created = await createJob('tok-client', {
    photo_ids: [up1.json.data.photo_id, up2.json.data.photo_id],
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const job = created.json.data.job;
  assert.equal(job.photos.length, 2);
  assert.match(job.photos[0], /^\/api\/jobs\/.+\/photos\/0\?exp=/);
  assert.deepEqual(job.photo_ids, [up1.json.data.photo_id, up2.json.data.photo_id]);
  assert.equal(db.get(`uploads/${up1.json.data.photo_id}`).status, 'attached');
  assert.equal(db.get(`uploads/${up1.json.data.photo_id}`).jobId, job.id);

  // Signed link serves without auth, metadata stripped.
  const signed = await fetch(`${base}${job.photos[0]}`, { signal: AbortSignal.timeout(5000) });
  assert.equal(signed.status, 200);
  assert.match(signed.headers.get('content-type'), /image\/jpeg/);
  const bytes = Buffer.from(await signed.arrayBuffer());
  assert.equal(bytes.includes(Buffer.from('GPSDATA-SECRET')), false);
  assert.equal(bytes.includes(Buffer.from('JFIF')), true);

  // Owner Bearer works; stranger is refused; invited artisan may view.
  const owner = await fetch(`${base}/api/jobs/${job.id}/photos/1`, {
    headers: { Authorization: 'Bearer tok-client' }, signal: AbortSignal.timeout(5000),
  });
  assert.equal(owner.status, 200);
  const stranger = await fetch(`${base}/api/jobs/${job.id}/photos/0`, {
    headers: { Authorization: 'Bearer tok-stranger' }, signal: AbortSignal.timeout(5000),
  });
  assert.equal(stranger.status, 403);
  db.seed(`quoteInvites/${job.id}_artisan1`, {
    jobId: job.id, artisanId: 'artisan1', status: 'invited',
  });
  const invited = await fetch(`${base}/api/jobs/${job.id}/photos/0`, {
    headers: { Authorization: 'Bearer tok-artisan' }, signal: AbortSignal.timeout(5000),
  });
  assert.equal(invited.status, 200);
  const missing = await fetch(`${base}/api/jobs/${job.id}/photos/9`, {
    headers: { Authorization: 'Bearer tok-client' }, signal: AbortSignal.timeout(5000),
  });
  assert.equal(missing.status, 404);
});

test('foreign, expired, reused and too many photo ids are rejected, no job created', async () => {
  seedBase();
  const foreign = await upload('tok-client2', jpegWithExif());
  assert.equal(foreign.status, 201);
  const steal = await createJob('tok-client', { photo_ids: [foreign.json.data.photo_id] });
  assert.equal(steal.status, 403);
  assert.equal(steal.json.code, 'PHOTO_NOT_OWNED');

  db.seed('uploads/expired1', {
    path: 'uploads/job-photos/0123456789abcdef0123456789abcdef.jpg',
    uid: 'client1', kind: 'job-photo', status: 'pending',
    expiresAt: new Date(Date.now() - 1000),
  });
  const expired = await createJob('tok-client', { photo_ids: ['expired1'] });
  assert.equal(expired.status, 410);
  assert.equal(expired.json.code, 'PHOTO_EXPIRED');

  const unknown = await createJob('tok-client', { photo_ids: ['nope'] });
  assert.equal(unknown.status, 400);

  const tooMany = await createJob('tok-client', {
    photo_ids: Array.from({ length: 11 }, (_, i) => `p${i}`),
  });
  assert.equal(tooMany.status, 400);
  assert.equal(tooMany.json.code, 'TOO_MANY_PHOTOS');

  assert.equal([...db.store.keys()].filter((k) => k.startsWith('jobs/')).length, 0);

  // Reuse after attach: second create with the same id conflicts.
  const up = await upload('tok-client', jpegWithExif());
  const first = await createJob('tok-client', { photo_ids: [up.json.data.photo_id] });
  assert.equal(first.status, 201);
  const reuse = await createJob('tok-client', { photo_ids: [up.json.data.photo_id] });
  assert.equal(reuse.status, 409);
  assert.equal(reuse.json.code, 'PHOTO_ALREADY_ATTACHED');
});

test('PNG text chunks are stripped on upload', async () => {
  const dir = path.join(UPLOAD_ROOT, 'job-photos');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'abcdef0123456789abcdef0123456789.png');
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0); head.write(type, 4, 'latin1');
    return Buffer.concat([head, data, Buffer.alloc(4)]);
  };
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', Buffer.alloc(13)),
    chunk('tEXt', Buffer.from('GPS\0secret-location', 'latin1')),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(file, png);
  assert.equal(JobPhotos.stripImageMetadata(file), true);
  const out = fs.readFileSync(file);
  assert.equal(out.includes(Buffer.from('secret-location')), false);
  assert.equal(out.includes(Buffer.from('IHDR')), true);
});

test('upload rate limit: 30 per hour per user, then 429', async () => {
  seedBase();
  let last;
  for (let i = 0; i < 31; i += 1) {
    last = await upload('tok-client3', jpegWithExif());
    if (i < 30) assert.equal(last.status, 201, `upload ${i + 1}`);
  }
  assert.equal(last.status, 429);
  assert.equal(last.json.code, 'UPLOAD_RATE_LIMIT_EXCEEDED');
});
