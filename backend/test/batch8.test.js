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
const Quotes = require('../src/services/quotes');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-client2': { uid: 'client2' },
  'tok-a1': { uid: 'a1' },
  'tok-demo': { uid: 'demo1' },
  'tok-admin': { uid: 'admin1', email: 'admin@example.com', admin: true, adminRoles: ['super_admin'] },
};
let db; let server; let base;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
function jpegWithExif() {
  const payload = Buffer.from('Exif\0\0GPSDATA', 'latin1');
  const seg = Buffer.alloc(4 + payload.length);
  seg[0] = 0xff; seg[1] = 0xe1; seg.writeUInt16BE(payload.length + 2, 2); payload.copy(seg, 4);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), seg, Buffer.from([0xff, 0xd9])]);
}
function addArtisan(uid, extra = {}) {
  db.seed(`users/${uid}`, { uid, role: 'artisan', first_name: uid.toUpperCase() });
  db.seed(`artisanProfiles/${uid}`, {
    uid, name: `${uid.toUpperCase()} Artisan`, first_name: uid.toUpperCase(),
    trade: 'Plumbers', isVerified: true, verified: true,
    is_available: true, available: true, reputation_score: 4.5, completed_jobs: 9,
    location: { city: 'Abuja', area: 'Life Camp' }, ...extra,
  });
}
function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada' });
  db.seed('users/client2', { uid: 'client2', role: 'client', first_name: 'Grace' });
  db.seed('users/admin1', { uid: 'admin1', role: 'admin', email: 'admin@example.com' });
  addArtisan('a1');
  addArtisan('demo1', { isDemo: true, is_demo: true, isVerified: false, verified: false });
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'a1', trade: 'Plumbers', title: 'Fix leak',
    status: 'in_progress', escrowStatus: 'HELD', budget: 10000, createdAt: new Date(),
  });
  db.seed('payments/pay1', {
    jobId: 'job1', clientId: 'client1', artisanId: 'a1', reference: 'ref1',
    status: 'paid', escrowStatus: 'HELD', totalPaidKobo: 1_060_000, createdAt: new Date(),
  });
  db.seed('jobs/qjob', {
    clientId: 'client1', trade: 'Plumbers', title: 'Quote job', status: 'open',
    mode: 'quotes', quoteStatus: 'open', budget: 20000,
    quoteDeadline: new Date(Date.now() + 24 * 3600 * 1000), createdAt: new Date(),
  });
  db.seed('quoteInvites/qjob_a1', { jobId: 'qjob', artisanId: 'a1', clientId: 'client1', status: 'invited' });
}
before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/clients', require('../src/routes/clients'));
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use('/api/jobs', require('../src/routes/quotes').jobQuotesRouter);
  app.use('/api/artisan-services', require('../src/routes/artisanServices'));
  app.use('/api/public', require('../src/routes/public'));
  app.use('/api/artisans', require('../src/routes/artisans'));
  app.use('/api/admin', require('../src/routes/admin'));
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

test('refund request: owner only, held only, duplicate blocked, reject needs reason, no money moves', async () => {
  seed();
  assert.equal((await call('POST', '/api/clients/me/payments/job1/refund-request', 'tok-client2',
    { reason: 'work_not_started', detail: 'The artisan never came to start the work.' })).status, 403);
  assert.equal((await call('POST', '/api/clients/me/payments/job1/refund-request', 'tok-client',
    { reason: 'nope', detail: 'The artisan never came to start the work.' })).status, 400);
  const r = await call('POST', '/api/clients/me/payments/job1/refund-request', 'tok-client',
    { reason: 'work_not_started', detail: 'The artisan never came to start the work.' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.data.request.status, 'pending_review');
  assert.equal(r.json.data.request.amount_kobo, 1_060_000);
  assert.equal(db.get('payments/pay1').escrowStatus, 'HELD', 'request moves no money');
  assert.equal((await call('POST', '/api/clients/me/payments/job1/refund-request', 'tok-client',
    { reason: 'other', detail: 'Second request should be blocked here.' })).status, 409);
  const id = r.json.data.request.id;
  const queue = await call('GET', '/api/admin/refund-requests', 'tok-admin');
  assert.equal(queue.json.data.total, 1);
  assert.equal((await call('POST', `/api/admin/refund-requests/${id}/reject`, 'tok-admin', {})).status, 400);
  const rejected = await call('POST', `/api/admin/refund-requests/${id}/reject`, 'tok-admin',
    { reason: 'Artisan has started; use dispute for partial settlement.' });
  assert.equal(rejected.json.data.request.status, 'rejected');
  assert.equal(db.get('payments/pay1').escrowStatus, 'HELD');
  const mine = await call('GET', '/api/clients/me/payments/job1/refund-requests', 'tok-client');
  assert.equal(mine.json.data.requests[0].review_reason.includes('dispute'), true);
});

test('progress evidence: participant only, EXIF stripped, signed view, stranger blocked', async () => {
  seed();
  const up = await upload('/api/jobs/job1/progress-evidence', 'tok-a1', jpegWithExif(), 'p.jpg', 'image/jpeg',
    { stage: 'in_progress', caption: 'Pipe replaced' });
  assert.equal(up.status, 201, JSON.stringify(up.json));
  const item = up.json.data.added;
  assert.equal(item.caption, 'Pipe replaced');
  assert.equal(JSON.stringify(up.json).includes('uploads/'), false, 'no stored path leaks');
  const stored = db.get('jobs/job1').progressEvidence[0].path;
  const bytes = fs.readFileSync(path.join(UPLOAD_ROOT, 'progress-evidence', path.basename(stored)));
  assert.equal(bytes.includes(Buffer.from('Exif')), false, 'EXIF stripped');
  assert.equal((await call('GET', '/api/jobs/job1/progress-evidence', 'tok-client2')).status, 403);
  const list = await call('GET', '/api/jobs/job1/progress-evidence', 'tok-client');
  assert.equal(list.json.count, 1);
  const img = await fetch(`${base}${list.json.data.evidence[0].url}`);
  assert.equal(img.status, 200);
  const bad = await upload('/api/jobs/job1/progress-evidence', 'tok-client2', PNG, 'x.png', 'image/png');
  assert.equal(bad.status, 403);
  const fake = await upload('/api/jobs/job1/progress-evidence', 'tok-a1', Buffer.from('not an image'), 'x.jpg', 'image/jpeg');
  assert.equal(fake.status, 400, 'magic bytes enforced');
});

test('quote line items: sum must equal price, snapshot on accept', async () => {
  seed();
  assert.throws(() => Quotes.parseLineItems(
    { line_items: [{ label: 'Labour', quantity: 1, unit_price: 9000 }] }, null, 1_000_000,
  ), /add up/);
  const bad = await call('POST', '/api/jobs/qjob/quotes', 'tok-a1', {
    price: 10000, message: 'I can fix it today.',
    line_items: [{ label: 'Labour', quantity: 1, unit_price: 9000 }],
  });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.code, 'LINE_ITEMS_SUM_MISMATCH');
  const ok = await call('POST', '/api/jobs/qjob/quotes', 'tok-a1', {
    price: 10000, message: 'I can fix it today.',
    line_items: [
      { label: 'Labour', quantity: 1, unit_price: 7000 },
      { label: 'Pipe', quantity: 2, unit_price: 1500 },
    ],
  });
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  assert.equal(ok.json.data.quote.line_items_total_kobo, 1_000_000);
  assert.equal(ok.json.data.quote.line_items[1].line_total, 3000);
  const quoteId = ok.json.data.quote.id;
  const accepted = await call('POST', `/api/jobs/qjob/quotes/${quoteId}/accept`, 'tok-client', {});
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));
  const snap = db.get('jobs/qjob').acceptedQuoteSnapshot;
  assert.equal(snap.line_items.length, 2);
  assert.equal(snap.line_items[0].label, 'Labour');
});

test('service media: upload-then-attach, private until approved, foreign media blocked', async () => {
  seed();
  const up = await upload('/api/artisan-services/media', 'tok-a1', PNG, 's.png', 'image/png');
  assert.equal(up.status, 201, JSON.stringify(up.json));
  const mediaId = up.json.data.media_id;
  const foreign = await call('POST', '/api/artisan-services', 'tok-demo', {
    title: 'Demo service', base_price_kobo: 500000, cities_served: ['Abuja'], media_ids: [mediaId],
  });
  assert.equal(foreign.status, 403, 'demo blocked before media claim');
  const created = await call('POST', '/api/artisan-services', 'tok-a1', {
    title: 'Leak repair', base_price_kobo: 500000, cities_served: ['Abuja'],
    media_ids: [mediaId], submit: true,
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const svc = created.json.data.service;
  assert.equal(svc.media.length, 1);
  assert.equal(JSON.stringify(svc).includes('uploads/'), false);
  const pubImg = await fetch(`${base}/api/artisan-services/${svc.id}/media/0`);
  assert.equal(pubImg.status, 404, 'not public before approval');
  const ownerImg = await fetch(`${base}${svc.media[0].url}`);
  assert.equal(ownerImg.status, 200, 'owner signed link works');
  await call('POST', `/api/admin/artisan-services/${svc.id}/approve`, 'tok-admin', {});
  const pub2 = await fetch(`${base}/api/artisan-services/${svc.id}/media/0`);
  assert.equal(pub2.status, 200, 'public after approval');
  // Reusing the attached media on another service is blocked.
  const reuse = await call('POST', '/api/artisan-services', 'tok-a1', {
    title: 'Second', base_price_kobo: 500000, cities_served: ['Abuja'], media_ids: [mediaId],
  });
  assert.equal(reuse.status, 409);
});

test('portfolio projects: group existing photos, delete photo cleans project', async () => {
  seed();
  const photoPath = 'uploads/artisan-photos/abcdef0123456789.jpg';
  const profile = db.get('artisanProfiles/a1');
  db.seed('artisanProfiles/a1', { ...profile, portfolioPhotos: [photoPath] });
  assert.equal((await call('POST', '/api/public/me/portfolio-projects', 'tok-a1',
    { title: 'Bathroom refit', photo_indexes: [5] })).status, 400);
  const created = await call('POST', '/api/public/me/portfolio-projects', 'tok-a1', {
    title: 'Bathroom refit', description: 'Full refit in Life Camp.', photo_indexes: [0],
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const projects = created.json.data.profile.portfolio_projects;
  assert.equal(projects[0].title, 'Bathroom refit');
  assert.equal(projects[0].photos.length, 1);
  assert.equal(JSON.stringify(projects).includes('uploads/'), false);
  const pub = await call('GET', '/api/artisans/a1');
  assert.equal(pub.json.data.profile.portfolio_projects[0].title, 'Bathroom refit');
  await call('DELETE', '/api/public/me/portfolio/0', 'tok-a1');
  const afterDel = await call('GET', '/api/public/me', 'tok-a1');
  assert.equal(afterDel.json.data.profile.portfolio_projects[0].photos.length, 0);
  const pid = projects[0].id;
  const upd = await call('PATCH', `/api/public/me/portfolio-projects/${pid}`, 'tok-a1', { title: 'Bathroom refit 2' });
  assert.equal(upd.json.data.profile.portfolio_projects[0].title, 'Bathroom refit 2');
  assert.equal((await call('DELETE', `/api/public/me/portfolio-projects/${pid}`, 'tok-a1')).status, 200);
});

test('qualifications: private doc, admin review, title public only after approval', async () => {
  seed();
  const up = await upload('/api/artisans/me/qualifications', 'tok-a1',
    Buffer.from('%PDF-1.4 fake certificate'), 'cert.pdf', 'application/pdf',
    { title: 'Plumbing Certificate', issuer: 'City and Guilds', year: '2020' });
  assert.equal(up.status, 201, JSON.stringify(up.json));
  const q = up.json.data.qualification;
  assert.equal(q.status, 'pending_review');
  assert.equal(JSON.stringify(up.json).includes('uploads/'), false);
  const beforePub = await call('GET', '/api/artisans/a1');
  assert.equal(beforePub.json.data.profile.qualifications.length, 0, 'not public before approval');
  const anonDoc = await fetch(`${base}/api/admin/qualifications/${q.id}/document`);
  assert.ok([401, 403].includes(anonDoc.status), 'document never public');
  const queue = await call('GET', '/api/admin/qualifications', 'tok-admin');
  assert.equal(queue.json.data.total, 1);
  const adminDoc = await fetch(`${base}${queue.json.data.qualifications[0].document_url}`);
  assert.equal(adminDoc.status, 200, 'admin signed link works');
  await call('POST', `/api/admin/qualifications/${q.id}/approve`, 'tok-admin', {});
  const afterPub = await call('GET', '/api/artisans/a1');
  assert.equal(afterPub.json.data.profile.qualifications[0].title, 'Plumbing Certificate');
  assert.equal(JSON.stringify(afterPub.json).includes('qualifications/'), false, 'no doc path public');
  const mine = await call('GET', '/api/artisans/me/qualifications', 'tok-a1');
  assert.equal(mine.json.data.qualifications[0].status, 'approved');
  assert.equal((await call('DELETE', `/api/artisans/me/qualifications/${q.id}`, 'tok-client')).status, 404);
  assert.equal((await call('DELETE', `/api/artisans/me/qualifications/${q.id}`, 'tok-a1')).status, 200);
  const demoUp = await upload('/api/artisans/me/qualifications', 'tok-demo', PNG, 'c.png', 'image/png', { title: 'X' });
  assert.equal(demoUp.status, 403, 'demo cannot add qualifications');
});
