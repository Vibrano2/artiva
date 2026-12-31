process.env.NODE_ENV = 'test';
process.env.ADMIN_UID = 'admin1';
delete process.env.GUARANTEE_LEVY_PERCENT;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('fs');
const path = require('path');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-a1': { uid: 'a1' },
  'tok-a2': { uid: 'a2' },
  'tok-pending': { uid: 'pending1' },
  'tok-demo': { uid: 'demo1' },
  'tok-admin': { uid: 'admin1', email: 'admin@example.com', admin: true, adminRoles: ['super_admin'] },
};

let db; let server; let base; let serviceId;

function addArtisan(uid, extra = {}) {
  db.seed(`users/${uid}`, { uid, role: 'artisan', first_name: uid.toUpperCase() });
  db.seed(`artisanProfiles/${uid}`, {
    uid, name: `${uid.toUpperCase()} Artisan`, first_name: uid.toUpperCase(),
    trade: 'Plumbers', isVerified: true, verified: true,
    is_available: true, available: true, reputation_score: 4.5, completed_jobs: 9,
    location: { city: 'Abuja', area: 'Life Camp' },
    location_details: { city: 'Abuja', area: 'Life Camp' },
    ...extra,
  });
  db.seed(`privateArtisans/${uid}`, { uid, phone: '+2348030000000' });
}

before(async () => {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada' });
  db.seed('users/admin1', { uid: 'admin1', role: 'admin', email: 'admin@example.com' });
  addArtisan('a1');
  addArtisan('a2');
  addArtisan('pending1', { isVerified: false, verified: false, verificationStatus: 'pending' });
  addArtisan('demo1', { isDemo: true, is_demo: true, isVerified: false, verified: false });
  db.seed('ratings/job9', {
    ratingId: 'job9', jobId: 'job9', artisanId: 'a1', clientId: 'client1',
    score: 4, review: 'Good work', createdAt: new Date(),
  });
  const app = express();
  app.use(express.json());
  app.use('/api/artisan-services', require('../src/routes/artisanServices'));
  app.use('/api/artisans', require('../src/routes/artisans'));
  app.use('/api/auth', require('../src/routes/auth'));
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

const BODY = {
  title: 'Leak repair visit', description: 'Fix one leak.',
  inclusions: ['Labour'], exclusions: ['Parts'],
  base_price_kobo: 1_200_000, duration_minutes: 90,
  cities_served: ['Abuja'], areas_served: ['Life Camp'],
  add_ons: [{ label: 'Extra leak point', price_delta_kobo: 700_000, duration_delta_minutes: 45 }],
};

test('verified artisan submits, admin approves, public list + booking at frozen price', async () => {
  const created = await call('POST', '/api/artisan-services', 'tok-a1', { ...BODY, submit: true });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  serviceId = created.json.data.service.id;
  assert.equal(created.json.data.service.status, 'pending_review');

  // Not public before approval.
  const pubBefore = await call('GET', '/api/artisan-services');
  assert.equal(pubBefore.json.data.total, 0);
  const detailBefore = await call('GET', `/api/artisan-services/${serviceId}`);
  assert.equal(detailBefore.status, 404);

  const queue = await call('GET', '/api/admin/artisan-services', 'tok-admin');
  assert.equal(queue.status, 200, JSON.stringify(queue.json));
  assert.equal(queue.json.data.total, 1);

  const approved = await call('POST', `/api/admin/artisan-services/${serviceId}/approve`, 'tok-admin', {});
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  assert.equal(approved.json.data.service.status, 'approved');

  const pub = await call('GET', '/api/artisan-services?city=Abuja');
  assert.equal(pub.json.data.total, 1);
  assert.equal(pub.json.data.services[0].artisan.is_demo, false);

  const booked = await call('POST', `/api/artisan-services/${serviceId}/book`, 'tok-client', {
    location: { city: 'Abuja', area: 'Life Camp', address: '1 Test Street' },
    selected_add_ons: [{ id: 'extra-leak-point', quantity: 1 }],
  });
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  assert.equal(booked.json.data.job.status, 'matched');
  assert.equal(booked.json.data.job.artisan_id, 'a1');
  assert.equal(booked.json.data.job.budget, 19000);
  assert.equal(booked.json.data.price_breakdown.platform_fee_kobo, 50000);
  assert.equal(booked.json.data.price_breakdown.commission_percent, 10);
  const job = db.get(`jobs/${booked.json.data.job.id}`);
  assert.equal(job.artisanServiceSnapshot.totalPriceKobo, 1_900_000);
});

test('IDOR, trade mismatch, pending draft only, demo blocked, price bounds', async () => {
  const other = await call('PATCH', `/api/artisan-services/${serviceId}`, 'tok-a2', { title: 'Hijack' });
  assert.equal(other.status, 403);
  const wrongTrade = await call('POST', '/api/artisan-services', 'tok-a1', { ...BODY, trade: 'Electricians' });
  assert.equal(wrongTrade.status, 400);
  assert.equal(wrongTrade.json.code, 'TRADE_MISMATCH');
  const cheap = await call('POST', '/api/artisan-services', 'tok-a1', { ...BODY, base_price_kobo: 100 });
  assert.equal(cheap.status, 400);
  const draft = await call('POST', '/api/artisan-services', 'tok-pending', BODY);
  assert.equal(draft.status, 201);
  assert.equal(draft.json.data.service.status, 'draft');
  const submitPending = await call('POST', `/api/artisan-services/${draft.json.data.service.id}/submit`, 'tok-pending', {});
  assert.equal(submitPending.status, 403);
  const demo = await call('POST', '/api/artisan-services', 'tok-demo', BODY);
  assert.equal(demo.status, 403);
});

test('editing approved service returns it to review; reject needs reason; deactivate hides', async () => {
  const edited = await call('PATCH', `/api/artisan-services/${serviceId}`, 'tok-a1', {
    base_price_kobo: 1_300_000, submit: true,
  });
  assert.equal(edited.status, 200, JSON.stringify(edited.json));
  assert.equal(edited.json.data.service.status, 'pending_review');
  const pub = await call('GET', '/api/artisan-services');
  assert.equal(pub.json.data.total, 0);
  const noReason = await call('POST', `/api/admin/artisan-services/${serviceId}/reject`, 'tok-admin', {});
  assert.equal(noReason.status, 400);
  const rejected = await call('POST', `/api/admin/artisan-services/${serviceId}/reject`, 'tok-admin', { reason: 'Price unclear' });
  assert.equal(rejected.json.data.service.status, 'rejected');
  const mine = await call('GET', '/api/artisan-services/mine', 'tok-a1');
  const mineRow = mine.json.data.services.find((s) => s.id === serviceId);
  assert.equal(mineRow.rejection_reason, 'Price unclear');
  const resubmit = await call('POST', `/api/artisan-services/${serviceId}/submit`, 'tok-a1', {});
  assert.equal(resubmit.json.data.service.status, 'pending_review');
  await call('POST', `/api/admin/artisan-services/${serviceId}/approve`, 'tok-admin', {});
  const off = await call('POST', `/api/artisan-services/${serviceId}/deactivate`, 'tok-a1', {});
  assert.equal(off.json.data.service.status, 'deactivated');
  const bookOff = await call('POST', `/api/artisan-services/${serviceId}/book`, 'tok-client', {
    location: { city: 'Abuja', area: 'Life Camp' },
  });
  assert.equal(bookOff.status, 404);
});

test('review response: own only, contact blocked, shown on reviews, edit window', async () => {
  const contact = await call('POST', '/api/artisans/me/reviews/job9/response', 'tok-a1', {
    text: 'Call me on 08031234567',
  });
  assert.equal(contact.status, 400);
  assert.equal(contact.json.code, 'CONTACT_DETAILS_BLOCKED');
  const other = await call('POST', '/api/artisans/me/reviews/job9/response', 'tok-a2', { text: 'Thanks' });
  assert.equal(other.status, 403);
  const ok = await call('POST', '/api/artisans/me/reviews/job9/response', 'tok-a1', { text: 'Thank you for the kind words.' });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  const reviews = await call('GET', '/api/artisans/a1/reviews');
  assert.equal(reviews.json.data.reviews[0].artisan_response.text, 'Thank you for the kind words.');
  const edit = await call('POST', '/api/artisans/me/reviews/job9/response', 'tok-a1', { text: 'Thank you, glad it is fixed.' });
  assert.equal(edit.status, 200);
  // Simulate window expiry.
  const rating = db.get('ratings/job9');
  db.seed('ratings/job9', { ...rating, artisanRespondedAt: new Date(Date.now() - 8 * 24 * 3600 * 1000) });
  const locked = await call('POST', '/api/artisans/me/reviews/job9/response', 'tok-a1', { text: 'Late edit' });
  assert.equal(locked.status, 409);
});

test('pause excludes from public list and booking, resume restores; client pause blocks booking', async () => {
  await call('POST', `/api/artisan-services/${serviceId}/submit`, 'tok-a1', {});
  await call('POST', `/api/admin/artisan-services/${serviceId}/approve`, 'tok-admin', {});
  const paused = await call('POST', '/api/artisans/me/pause', 'tok-a1', { reason: 'Travel' });
  assert.equal(paused.status, 200, JSON.stringify(paused.json));
  assert.equal(db.get('artisanProfiles/a1').accountPauseReason, 'Travel');
  const list = await call('GET', '/api/artisans');
  assert.ok(!list.json.data.artisans.some((a) => a.id === 'a1'));
  const pub = await call('GET', '/api/artisan-services');
  assert.equal(pub.json.data.total, 0);
  const book = await call('POST', `/api/artisan-services/${serviceId}/book`, 'tok-client', {
    location: { city: 'Abuja', area: 'Life Camp' },
  });
  assert.equal(book.status, 404);
  const avail = await call('PATCH', '/api/artisans/me', 'tok-a1', { is_available: true });
  assert.equal(avail.status, 409);
  const resumed = await call('POST', '/api/artisans/me/resume', 'tok-a1', {});
  assert.equal(resumed.status, 200);
  const pub2 = await call('GET', '/api/artisan-services');
  assert.equal(pub2.json.data.total, 1);

  await call('POST', '/api/auth/me/pause', 'tok-client', {});
  const pausedBook = await call('POST', `/api/artisan-services/${serviceId}/book`, 'tok-client', {
    location: { city: 'Abuja', area: 'Life Camp' },
  });
  assert.equal(pausedBook.status, 409);
  assert.equal(pausedBook.json.code, 'ACCOUNT_PAUSED');
  await call('POST', '/api/auth/me/resume', 'tok-client', {});
});

test('id_uploaded flag without path leak; trade change request + admin approve', async () => {
  db.seed('privateArtisans/a1', {
    uid: 'a1', phone: '+2348030000000',
    idDocumentPath: 'uploads/id-documents/abcdef0123456789.jpg',
    idUploadedAt: new Date(),
  });
  const me = await call('GET', '/api/auth/me', 'tok-a1');
  assert.equal(me.status, 200, JSON.stringify(me.json));
  assert.equal(me.json.data.id_uploaded, true);
  assert.ok(me.json.data.id_uploaded_at);
  assert.ok(!JSON.stringify(me.json).includes('id-documents'));
  const own = await call('GET', '/api/artisans/a1', 'tok-a1');
  assert.equal(own.json.data.profile.id_uploaded, true);
  assert.ok(!JSON.stringify(own.json).includes('id-documents'));
  const stranger = await call('GET', '/api/artisans/a1');
  assert.equal(stranger.json.data.profile.id_uploaded, undefined);

  const req1 = await call('POST', '/api/artisans/me/trade-change-request', 'tok-a1', {
    requested_trade: 'Electricians', reason: 'Retrained',
  });
  assert.equal(req1.status, 201, JSON.stringify(req1.json));
  const dup = await call('POST', '/api/artisans/me/trade-change-request', 'tok-a1', {
    requested_trade: 'Painters',
  });
  assert.equal(dup.status, 409);
  const queue = await call('GET', '/api/admin/trade-change-requests', 'tok-admin');
  assert.equal(queue.json.data.total, 1);
  const approved = await call('POST',
    `/api/admin/trade-change-requests/${req1.json.data.request.id}/approve`, 'tok-admin', {});
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  assert.equal(db.get('artisanProfiles/a1').trade, 'Electricians');
});

test('avatar upload: magic bytes, EXIF strip, serve, replace deletes old, delete', async () => {
  // Minimal JPEG with an APP1 EXIF segment.
  const jpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    Buffer.from([0xff, 0xe1, 0x00, 0x13]), Buffer.from('Exif\0\0GPSDATA1234', 'latin1'),
    Buffer.from([0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0x00, 0xfb, 0xd2, 0x8a, 0x28, 0x03, 0xff, 0xd9]),
  ]);
  async function uploadAvatar(token, buf, type = 'image/jpeg', name = 'a.jpg') {
    const form = new FormData();
    form.append('file', new Blob([buf], { type }), name);
    const res = await fetch(`${base}/api/artisans/me/avatar`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form,
    });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  }
  const bad = await uploadAvatar('tok-a1', Buffer.from('not an image'));
  assert.equal(bad.status, 400);
  const ok = await uploadAvatar('tok-a1', jpeg);
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  assert.equal(ok.json.data.avatar_url, '/api/artisans/a1/avatar');
  const firstPath = db.get('users/a1').avatarPath;
  assert.match(firstPath, /^uploads\/avatars\/[a-f0-9]{16,}\.jpg$/);
  const abs = path.join(__dirname, '..', firstPath);
  assert.ok(fs.existsSync(abs));
  assert.ok(!fs.readFileSync(abs).includes(Buffer.from('GPSDATA')));
  const served = await fetch(`${base}/api/artisans/a1/avatar`);
  assert.equal(served.status, 200);
  assert.match(served.headers.get('content-type'), /image\/jpeg/);
  const profile = await call('GET', '/api/artisans/a1');
  assert.equal(profile.json.data.profile.avatar_url, '/api/artisans/a1/avatar');
  assert.ok(!JSON.stringify(profile.json).includes('uploads/avatars'));

  const replaced = await uploadAvatar('tok-a1', jpeg);
  assert.equal(replaced.status, 201);
  assert.ok(!fs.existsSync(abs), 'old avatar file deleted on replace');
  const del = await call('DELETE', '/api/artisans/me/avatar', 'tok-a1');
  assert.equal(del.status, 200);
  const gone = await fetch(`${base}/api/artisans/a1/avatar`);
  assert.equal(gone.status, 404);
});
