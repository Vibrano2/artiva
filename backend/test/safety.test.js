process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.FRONTEND_URL = 'https://artiva.example';
delete process.env.WHATSAPP_ACCESS_TOKEN;
delete process.env.WHATSAPP_PHONE_NUMBER_ID;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const Safety = require('../src/services/safety');
const Notifications = require('../src/services/notifications');
const { MatchingService } = require('../src/services/matching');
const Quotes = require('../src/services/quotes');
const { AdminAnalyticsService } = require('../src/services/adminAnalytics');

const USERS = {
  'tok-admin': { uid: 'admin1', email: 'admin@example.com', admin: true, adminRoles: ['super_admin'] },
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-client2': { uid: 'client2', email: 'other@example.com' },
  'tok-artisan': { uid: 'artisan1' },
  'tok-artisan2': { uid: 'artisan2' },
};

let db; let server; let base;

function seedArtisan(uid, overrides = {}) {
  db.seed(`users/${uid}`, { uid, role: 'artisan', first_name: uid, phone: '+2348030000000' });
  db.seed(`artisanProfiles/${uid}`, {
    uid, name: `${uid} Plumber`, first_name: uid, last_name: 'Plumber',
    trade: 'Plumbers', services: ['Leak repair'],
    isVerified: true, verified: true, is_available: true, available: true,
    reputation_score: 4.6, completed_jobs: 12,
    trustTier: 'trusted',
    catalogueOptIn: true, catalogueOptOutServiceIds: [],
    publicSlug: `${uid}-plumbing`,
    location: { address: '12 Secret Street', area: 'Life Camp', city: 'Abuja' },
    location_details: { address: '12 Secret Street', area: 'Life Camp', city: 'Abuja' },
    createdAt: new Date('2025-01-01T10:00:00Z'),
    ...overrides,
  });
  db.seed(`artisanSlugs/${uid}-plumbing`, { artisanId: uid, slug: `${uid}-plumbing` });
  db.seed(`privateArtisans/${uid}`, {
    uid, phone: '+2348030000000', nin: '12345678901',
    bankDetails: { accountNumber: '0123456789', bankCode: '001', recipientCode: 'RCP_fake' },
  });
}

function seedJob(id, overrides = {}) {
  const scheduledFor = new Date(Date.now() + 2 * 60 * 60 * 1000);
  db.seed(`jobs/${id}`, {
    clientId: 'client1', client_id: 'client1',
    artisanId: 'artisan1', artisan_id: 'artisan1',
    trade: 'Plumbing', trade_needed: 'Plumbing',
    title: 'Fix leak', description: 'Kitchen sink leak',
    location: { address: '99 Private Close', area: 'Life Camp', city: 'Abuja' },
    location_details: { address: '99 Private Close', area: 'Life Camp', city: 'Abuja' },
    budget: 50000, job_value: 50000, locked_job_value: 50000,
    status: 'matched', escrowStatus: 'HELD', escrow_status: 'HELD',
    tracking_state: 'awaiting_departure',
    scheduledFor, scheduled_for: scheduledFor, durationMinutes: 120,
    mode: 'match',
    createdAt: new Date(), updatedAt: new Date(),
    ...overrides,
  });
}

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  Notifications._resetForTests();
  delete process.env.WHATSAPP_ACCESS_TOKEN;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada', phone: '+2348099999999' });
  db.seed('users/client2', { uid: 'client2', role: 'client', first_name: 'Grace' });
  db.seed('users/admin1', { uid: 'admin1', role: 'admin', first_name: 'Admin' });
  seedArtisan('artisan1');
  seedArtisan('artisan2');
  seedJob('job1');
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/safety', require('../src/routes/safety'));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use('/api/chat', require('../src/routes/chat'));
  app.use('/api/public', require('../src/routes/public'));
  app.use('/api/catalogue', require('../src/routes/catalogue'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code, details: err.details || undefined,
  }));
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
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

const notificationsTo = (uid, type) => [...db.store.entries()]
  .filter(([p]) => p.startsWith('notifications/'))
  .map(([, v]) => v)
  .filter((v) => v.recipient_uid === uid && (!type || v.type === type));

test('emergency contacts: CRUD, NG normalization, max 3, own-only privacy', async () => {
  seed();
  const created = await call('POST', '/api/safety/emergency-contacts', 'tok-client', {
    name: 'Sister Ada', phone: '0803 111 2222', relationship: 'Sister',
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  assert.equal(created.json.data.contact.phone, '+2348031112222');
  const contactId = created.json.data.contact.id;

  // Invalid phone, duplicate phone.
  assert.equal((await call('POST', '/api/safety/emergency-contacts', 'tok-client', {
    name: 'Bad', phone: '12345',
  })).status, 400);
  assert.equal((await call('POST', '/api/safety/emergency-contacts', 'tok-client', {
    name: 'Dup', phone: '+2348031112222',
  })).status, 409);

  // Another user cannot see, edit or delete it (404, indistinguishable).
  const otherList = await call('GET', '/api/safety/emergency-contacts', 'tok-client2');
  assert.equal(otherList.json.count, 0);
  assert.equal((await call('PATCH', `/api/safety/emergency-contacts/${contactId}`, 'tok-client2', {
    name: 'Hijack', phone: '08030000000',
  })).status, 404);
  assert.equal((await call('DELETE', `/api/safety/emergency-contacts/${contactId}`, 'tok-client2')).status, 404);
  assert.equal((await call('GET', '/api/safety/emergency-contacts', null)).status, 401);

  // Fill to 3, fourth refused.
  await call('POST', '/api/safety/emergency-contacts', 'tok-client', { name: 'Mum', phone: '08051112222' });
  await call('POST', '/api/safety/emergency-contacts', 'tok-client', { name: 'Friend', phone: '09061112222' });
  const fourth = await call('POST', '/api/safety/emergency-contacts', 'tok-client', {
    name: 'Extra', phone: '07071112222',
  });
  assert.equal(fourth.status, 409);
  assert.equal(fourth.json.code, 'CONTACT_LIMIT');

  const updated = await call('PATCH', `/api/safety/emergency-contacts/${contactId}`, 'tok-client', {
    name: 'Sister Adaeze', phone: '08031112222', relationship: 'Sister',
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.json.data.contact.name, 'Sister Adaeze');

  const centre = await call('GET', '/api/safety/centre', 'tok-client');
  assert.equal(centre.json.data.emergency_contacts.length, 3);
  assert.match(centre.json.data.honest_note, /not connected to police/);
});

test('share link: limited public view, no address/phone/amounts, expiry + revoke, views logged', async () => {
  seed();
  const created = await call('POST', '/api/safety/jobs/job1/share-link', 'tok-client', {});
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const { token, link_id: linkId } = created.json.data;
  assert.match(created.json.data.url, /\/job-status\//);

  // Non-participant cannot create/list/revoke.
  assert.equal((await call('POST', '/api/safety/jobs/job1/share-link', 'tok-client2', {})).status, 403);
  assert.equal((await call('DELETE', `/api/safety/jobs/job1/share-link/${linkId}`, 'tok-artisan')).status, 404);

  const view = await call('GET', `/api/safety/shared/${token}`, null);
  assert.equal(view.status, 200, JSON.stringify(view.json));
  const data = view.json.data;
  assert.equal(data.trade, 'Plumbing');
  assert.equal(data.artisan.first_name, 'artisan1');
  assert.equal(data.artisan.trust_tier_label, 'Trusted');
  assert.equal(data.area, 'Life Camp, Abuja');
  assert.ok(data.scheduled_for);
  assert.ok(Array.isArray(data.timeline) && data.timeline.length >= 1);
  const serialized = JSON.stringify(data);
  assert.ok(!serialized.includes('99 Private Close'), 'exact address must never appear');
  assert.ok(!serialized.includes('50000'), 'amounts must never appear');
  assert.ok(!serialized.includes('8030000000'), 'phone must never appear');
  assert.ok(!serialized.includes('client1') && !serialized.includes('artisan1 Plumber'));

  // View logged + counted, hashed viewer only.
  const link = db.get(`jobShareLinks/${linkId}`);
  assert.equal(link.viewCount, 1);
  const views = [...db.store.entries()].filter(([p]) => p.startsWith('safetyShareLinkViews/'));
  assert.equal(views.length, 1);
  assert.ok(views[0][1].viewerHash && !JSON.stringify(views[0][1]).includes('127.0.0.1'));

  // Tampered token 404s; revoked link 404s; expired link 404s.
  assert.equal((await call('GET', `/api/safety/shared/${token}x`, null)).status, 404);
  const revoked = await call('DELETE', `/api/safety/jobs/job1/share-link/${linkId}`, 'tok-client');
  assert.equal(revoked.status, 200);
  assert.equal((await call('GET', `/api/safety/shared/${token}`, null)).status, 404);

  const short = await Safety.createShareLink('job1', 'client1', { expires_in_hours: 0.0001 });
  await new Promise((resolve) => { setTimeout(resolve, 450); });
  await assert.rejects(
    () => Safety.viewSharedJob(short.token),
    (err) => err.status === 404,
  );
});

test('arrival code: client-only, attempts capped + lock, rotation, on-time feed, reschedule rotates', async () => {
  seed();
  // Client sees the code; artisan and strangers never do.
  const clientState = await call('GET', '/api/safety/jobs/job1', 'tok-client');
  const code = clientState.json.data.arrival.code;
  assert.match(code, /^\d{4}$/);
  const artisanState = await call('GET', '/api/safety/jobs/job1', 'tok-artisan');
  assert.equal(artisanState.json.data.arrival.code, null);
  assert.equal((await call('GET', '/api/safety/jobs/job1', 'tok-client2')).status, 403);

  // Wrong codes burn attempts; 5th locks.
  const wrong = code === '0000' ? '1111' : '0000';
  for (let i = 0; i < 4; i++) {
    const res = await call('POST', '/api/safety/jobs/job1/arrival-code/confirm', 'tok-artisan', { code: wrong });
    assert.equal(res.status, 400);
    assert.equal(res.json.details.attempts_remaining, 4 - i);
  }
  const fifth = await call('POST', '/api/safety/jobs/job1/arrival-code/confirm', 'tok-artisan', { code: wrong });
  assert.equal(fifth.status, 429);
  // Even the right code is refused while locked.
  assert.equal((await call('POST', '/api/safety/jobs/job1/arrival-code/confirm', 'tok-artisan', { code })).status, 429);

  // Client rotation clears the lock and changes the code (eventually; retry
  // rotation until different to avoid 1/10000 collision flake).
  let newCode = code;
  for (let i = 0; i < 5 && newCode === code; i++) {
    const rotated = await call('POST', '/api/safety/jobs/job1/arrival-code/rotate', 'tok-client', {});
    assert.equal(rotated.status, 200);
    newCode = rotated.json.data.arrival_code;
  }
  assert.notEqual(newCode, code);
  // Artisan cannot rotate.
  assert.equal((await call('POST', '/api/safety/jobs/job1/arrival-code/rotate', 'tok-artisan', {})).status, 403);

  const confirmed = await call('POST', '/api/safety/jobs/job1/arrival-code/confirm', 'tok-artisan', { code: newCode });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.json));
  const job = db.get('jobs/job1');
  assert.equal(job.tracking_state, 'arrived');
  assert.ok(job.trackingArrivedAt, 'arrival timestamp recorded for On-Time badge');
  assert.equal(job.status, 'in_progress');
  assert.equal(notificationsTo('client1', 'artisan_arrived').length, 1);
  // Idempotent second confirm.
  const again = await call('POST', '/api/safety/jobs/job1/arrival-code/confirm', 'tok-artisan', { code: newCode });
  assert.equal(again.json.data.already_confirmed, true);

  // Reschedule rotates the derived code (new slot => new code material).
  seed();
  const before = (await call('GET', '/api/safety/jobs/job1', 'tok-client')).json.data.arrival.code;
  const newSlot = new Date(Date.now() + 26 * 60 * 60 * 1000);
  const propose = await call('POST', '/api/jobs/job1/reschedule', 'tok-client', {
    scheduled_for: newSlot.toISOString(),
  });
  assert.equal(propose.status, 200, JSON.stringify(propose.json));
  const respond = await call('POST', '/api/jobs/job1/reschedule/respond', 'tok-artisan', { accept: true });
  assert.equal(respond.status, 200, JSON.stringify(respond.json));
  let after = before;
  // Code is derived from slot; a collision is possible in theory — rotate
  // the slot again until it differs, proving derivation changed.
  for (let i = 0; i < 4 && after === before; i++) {
    const slot = new Date(Date.now() + (50 + i * 24) * 60 * 60 * 1000);
    await call('POST', '/api/jobs/job1/reschedule', 'tok-client', { scheduled_for: slot.toISOString() });
    await call('POST', '/api/jobs/job1/reschedule/respond', 'tok-artisan', { accept: true });
    after = (await call('GET', '/api/safety/jobs/job1', 'tok-client')).json.data.arrival.code;
  }
  assert.notEqual(after, before);

  // Unfunded job: no active code.
  seedJob('job-unfunded', { escrowStatus: 'unfunded', escrow_status: 'unfunded' });
  const unfunded = await call('GET', '/api/safety/jobs/job-unfunded', 'tok-client');
  assert.equal(unfunded.json.data.arrival.code, null);
  assert.equal(
    (await call('POST', '/api/safety/jobs/job-unfunded/arrival-code/confirm', 'tok-artisan', { code: '1234' })).status,
    409,
  );
});

test('SOS: admins + emergency contacts alerted, counterparty not notified, cancel + rate limit', async () => {
  seed();
  await call('POST', '/api/safety/emergency-contacts', 'tok-client', {
    name: 'Sister', phone: '08031112222',
  });
  // WhatsApp unconfigured: honest skipped status, admin still alerted in-app.
  const sos = await call('POST', '/api/safety/jobs/job1/sos', 'tok-client', {
    note: 'Artisan is shouting',
    location: { lat: 9.0765, lng: 7.3986, accuracy: 20 },
  });
  assert.equal(sos.status, 201, JSON.stringify(sos.json));
  assert.equal(sos.json.data.alerts_summary.admins_alerted, 1);
  assert.equal(sos.json.data.alerts_summary.emergency_contacts[0].whatsapp_status, 'skipped-unconfigured');
  assert.match(sos.json.data.honest_note, /not connected to police/);
  assert.equal(notificationsTo('admin1', 'safety_sos_admin').length, 1);
  // Counterparty NOT notified who triggered.
  assert.equal(notificationsTo('artisan1').length, 0);
  const incidentId = sos.json.data.id;
  const incident = db.get(`safetyIncidents/${incidentId}`);
  assert.equal(incident.triggererId, 'client1');
  assert.equal(incident.location.lat, 9.0765);

  // Re-tap returns the same open incident, no duplicate alerts.
  const again = await call('POST', '/api/safety/jobs/job1/sos', 'tok-client', {});
  assert.equal(again.status, 200);
  assert.equal(again.json.data.already_open, true);
  assert.equal(notificationsTo('admin1', 'safety_sos_admin').length, 1);

  // Counterparty safety panel does not reveal the SOS.
  const artisanState = await call('GET', '/api/safety/jobs/job1', 'tok-artisan');
  assert.equal(artisanState.json.data.open_incident, null);
  assert.ok(!JSON.stringify(artisanState.json.data.timeline).includes('sos'));

  // Cancel false alarm: admins told, incident closed.
  const cancelled = await call('POST', `/api/safety/incidents/${incidentId}/cancel`, 'tok-client', {
    reason: 'Pressed by mistake',
  });
  assert.equal(cancelled.status, 200);
  assert.equal(db.get(`safetyIncidents/${incidentId}`).status, 'cancelled_false_alarm');
  assert.equal(notificationsTo('admin1', 'safety_sos_cancelled_admin').length, 1);
  assert.match(cancelled.json.data.honest_note, /not messaged again/);

  // Configured WhatsApp: template sent to the emergency contact.
  process.env.WHATSAPP_ACCESS_TOKEN = 'test-token';
  process.env.WHATSAPP_PHONE_NUMBER_ID = '123456';
  const sent = [];
  Notifications._setFetchForTests(async (url, options) => {
    sent.push({ url, body: JSON.parse(options.body) });
    return {
      ok: true,
      json: async () => ({ messages: [{ id: 'wamid.test' }] }),
    };
  });
  try {
    const sos2 = await call('POST', '/api/safety/jobs/job1/sos', 'tok-client', {});
    assert.equal(sos2.status, 201, JSON.stringify(sos2.json));
    assert.equal(sos2.json.data.alerts_summary.emergency_contacts[0].whatsapp_status, 'sent');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].body.template.name, 'artiva_safety_alert');
    assert.equal(sent[0].body.to, '2348031112222');
    const params = sent[0].body.template.components[0].parameters.map((p) => p.text);
    assert.deepEqual(params.slice(0, 4), ['Sister', 'Ada', 'Plumbing', 'Life Camp, Abuja']);
  } finally {
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    Notifications._resetForTests();
  }

  // Non-participant and inactive job refused.
  assert.equal((await call('POST', '/api/safety/jobs/job1/sos', 'tok-client2', {})).status, 403);
  seedJob('job-done', { status: 'completed' });
  assert.equal((await call('POST', '/api/safety/jobs/job-done/sos', 'tok-client', {})).status, 409);
});

test('block enforcement: matching, quotes, catalogue, direct hire, chat initiation; report queue', async () => {
  seed();
  const blocked = await call('POST', '/api/safety/block', 'tok-client', { user_id: 'artisan1' });
  assert.equal(blocked.status, 201);
  assert.equal(await Safety.isBlockedPair('client1', 'artisan1'), true);
  assert.equal(await Safety.isBlockedPair('artisan1', 'client1'), true);

  // Matching excludes the blocked artisan, keeps the other.
  seedJob('job-open', { artisanId: null, artisan_id: null, status: 'open', escrowStatus: 'unfunded' });
  const matches = await MatchingService.getMatchingArtisans('job-open');
  assert.deepEqual(matches.map((m) => m.artisan.uid), ['artisan2']);

  // Quote invites exclude blocked; specific invite reported as blocked.
  seedJob('job-quotes', {
    artisanId: null, artisan_id: null, status: 'open', escrowStatus: 'unfunded',
    mode: 'quotes', quoteStatus: 'open',
    quoteDeadline: new Date(Date.now() + 24 * 60 * 60 * 1000), quoteInviteLimit: 5,
  });
  db.seed('favorites/client1_artisan1', { clientId: 'client1', artisanId: 'artisan1' });
  const inviteResult = await Quotes.inviteForNewJob('job-quotes', db.get('jobs/job-quotes'), ['artisan1']);
  assert.deepEqual(inviteResult.rejected, [{ artisan_id: 'artisan1', reason: 'blocked' }]);
  assert.deepEqual(inviteResult.invited, ['artisan2']);

  // Catalogue invites exclude blocked.
  const service = await call('POST', '/api/admin/catalogue', 'tok-admin', {
    title: 'Leak repair visit', trade: 'Plumbers', category: 'Plumbing',
    description: 'Fixed-price leak repair', base_price_kobo: 1500000,
    duration_minutes: 90, cities_served: ['Abuja'], active: true,
  });
  assert.equal(service.status, 201, JSON.stringify(service.json));
  const booking = await call('POST', '/api/catalogue/leak-repair-visit/book', 'tok-client', {
    location: '12 Example Street, Life Camp (Abuja)', city: 'Abuja',
  });
  assert.equal(booking.status, 201, JSON.stringify(booking.json));
  const catalogueJobId = booking.json.data.job.job_id || booking.json.data.job.id;
  const catalogueInvites = [...db.store.entries()]
    .filter(([p]) => p.startsWith('catalogueInvites/'))
    .map(([, v]) => v).filter((v) => v.jobId === catalogueJobId);
  assert.deepEqual(catalogueInvites.map((i) => i.artisanId), ['artisan2']);

  // Direct hire from public profile refused.
  const hire = await call('POST', '/api/public/artisans/artisan1-plumbing/book', 'tok-client', {
    description: 'Fix my sink', budget: 30000, location: 'Life Camp, Abuja',
  });
  assert.equal(hire.status, 403);
  assert.equal(hire.json.code, 'BLOCKED');

  // Chat initiation on a fresh job refused; existing conversation unaffected.
  seedJob('job-chat-new');
  const chatNew = await call('POST', '/api/chat/job/job-chat-new', 'tok-client', { content: 'Hello' });
  assert.equal(chatNew.status, 403);
  assert.equal(chatNew.json.code, 'BLOCKED');
  db.seed('jobs/job1/messages/m1', {
    jobId: 'job1', senderUid: 'client1', senderRole: 'client',
    content: 'Earlier message', text: 'Earlier message', sentAt: new Date(), createdAt: new Date(),
  });
  const chatExisting = await call('POST', '/api/chat/job/job1', 'tok-client', { content: 'Still here' });
  assert.equal(chatExisting.status, 201, JSON.stringify(chatExisting.json));

  // Select-artisan refused while blocked; unblock restores.
  seedJob('job-select', { artisanId: null, artisan_id: null, status: 'open', escrowStatus: 'unfunded', scheduledFor: null, scheduled_for: null });
  assert.equal((await call('POST', '/api/jobs/job-select/select-artisan', 'tok-client', {
    artisan_id: 'artisan1',
  })).status, 403);
  await call('DELETE', '/api/safety/block/artisan1', 'tok-client');
  assert.equal(await Safety.isBlockedPair('client1', 'artisan1'), false);
  assert.equal((await call('POST', '/api/jobs/job-select/select-artisan', 'tok-client', {
    artisan_id: 'artisan1',
  })).status, 200);

  // Report: validation, duplicate, admin queue visibility.
  assert.equal((await call('POST', '/api/safety/report', 'tok-client', {
    reported_id: 'artisan1', category: 'rude', description: 'Long enough description',
  })).status, 400);
  const report = await call('POST', '/api/safety/report', 'tok-client', {
    reported_id: 'artisan1', category: 'harassment',
    description: 'Artisan shouted and threatened me on site.', job_id: 'job1',
  });
  assert.equal(report.status, 201, JSON.stringify(report.json));
  const dup = await call('POST', '/api/safety/report', 'tok-client', {
    reported_id: 'artisan1', category: 'harassment',
    description: 'Artisan shouted and threatened me on site.', job_id: 'job1',
  });
  assert.equal(dup.json.data.duplicate, true);
  assert.equal(notificationsTo('admin1', 'safety_report_admin').length, 1);
});

test('live location: opt-in only, counterparty visibility, window + cron deletion', async () => {
  seed();
  // Ping before opting in refused.
  assert.equal((await call('POST', '/api/safety/jobs/job1/location/ping', 'tok-artisan', {
    location: { lat: 9.07, lng: 7.39 },
  })).status, 409);
  // Stranger cannot share or read.
  assert.equal((await call('POST', '/api/safety/jobs/job1/location/sharing', 'tok-client2', {
    sharing: true,
  })).status, 403);
  assert.equal((await call('GET', '/api/safety/jobs/job1/location', 'tok-client2')).status, 403);

  await call('POST', '/api/safety/jobs/job1/location/sharing', 'tok-artisan', { sharing: true });
  const ping = await call('POST', '/api/safety/jobs/job1/location/ping', 'tok-artisan', {
    location: { lat: 9.0765, lng: 7.3986, accuracy: 15 },
  });
  assert.equal(ping.status, 200, JSON.stringify(ping.json));

  const clientView = await call('GET', '/api/safety/jobs/job1/location', 'tok-client');
  assert.equal(clientView.json.data.counterparty_sharing, true);
  assert.equal(clientView.json.data.counterparty_location.lat, 9.0765);
  // Client is not sharing, so artisan sees nothing back.
  const artisanView = await call('GET', '/api/safety/jobs/job1/location', 'tok-artisan');
  assert.equal(artisanView.json.data.counterparty_location, null);
  assert.equal(artisanView.json.data.my_sharing, true);

  // Stopping sharing hides the latest point immediately.
  await call('POST', '/api/safety/jobs/job1/location/sharing', 'tok-artisan', { sharing: false });
  const afterStop = await call('GET', '/api/safety/jobs/job1/location', 'tok-client');
  assert.equal(afterStop.json.data.counterparty_location, null);

  // Expired docs are cron-deleted.
  const result = await Safety.runSafetyTasks(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
  assert.equal(result.locations_deleted, 1);
  assert.equal(db.get('jobLocations/job1_artisan1'), undefined);

  // Too-early scheduled job: sharing window not open yet.
  seedJob('job-future', {
    scheduledFor: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
    scheduled_for: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
  });
  const early = await call('POST', '/api/safety/jobs/job-future/location/sharing', 'tok-artisan', {
    sharing: true,
  });
  assert.equal(early.status, 409);
  assert.equal(early.json.code, 'LOCATION_TOO_EARLY');
});

test('admin safety queue: oldest first, acknowledge/resolve, suspend, ops counts, guards', async () => {
  seed();
  await call('POST', '/api/safety/emergency-contacts', 'tok-client', {
    name: 'Sister', phone: '08031112222',
  });
  const sos = await call('POST', '/api/safety/jobs/job1/sos', 'tok-client', { note: 'Help needed' });
  const incidentId = sos.json.data.id;
  const report = await call('POST', '/api/safety/report', 'tok-artisan', {
    reported_id: 'client1', category: 'safety',
    description: 'Client locked the gate and refused to let me leave.', job_id: 'job1',
  });
  const reportId = report.json.data.id;

  // Non-admin / anonymous guards.
  assert.equal((await call('GET', '/api/admin/safety', 'tok-client')).status, 403);
  assert.equal((await call('GET', '/api/admin/safety', null)).status, 401);
  assert.equal((await call('POST', `/api/admin/safety/incidents/${incidentId}/resolve`, 'tok-artisan', {
    notes: 'x',
  })).status, 403);

  const queue = await call('GET', '/api/admin/safety', 'tok-admin');
  assert.equal(queue.status, 200, JSON.stringify(queue.json));
  assert.equal(queue.json.data.counts.open_incidents, 1);
  assert.equal(queue.json.data.counts.open_reports, 1);
  assert.equal(queue.json.data.incidents[0].triggerer_id, 'client1');
  assert.equal(queue.json.data.reports[0].reported_id, 'client1');

  // Ops dashboard counts include safety queues.
  const ops = await AdminAnalyticsService.getOps({});
  assert.equal(ops.summary.counts.safety_incidents_open, 1);
  assert.equal(ops.summary.counts.safety_reports_open, 1);
  assert.equal(ops.queues.safety_incidents_open.items[0].incident_id, incidentId);

  // Acknowledge then resolve (notes required).
  assert.equal((await call('POST', `/api/admin/safety/incidents/${incidentId}/acknowledge`, 'tok-admin', {})).status, 200);
  assert.equal((await call('POST', `/api/admin/safety/incidents/${incidentId}/resolve`, 'tok-admin', {})).status, 400);
  const resolved = await call('POST', `/api/admin/safety/incidents/${incidentId}/resolve`, 'tok-admin', {
    notes: 'Called both parties; client safe, artisan warned.',
  });
  assert.equal(resolved.status, 200);
  assert.equal(db.get(`safetyIncidents/${incidentId}`).status, 'resolved');
  assert.equal(notificationsTo('client1', 'safety_incident_resolved').length, 1);

  assert.equal((await call('POST', `/api/admin/safety/reports/${reportId}/acknowledge`, 'tok-admin', {})).status, 200);
  assert.equal((await call('POST', `/api/admin/safety/reports/${reportId}/resolve`, 'tok-admin', {
    notes: 'Reviewed chat and timeline; no further action.',
  })).status, 200);

  // Suspend shortcut: reason required, artisan unavailable + excluded.
  assert.equal((await call('POST', '/api/admin/safety/users/artisan1/suspend', 'tok-admin', {})).status, 400);
  const suspended = await call('POST', '/api/admin/safety/users/artisan1/suspend', 'tok-admin', {
    reason: 'Safety incident under review',
  });
  assert.equal(suspended.status, 200);
  assert.equal(db.get('users/artisan1').suspended, true);
  assert.equal(db.get('artisanProfiles/artisan1').is_available, false);
  seedJob('job-open2', { artisanId: null, artisan_id: null, status: 'open', escrowStatus: 'unfunded' });
  const matches = await MatchingService.getMatchingArtisans('job-open2');
  assert.deepEqual(matches.map((m) => m.artisan.uid), ['artisan2']);

  // Audit log has every admin action.
  const audit = [...db.store.entries()]
    .filter(([p]) => p.startsWith('safetyAuditLog/'))
    .map(([, v]) => v.action);
  assert.ok(audit.includes('incident_acknowledge'));
  assert.ok(audit.includes('incident_resolve'));
  assert.ok(audit.includes('report_resolve'));
  assert.ok(audit.includes('user_suspended'));

  const unsuspended = await call('POST', '/api/admin/safety/users/artisan1/unsuspend', 'tok-admin', {});
  assert.equal(unsuspended.status, 200);
  assert.equal(db.get('users/artisan1').suspended, false);
});

test('check-out timeline: work done + client confirmation recorded, SOS hidden from counterparty', async () => {
  seed();
  const progress = await call('POST', '/api/jobs/job1/progress', 'tok-artisan', {
    progress_status: 'work_done',
  });
  assert.equal(progress.status, 200, JSON.stringify(progress.json));
  assert.ok(db.get('jobs/job1').workDoneAt);

  await Safety.recordCheckoutEvent('job1', 'client_confirmed_completion', 'client1');
  const state = await call('GET', '/api/safety/jobs/job1', 'tok-artisan');
  const types = state.json.data.timeline.map((e) => e.type);
  assert.ok(types.includes('work_done'));
  assert.ok(types.includes('client_confirmed_completion'));

  // Shared public timeline includes check-out, never SOS.
  await call('POST', '/api/safety/jobs/job1/sos', 'tok-client', {});
  const link = await Safety.createShareLink('job1', 'client1', {});
  const shared = await Safety.viewSharedJob(link.token);
  const sharedTypes = shared.timeline.map((e) => e.type);
  assert.ok(sharedTypes.includes('work_done'));
  assert.ok(!JSON.stringify(shared).toLowerCase().includes('sos'));
});
