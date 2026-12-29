process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.FRONTEND_URL = 'https://artiva.example';
process.env.CRON_SECRET = 'test-cron-secret';
delete process.env.QUOTE_INVITE_LIMIT;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const Scheduling = require('../src/services/scheduling');
const { CronService } = require('../src/services/cron');

const ARTISAN_IDS = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a9', 'au', 'an', 'ap'];
const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-client2': { uid: 'client2', email: 'other@example.com' },
  'tok-admin': { uid: 'admin1', email: 'admin@example.com', admin: true, adminRoles: ['super_admin'] },
  ...Object.fromEntries(ARTISAN_IDS.map((id) => [`tok-${id}`, { uid: id }])),
};

let db; let server; let base;

function addArtisan(uid, { trade = 'Electricians', verified = true, available = true, rating = 4, jobs = 10 } = {}) {
  db.seed(`users/${uid}`, { uid, role: 'artisan', first_name: uid.toUpperCase(), phone: '+2348030000000' });
  db.seed(`artisanProfiles/${uid}`, {
    uid, name: `${uid.toUpperCase()} Artisan`, first_name: uid.toUpperCase(), trade,
    isVerified: verified, is_available: available, available,
    reputation_score: rating, completed_jobs: jobs,
    phone: '+2348030000000', bankDetails: { accountNumber: '0123456789' },
  });
  db.seed(`privateArtisans/${uid}`, { uid, phone: '+2348030000000' });
}

const fav = (artisanId, clientId = 'client1') => db.seed(`favorites/${clientId}_${artisanId}`, {
  clientId, artisanId, createdAt: new Date(),
});

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada', phone: '+2348099999999' });
  db.seed('users/client2', { uid: 'client2', role: 'client', first_name: 'Grace' });
  addArtisan('a1', { rating: 4.5, jobs: 20 });
  addArtisan('a2', { rating: 4.0, jobs: 10 });
  addArtisan('au', { verified: false }); // unverified
  addArtisan('an', { available: false }); // unavailable
  addArtisan('ap', { trade: 'Plumbers' }); // wrong trade
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use('/api/jobs', require('../src/routes/quotes').jobQuotesRouter);
  app.use('/api/quotes', require('../src/routes/quotes').quotesRouter);
  app.use('/api/cron', require('../src/routes/cron'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code, details: err.details || undefined,
  }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(method, path, token, body, headers = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json', ...headers,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const quoteJob = (body = {}) => call('POST', '/api/jobs', 'tok-client', {
  trade_needed: 'Electricians', description: 'Rewire the kitchen', budget: 20000,
  location_details: 'Life Camp', mode: 'quotes', quote_deadline_hours: 24, ...body,
});
const invitesFor = (jobId) => [...db.store.entries()]
  .filter(([p]) => p.startsWith('quoteInvites/'))
  .map(([, v]) => v).filter((v) => v.jobId === jobId);
const notificationsOf = (type) => [...db.store.entries()]
  .filter(([p]) => p.startsWith('notifications/'))
  .map(([, v]) => v).filter((v) => v.type === type);
const submit = (jobId, token, body = {}) => call('POST', `/api/jobs/${jobId}/quotes`, token, {
  price: 15000, message: 'I can do this properly with quality materials.',
  estimated_duration_minutes: 120, ...body,
});

test('invite eligibility: specific favorites first, favorites prioritized, cap, rejected reasons, self excluded', async () => {
  seed();
  addArtisan('a3', { rating: 3.0, jobs: 1 });
  addArtisan('a4', { rating: 4.2, jobs: 15 });
  addArtisan('a5', { rating: 4.8, jobs: 40 });
  addArtisan('a6', { rating: 4.9, jobs: 50 });
  addArtisan('a7', { rating: 5.0, jobs: 50 });
  // Client is also a verified electrician profile: must never invite self.
  db.seed('artisanProfiles/client1', {
    uid: 'client1', name: 'Ada Client', trade: 'Electricians',
    isVerified: true, is_available: true, available: true, reputation_score: 5, completed_jobs: 50,
  });
  ['a3', 'a2', 'ap', 'au', 'an'].forEach((id) => fav(id));

  const created = await quoteJob({
    invite_artisan_ids: ['ap', 'au', 'an', 'client1', 'a6', 'a3'],
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const job = created.json.data.job;
  assert.equal(job.mode, 'quotes');
  assert.equal(job.quote_status, 'open');
  assert.equal(job.quote_invite_limit, 5);
  assert.ok(job.quote_deadline);
  assert.equal(job.status, 'open');
  assert.equal(created.json.data.invited_count, 5, 'cap of 5 respected');

  const rejected = Object.fromEntries(created.json.data.invite_rejected.map((r) => [r.artisan_id, r.reason]));
  assert.deepEqual(rejected, {
    ap: 'wrong_trade', au: 'not_verified', an: 'unavailable',
    client1: 'self', a6: 'not_favorite',
  });

  const invites = invitesFor(job.job_id);
  const byArtisan = Object.fromEntries(invites.map((i) => [i.artisanId, i]));
  assert.equal(byArtisan.a3.source, 'specific');
  assert.equal(byArtisan.a2.source, 'favorite', 'other favorites before system matching');
  // Remaining 3 slots by matching rank: a7, a5, a1. A rejected specific id
  // (a6, not a favorite) is NOT then system-invited behind the rejection.
  assert.deepEqual(Object.keys(byArtisan).sort(), ['a1', 'a2', 'a3', 'a5', 'a7']);
  assert.equal(byArtisan.a7.source, 'system');
  assert.equal(notificationsOf('quote_invited').length, 5);

  // Guards: no matching / direct selection while the round is open.
  const match = await call('POST', `/api/jobs/${job.job_id}/match`, 'tok-client');
  assert.equal(match.status, 409);
  assert.equal(match.json.code, 'QUOTE_ROUND_OPEN');
  const select = await call('POST', `/api/jobs/${job.job_id}/select-artisan`, 'tok-client', { artisan_id: 'a1' });
  assert.equal(select.status, 409);
  assert.equal(select.json.code, 'QUOTE_ROUND_OPEN');

  // Match mode is still the default and carries no round.
  const plain = await call('POST', '/api/jobs', 'tok-client', {
    trade_needed: 'Electricians', description: 'Plain job', budget: 9000, location: { city: 'Abuja', area: 'Life Camp' },
  });
  assert.equal(plain.json.data.job.mode, 'match');
  assert.equal(plain.json.data.job.quote_status, null);
  // Invalid mode / deadline rejected.
  assert.equal((await quoteJob({ mode: 'auction' })).status, 400);
  assert.equal((await quoteJob({ quote_deadline_hours: 100 })).status, 400);
  assert.equal((await quoteJob({ quote_deadline_hours: 0 })).status, 400);
});

test('sealed quotes, submit bounds/contact block, edit/withdraw/resubmit, first-quote notification', async () => {
  seed();
  fav('a1'); fav('a2');
  const created = await quoteJob({ invite_artisan_ids: ['a1', 'a2'] });
  const jobId = created.json.data.job.job_id;
  assert.equal(created.json.data.invited_count, 2);

  // Sealed: artisan and other client cannot list; owner/admin can.
  assert.equal((await call('GET', `/api/jobs/${jobId}/quotes`, 'tok-a1')).status, 403);
  assert.equal((await call('GET', `/api/jobs/${jobId}/quotes`, 'tok-client2')).status, 403);
  assert.equal((await call('GET', `/api/jobs/${jobId}/quotes`, 'tok-client')).status, 200);
  assert.equal((await call('GET', `/api/jobs/${jobId}/quotes`, 'tok-admin')).status, 200);

  // Inbox: own invite only, no client phone anywhere.
  const inbox = await call('GET', '/api/quotes/inbox', 'tok-a1');
  assert.equal(inbox.json.count, 1);
  assert.equal(inbox.json.data.invitations[0].my_quote, null);
  assert.ok(!JSON.stringify(inbox.json).includes('2348099999999'));
  assert.ok(!JSON.stringify(inbox.json).includes('2348030000000'));

  // Not invited / own job / unverified-after-invite.
  addArtisan('a9');
  const notInvited = await submit(jobId, 'tok-a9');
  assert.equal(notInvited.status, 403);
  assert.equal(notInvited.json.code, 'NOT_INVITED');
  assert.equal((await submit(jobId, 'tok-client')).status, 403);
  db.store.get('artisanProfiles/a2').isVerified = false;
  const unverified = await submit(jobId, 'tok-a2');
  assert.equal(unverified.status, 409);
  assert.equal(unverified.json.code, 'ARTISAN_NOT_VERIFIED');
  db.store.get('artisanProfiles/a2').isVerified = true;

  // Price bounds: budget 20000 -> 2000..60000.
  assert.equal((await submit(jobId, 'tok-a1', { price: 1999 })).json.code, 'QUOTE_PRICE_OUT_OF_BOUNDS');
  assert.equal((await submit(jobId, 'tok-a1', { price: 60001 })).status, 400);
  // ₦500 floor beats 10% on a small budget.
  const small = await quoteJob({ budget: 2000 });
  const smallId = small.json.data.job.job_id;
  assert.equal((await submit(smallId, 'tok-a1', { price: 400 })).status, 400);
  assert.equal((await submit(smallId, 'tok-a1', { price: 500 })).status, 201);

  // Contact details blocked, honest code.
  for (const message of [
    'Call me on 0803 000 0000 to discuss',
    'Reach me at bola@example.com',
    'Chat wa.me/2348030000000',
    'See my work at https://example.com/jobs',
    'My number is +234 803 000 0000',
  ]) {
    const blocked = await submit(jobId, 'tok-a1', { message });
    assert.equal(blocked.status, 400, message);
    assert.equal(blocked.json.code, 'CONTACT_INFO_BLOCKED');
  }
  // Duration + earliest validation.
  assert.equal((await submit(jobId, 'tok-a1', { estimated_duration_minutes: 10 })).status, 400);
  assert.equal((await submit(jobId, 'tok-a1', { estimated_duration_minutes: 2000 })).status, 400);
  assert.equal((await submit(jobId, 'tok-a1', {
    earliest_availability: new Date(Date.now() - 86400000).toISOString(),
  })).status, 400);
  assert.equal((await submit(jobId, 'tok-a1', { message: '' })).status, 400);

  // Happy path via price_kobo; first quote notifies with template event.
  const first = await submit(jobId, 'tok-a1', {
    price: undefined, price_kobo: 1500000, message: 'Unique alpha quote message.',
  });
  assert.equal(first.status, 201, JSON.stringify(first.json));
  assert.equal(first.json.data.quote.price, 15000);
  assert.equal(first.json.data.quote.price_kobo, 1500000);
  assert.equal(db.get(`quoteInvites/${jobId}_a1`).status, 'quoted');
  const receivedLogs = [...db.store.entries()]
    .filter(([p, v]) => p.startsWith('notificationLog/') && v.event === 'quote_received' && v.jobId === jobId);
  assert.equal(receivedLogs.length, 1, 'first-quote notification logged once');

  // Duplicate POST 409; PATCH edits; second artisan quote is in-app update only.
  assert.equal((await submit(jobId, 'tok-a1')).json.code, 'QUOTE_EXISTS');
  const edited = await call('PATCH', `/api/jobs/${jobId}/quotes/mine`, 'tok-a1', { price: 14000 });
  assert.equal(edited.status, 200);
  assert.equal(edited.json.data.quote.price, 14000);
  const second = await submit(jobId, 'tok-a2', { price: 12000, message: 'Beta quote, ready tomorrow.' });
  assert.equal(second.status, 201);
  assert.equal(notificationsOf('quote_received').filter((n) => n.jobId === jobId).length, 1, 'WhatsApp event only for first quote');
  assert.ok(notificationsOf('quote_received_update').length >= 1);

  // Inbox never leaks the other artisan's quote.
  const inboxA2 = await call('GET', '/api/quotes/inbox', 'tok-a2');
  const mine = inboxA2.json.data.invitations.find((i) => i.job_id === jobId);
  assert.equal(mine.my_quote.price, 12000);
  assert.ok(!JSON.stringify(inboxA2.json).includes('Unique alpha'));

  // Withdraw + resubmit.
  const withdrawn = await call('DELETE', `/api/jobs/${jobId}/quotes/mine`, 'tok-a1');
  assert.equal(withdrawn.json.data.quote.status, 'withdrawn');
  const resubmitted = await submit(jobId, 'tok-a1', { price: 13500 });
  assert.equal(resubmitted.status, 201);
  assert.equal(resubmitted.json.data.quote.status, 'active');
  const myQuote = await call('GET', `/api/jobs/${jobId}/quotes/mine`, 'tok-a1');
  assert.equal(myQuote.json.data.quote.price, 13500);
});

test('accept: single winner, price locked, losers declined, double-accept 409, isolation', async () => {
  seed();
  fav('a1'); fav('a2');
  const created = await quoteJob({ invite_artisan_ids: ['a1', 'a2'] });
  const jobId = created.json.data.job.job_id;
  await submit(jobId, 'tok-a1', { price: 15000 });
  await submit(jobId, 'tok-a2', { price: 12000 });

  // Other client / artisan cannot accept.
  assert.equal((await call('POST', `/api/jobs/${jobId}/quotes/${jobId}_a2/accept`, 'tok-client2')).status, 403);
  assert.equal((await call('POST', `/api/jobs/${jobId}/quotes/${jobId}_a2/accept`, 'tok-a1')).status, 403);
  assert.equal((await call('POST', `/api/jobs/${jobId}/quotes/nope/accept`, 'tok-client')).status, 404);

  const accepted = await call('POST', `/api/jobs/${jobId}/quotes/${jobId}_a2/accept`, 'tok-client');
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));
  assert.equal(accepted.json.data.agreed_price, 12000);
  assert.equal(accepted.json.data.match_id, `${jobId}_a2`);
  const job = db.get(`jobs/${jobId}`);
  assert.equal(job.status, 'matched');
  assert.equal(job.artisanId, 'a2');
  assert.equal(job.budget, 12000);
  assert.equal(job.locked_job_value, 12000);
  assert.equal(job.mode, 'quotes');
  assert.equal(job.quoteStatus, 'accepted');
  assert.equal(job.acceptedQuoteId, `${jobId}_a2`);
  assert.equal(db.get(`quotes/${jobId}_a2`).status, 'accepted');
  assert.equal(db.get(`quotes/${jobId}_a1`).status, 'declined');
  assert.equal(db.get(`quoteInvites/${jobId}_a1`).status, 'closed');
  assert.equal(db.get(`matches/${jobId}_a2`).status, 'accepted');
  // Winner gets quote_accepted only; loser in-app quote_declined.
  assert.equal(notificationsOf('quote_accepted').filter((n) => n.recipient_uid === 'a2').length, 1);
  assert.equal(notificationsOf('job_matched').filter((n) => n.recipient_uid === 'a2').length, 0);
  assert.equal(notificationsOf('quote_declined').filter((n) => n.recipient_uid === 'a1').length, 1);

  // Double accept (either quote) 409; submit after accept 409.
  const again = await call('POST', `/api/jobs/${jobId}/quotes/${jobId}_a1/accept`, 'tok-client');
  assert.equal(again.status, 409);
  assert.equal(again.json.code, 'QUOTE_ALREADY_ACCEPTED');
  assert.equal((await submit(jobId, 'tok-a1')).status, 409);

  // Client list shows accepted quote with public card, distance honest null.
  const list = await call('GET', `/api/jobs/${jobId}/quotes`, 'tok-client');
  assert.equal(list.json.data.invited_count, 2);
  assert.equal(list.json.data.quote_status, 'accepted');
  const winnerRow = list.json.data.quotes.find((q) => q.artisan_id === 'a2');
  assert.equal(winnerRow.distance_km, null);
  assert.equal(winnerRow.artisan.is_verified, true);
  assert.ok(!JSON.stringify(list.json).includes('0123456789'), 'no bank details');
  assert.ok(!JSON.stringify(list.json).includes('2348030000000'), 'no phone');
});

test('invite more (favorites only, cap), extend once, close convert/cancel, generic cancel sweep', async () => {
  seed();
  fav('a1');
  const created = await quoteJob({ invite_artisan_ids: ['a1'] });
  const jobId = created.json.data.job.job_id;
  assert.equal(created.json.data.invited_count, 2, 'a1 specific + a2 system');

  addArtisan('a3'); fav('a3');
  addArtisan('a9');
  // Isolation: other client cannot invite/extend/close.
  assert.equal((await call('POST', `/api/jobs/${jobId}/quotes/invite`, 'tok-client2', { artisan_ids: ['a3'] })).status, 403);
  assert.equal((await call('POST', `/api/jobs/${jobId}/quotes/extend`, 'tok-client2', { hours: 5 })).status, 403);
  assert.equal((await call('POST', `/api/jobs/${jobId}/quotes/close`, 'tok-client2', { action: 'cancel' })).status, 403);

  const more = await call('POST', `/api/jobs/${jobId}/quotes/invite`, 'tok-client', {
    artisan_ids: ['a3', 'a9', 'a1'],
  });
  assert.equal(more.status, 200, JSON.stringify(more.json));
  assert.deepEqual(more.json.data.added, ['a3']);
  assert.equal(more.json.data.invited_count, 3);
  const rejected = Object.fromEntries(more.json.data.rejected.map((r) => [r.artisan_id, r.reason]));
  assert.deepEqual(rejected, { a9: 'not_favorite', a1: 'already_invited' });

  // Extend: invalid hours, once only.
  assert.equal((await call('POST', `/api/jobs/${jobId}/quotes/extend`, 'tok-client', { hours: 0 })).status, 400);
  assert.equal((await call('POST', `/api/jobs/${jobId}/quotes/extend`, 'tok-client', { hours: 49 })).status, 400);
  const before = db.get(`jobs/${jobId}`).quoteDeadline.getTime();
  const extended = await call('POST', `/api/jobs/${jobId}/quotes/extend`, 'tok-client', { hours: 12 });
  assert.equal(extended.status, 200);
  assert.equal(new Date(extended.json.data.quote_deadline).getTime(), before + 12 * 3600000);
  const secondExtend = await call('POST', `/api/jobs/${jobId}/quotes/extend`, 'tok-client', { hours: 1 });
  assert.equal(secondExtend.status, 409);
  assert.equal(secondExtend.json.code, 'QUOTE_ALREADY_EXTENDED');

  // Convert: quotes declined, invites closed, normal matching works again.
  await submit(jobId, 'tok-a1', { price: 15000 });
  const converted = await call('POST', `/api/jobs/${jobId}/quotes/close`, 'tok-client', { action: 'convert' });
  assert.equal(converted.status, 200, JSON.stringify(converted.json));
  assert.equal(converted.json.data.job.mode, 'match');
  assert.equal(converted.json.data.job.quote_status, 'converted');
  assert.equal(converted.json.data.job.status, 'open');
  assert.equal(db.get(`quotes/${jobId}_a1`).status, 'declined');
  assert.equal(db.get(`quoteInvites/${jobId}_a1`).status, 'closed');
  assert.ok(notificationsOf('quote_closed').length >= 1);
  assert.equal((await call('POST', `/api/jobs/${jobId}/match`, 'tok-client')).status, 200);
  assert.equal((await call('POST', `/api/jobs/${jobId}/select-artisan`, 'tok-client', { artisan_id: 'a1' })).status, 200);

  // Close-cancel variant.
  const second = await quoteJob({});
  const secondId = second.json.data.job.job_id;
  await submit(secondId, 'tok-a2', { price: 11000 });
  const cancelled = await call('POST', `/api/jobs/${secondId}/quotes/close`, 'tok-client', { action: 'cancel' });
  assert.equal(cancelled.json.data.job.status, 'cancelled');
  assert.equal(cancelled.json.data.job.quote_status, 'closed');
  assert.equal(db.get(`quotes/${secondId}_a2`).status, 'declined');

  // Generic cancel endpoint also sweeps the round.
  const third = await quoteJob({});
  const thirdId = third.json.data.job.job_id;
  await submit(thirdId, 'tok-a1', { price: 13000 });
  assert.equal((await call('POST', `/api/jobs/${thirdId}/cancel`, 'tok-client', {})).status, 200);
  assert.equal(db.get(`jobs/${thirdId}`).status, 'cancelled');
  assert.equal(db.get(`jobs/${thirdId}`).quoteStatus, 'closed');
  assert.equal(db.get(`quotes/${thirdId}_a1`).status, 'declined');
  assert.equal(db.get(`quoteInvites/${thirdId}_a1`).status, 'closed');
});

test('cron expiry + reminders idempotent, expired accept 409, convert after expiry, cron route guard', async () => {
  seed();
  fav('a1'); fav('a2');
  const created = await quoteJob({ quote_deadline_hours: 1, invite_artisan_ids: ['a1', 'a2'] });
  const jobId = created.json.data.job.job_id;
  await submit(jobId, 'tok-a1', { price: 15000 });

  // Deadline passes (cron has not run yet): accept/submit already 409.
  db.store.get(`jobs/${jobId}`).quoteDeadline = new Date(Date.now() - 60000);
  const lateAccept = await call('POST', `/api/jobs/${jobId}/quotes/${jobId}_a1/accept`, 'tok-client');
  assert.equal(lateAccept.status, 409);
  assert.equal(lateAccept.json.code, 'QUOTE_ROUND_EXPIRED');
  assert.equal((await submit(jobId, 'tok-a2')).status, 409);

  const first = await CronService.runQuoteTasks(new Date());
  assert.equal(first.expired, 1);
  assert.equal(db.get(`jobs/${jobId}`).quoteStatus, 'expired');
  assert.equal(db.get(`jobs/${jobId}`).status, 'open', 'job stays open; client converts or cancels');
  assert.equal(db.get(`quotes/${jobId}_a1`).status, 'expired');
  assert.equal(db.get(`quoteInvites/${jobId}_a1`).status, 'expired');
  assert.equal(notificationsOf('quote_round_expired').filter((n) => n.recipient_uid === 'client1').length, 1);
  assert.ok(notificationsOf('quote_expired').length >= 1);
  const rerun = await CronService.runQuoteTasks(new Date());
  assert.equal(rerun.expired, 0, 'idempotent');

  // Extend after expiry 409; convert after expiry works.
  assert.equal((await call('POST', `/api/jobs/${jobId}/quotes/extend`, 'tok-client', { hours: 5 })).status, 409);
  const converted = await call('POST', `/api/jobs/${jobId}/quotes/close`, 'tok-client', { action: 'convert' });
  assert.equal(converted.status, 200);
  assert.equal(converted.json.data.job.mode, 'match');

  // Reminders: with quotes, and no-quotes suggestion; deduped on rerun.
  const soon = await quoteJob({ quote_deadline_hours: 1 });
  const soonId = soon.json.data.job.job_id;
  await submit(soonId, 'tok-a1', { price: 10000 });
  const empty = await quoteJob({ quote_deadline_hours: 1 });
  const emptyId = empty.json.data.job.job_id;
  const reminded = await CronService.runQuoteTasks(new Date());
  assert.equal(reminded.reminded, 2);
  const reminders = notificationsOf('quote_deadline_reminder');
  assert.ok(reminders.some((n) => n.jobId === soonId && /1 quote/.test(n.message)));
  assert.ok(reminders.some((n) => n.jobId === emptyId && /extend/.test(n.message)));
  const remindedAgain = await CronService.runQuoteTasks(new Date());
  assert.equal(remindedAgain.reminded, 0, 'reminder dedupe');

  // Cron route requires secret/admin.
  assert.equal((await call('POST', '/api/cron/quotes', null)).status, 401);
  const cronOk = await call('POST', '/api/cron/quotes', null, {}, { 'x-cron-secret': 'test-cron-secret' });
  assert.equal(cronOk.status, 200);
  assert.equal(typeof cronOk.json.data.expired, 'number');
});

test('scheduled jobs: deadline cap/clamp, slot respected at invite + submit, extend cap', async () => {
  seed();
  fav('a1'); fav('a2');
  const inDays = (d) => Scheduling.addDaysToDateStr(Scheduling.lagosDateStr(new Date()), d);
  const day = inDays(3);
  // a1 blocked that day.
  db.store.get('privateArtisans/a1').availabilitySchedule = { weekly: {}, blockedDates: [day] };

  const created = await quoteJob({
    invite_artisan_ids: ['a1', 'a2'],
    scheduled_date: day, scheduled_time: '10:00', duration_minutes: 120,
    quote_deadline_hours: 24,
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const jobId = created.json.data.job.job_id;
  const rejected = Object.fromEntries(created.json.data.invite_rejected.map((r) => [r.artisan_id, r.reason]));
  assert.equal(rejected.a1, 'slot_unavailable');
  assert.ok(invitesFor(jobId).some((i) => i.artisanId === 'a2'));

  // Earliest availability after the slot rejected; on/before accepted.
  const scheduledFor = db.get(`jobs/${jobId}`).scheduledFor;
  assert.equal((await submit(jobId, 'tok-a2', {
    earliest_availability: new Date(scheduledFor.getTime() + 3600000).toISOString(),
  })).status, 400);
  assert.equal((await submit(jobId, 'tok-a2', {
    earliest_availability: scheduledFor.toISOString(),
  })).status, 201);

  // Slot fills after invite: a2 blocks the day, edit/submit path now 409s.
  db.store.get('privateArtisans/a2').availabilitySchedule = { weekly: {}, blockedDates: [day] };
  const editBlocked = await call('PATCH', `/api/jobs/${jobId}/quotes/mine`, 'tok-a2', { price: 14000 });
  assert.equal(editBlocked.status, 409);
  assert.equal(editBlocked.json.details.reason, 'blocked_date');

  // Default deadline clamps to scheduled-2h; explicit beyond cap 400;
  // scheduled too soon for any round 400.
  const soonScheduled = new Date(Date.now() + 10 * 3600000);
  const clamped = await call('POST', '/api/jobs', 'tok-client', {
    trade_needed: 'Electricians', description: 'Soon scheduled', budget: 20000, location: { city: 'Abuja', area: 'Life Camp' },
    mode: 'quotes', scheduled_for: soonScheduled.toISOString(),
  });
  assert.equal(clamped.status, 201, JSON.stringify(clamped.json));
  const clampedDeadline = new Date(clamped.json.data.job.quote_deadline).getTime();
  assert.equal(clampedDeadline, soonScheduled.getTime() - 2 * 3600000);
  // Extend beyond the cap 400.
  const extend = await call('POST', `/api/jobs/${clamped.json.data.job.job_id}/quotes/extend`, 'tok-client', { hours: 1 });
  assert.equal(extend.status, 400);
  assert.equal(extend.json.code, 'QUOTE_DEADLINE_BEYOND_CAP');

  const beyond = await call('POST', '/api/jobs', 'tok-client', {
    trade_needed: 'Electricians', description: 'Beyond cap', budget: 20000, location: { city: 'Abuja', area: 'Life Camp' },
    mode: 'quotes', quote_deadline_hours: 24, scheduled_for: soonScheduled.toISOString(),
  });
  assert.equal(beyond.status, 400);
  assert.equal(beyond.json.code, 'QUOTE_DEADLINE_BEYOND_CAP');

  const tooSoon = await call('POST', '/api/jobs', 'tok-client', {
    trade_needed: 'Electricians', description: 'Too soon', budget: 20000, location: { city: 'Abuja', area: 'Life Camp' },
    mode: 'quotes', scheduled_for: new Date(Date.now() + 2.5 * 3600000).toISOString(),
  });
  assert.equal(tooSoon.status, 400);
  assert.equal(tooSoon.json.code, 'QUOTE_DEADLINE_TOO_SOON');
});
