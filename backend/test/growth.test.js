process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.FRONTEND_URL = 'https://artiva.example';
delete process.env.REFERRAL_REWARD_KOBO;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const ReferralsService = require('../src/services/referrals');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-client2': { uid: 'client2', email: 'other@example.com' },
  'tok-new': { uid: 'newclient', email: 'new@example.com' },
  'tok-artisan': { uid: 'artisan1', phone_number: '+2348000000001' },
  'tok-artisan2': { uid: 'artisan2', phone_number: '+2348000000002' },
  'tok-admin': { uid: 'admin1', email: 'admin@example.com', admin: true, adminRoles: ['super_admin'] },
};

let db; let server; let base;

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  const now = new Date();
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada', last_name: 'Lovelace' });
  db.seed('users/client2', { uid: 'client2', role: 'client', first_name: 'Grace' });
  db.seed('users/artisan1', { uid: 'artisan1', role: 'artisan', first_name: 'Bola' });
  db.seed('users/artisan2', { uid: 'artisan2', role: 'artisan', first_name: 'Chidi' });
  db.seed('artisanProfiles/artisan1', {
    uid: 'artisan1', name: 'Bola Ade', first_name: 'Bola', last_name: 'Ade',
    trade: 'Electricians', isVerified: true, is_available: true, available: true,
    phone: '+2348000000001', bankDetails: { accountNumber: '0123456789' },
  });
  db.seed('artisanProfiles/artisan2', {
    uid: 'artisan2', name: 'Chidi Obi', first_name: 'Chidi', last_name: 'Obi',
    trade: 'Plumbers', isVerified: true, is_available: false, available: false,
  });
  // Completed + released job (rebookable), matched to artisan1.
  db.seed('jobs/jobDone', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electricians', trade_needed: 'Electricians',
    title: 'Fix wiring', description: 'Rewire the kitchen', location: 'Life Camp',
    location_details: 'Life Camp', urgency: 'Today', budget: 10000, job_value: 10000,
    locked_job_value: 10000, status: 'completed', escrowStatus: 'RELEASED',
    paymentReference: 'ref-jobDone', photos: [], createdAt: now,
  });
  db.seed('payments/ref-jobDone', {
    reference: 'ref-jobDone', jobId: 'jobDone', clientId: 'client1', artisanId: 'artisan1',
    jobValue: 10000, amount: 10500, status: 'paid', escrowStatus: 'RELEASED', releasedAt: now,
  });
  // Completed job whose artisan is now unavailable.
  db.seed('jobs/jobDone2', {
    clientId: 'client1', artisanId: 'artisan2', trade: 'Plumbers', trade_needed: 'Plumbers',
    title: 'Fix leak', description: 'Bathroom leak', location: 'Life Camp',
    urgency: 'Today', budget: 8000, job_value: 8000, locked_job_value: 8000,
    status: 'completed', escrowStatus: 'SPLIT_SETTLED', paymentReference: 'ref-jobDone2',
    photos: [], createdAt: now,
  });
  // In-progress job (not rebookable).
  db.seed('jobs/jobActive', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electricians',
    description: 'Ongoing', budget: 5000, status: 'in_progress', escrowStatus: 'HELD',
    paymentReference: 'ref-jobActive', createdAt: now,
  });
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/auth', require('../src/routes/auth'));
  app.use('/api/artisans', require('../src/routes/artisans'));
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use('/api/favorites', require('../src/routes/favorites'));
  app.use('/api/referrals', require('../src/routes/referrals'));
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
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

test('favorites: idempotent add/remove, own-only, self + artisan blocked, public data only', async () => {
  seed();
  const add = await call('POST', '/api/favorites/artisan1', 'tok-client');
  assert.equal(add.status, 201, JSON.stringify(add.json));
  assert.equal(add.json.data.is_favorite, true);
  const again = await call('POST', '/api/favorites/artisan1', 'tok-client');
  assert.equal(again.status, 200);
  assert.equal(again.json.data.created, false);

  const list = await call('GET', '/api/favorites', 'tok-client');
  assert.equal(list.status, 200);
  assert.equal(list.json.count, 1);
  const card = list.json.data.favorites[0];
  assert.equal(card.uid, 'artisan1');
  assert.equal(card.is_favorite, true);
  assert.equal(card.phone, undefined);
  assert.equal(card.bankDetails, undefined);

  // Another client sees none of client1's favorites.
  const other = await call('GET', '/api/favorites', 'tok-client2');
  assert.equal(other.json.count, 0);
  const ids = await call('GET', '/api/favorites/ids', 'tok-client');
  assert.deepEqual(ids.json.data.artisan_ids, ['artisan1']);

  // Heart state on the public list for the signed-in client.
  const artisans = await call('GET', '/api/artisans', 'tok-client');
  assert.equal(artisans.json.data.artisans.find((a) => a.uid === 'artisan1').is_favorite, true);
  assert.equal(artisans.json.data.artisans.find((a) => a.uid === 'artisan2').is_favorite, false);

  // Self-favorite and artisan-as-favoriter are blocked; unknown artisan 404.
  assert.equal((await call('POST', '/api/favorites/client1', 'tok-client')).status, 400);
  assert.equal((await call('POST', '/api/favorites/artisan2', 'tok-artisan')).status, 403);
  assert.equal((await call('POST', '/api/favorites/nobody', 'tok-client')).status, 404);
  assert.equal((await call('GET', '/api/favorites')).status, 401);

  const remove = await call('DELETE', '/api/favorites/artisan1', 'tok-client');
  assert.equal(remove.status, 200);
  assert.equal(remove.json.data.removed, true);
  const removeAgain = await call('DELETE', '/api/favorites/artisan1', 'tok-client');
  assert.equal(removeAgain.status, 200);
  assert.equal(removeAgain.json.data.removed, false);
  assert.equal((await call('GET', '/api/favorites', 'tok-client')).json.count, 0);
});

test('rebook: direct match happy path with overrides, fresh escrow, artisan notified', async () => {
  seed();
  const res = await call('POST', '/api/jobs/jobDone/rebook', 'tok-client', {
    budget: 12000, description: 'Rewire the bedroom too',
    scheduled_for: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
  });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  const job = res.json.data.job;
  assert.equal(job.status, 'matched');
  assert.equal(job.artisan_id, 'artisan1');
  assert.equal(job.budget, 12000);
  assert.equal(job.description, 'Rewire the bedroom too');
  assert.equal(job.trade, 'Electricians');
  assert.equal(job.escrow_status, 'unfunded');
  assert.equal(job.rebooked_from_job_id, 'jobDone');
  assert.ok(res.json.data.match_id);
  // No payment copied from the original job.
  assert.equal(db.get(`jobs/${job.job_id}`).paymentReference, undefined);
  const match = db.get(`matches/${res.json.data.match_id}`);
  assert.equal(match.status, 'accepted');
  // Artisan got an in-app job_matched notification (WhatsApp unconfigured in tests).
  const notifs = [...db.store.entries()]
    .filter(([p, d]) => p.startsWith('notifications/') && d.recipient_uid === 'artisan1');
  assert.equal(notifs.length, 1);
  assert.equal(notifs[0][1].type, 'job_matched');
});

test('rebook: unavailable artisan 409 with reason, open-job fallback works', async () => {
  seed();
  const blocked = await call('POST', '/api/jobs/jobDone2/rebook', 'tok-client', {});
  assert.equal(blocked.status, 409, JSON.stringify(blocked.json));
  assert.equal(blocked.json.code, 'ARTISAN_UNAVAILABLE');
  assert.equal(blocked.json.details.reason, 'artisan_unavailable');
  assert.equal(blocked.json.details.can_post_open_job, true);

  const open = await call('POST', '/api/jobs/jobDone2/rebook', 'tok-client', { open_job: true });
  assert.equal(open.status, 201, JSON.stringify(open.json));
  assert.equal(open.json.data.job.status, 'open');
  assert.equal(open.json.data.job.artisan_id, null);
  assert.equal(open.json.data.job.budget, 8000); // prefilled from original
  assert.equal(open.json.data.job.rebooked_from_job_id, 'jobDone2');
});

test('rebook guards: non-owner 403, not-completed 409, bad overrides 400', async () => {
  seed();
  assert.equal((await call('POST', '/api/jobs/jobDone/rebook', 'tok-client2', {})).status, 403);
  assert.equal((await call('POST', '/api/jobs/jobActive/rebook', 'tok-client', {})).status, 409);
  assert.equal((await call('POST', '/api/jobs/jobDone/rebook', 'tok-client', { budget: -5 })).status, 400);
  assert.equal((await call('POST', '/api/jobs/jobDone/rebook', 'tok-client', { description: '  ' })).status, 400);
  assert.equal((await call('POST', '/api/jobs/jobDone/rebook', 'tok-client', {
    scheduled_for: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
  })).status, 400);
  assert.equal((await call('POST', '/api/jobs/missing/rebook', 'tok-client', {})).status, 404);
});

test('referrals: stable unique codes, attribution once, self-refer blocked', async () => {
  seed();
  const mine = await call('GET', '/api/referrals/me', 'tok-client');
  assert.equal(mine.status, 200, JSON.stringify(mine.json));
  const code = mine.json.data.referral.referral_code;
  assert.match(code, /^ART-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/);
  assert.equal(mine.json.data.referral.share_link, `https://artiva.example/?ref=${code}`);
  assert.equal(mine.json.data.referral.reward.configured, false);
  assert.equal(mine.json.data.referral.reward.kobo, 0);

  // Stable across calls; different user, different code.
  const again = await call('GET', '/api/referrals/me', 'tok-client');
  assert.equal(again.json.data.referral.referral_code, code);
  const other = await call('GET', '/api/referrals/me', 'tok-client2');
  assert.notEqual(other.json.data.referral.referral_code, code);

  // New client signs up with the code -> attributed.
  const signup = await call('POST', '/api/auth/register/client', 'tok-new', {
    first_name: 'New', last_name: 'Client', referral_code: code,
  });
  assert.equal(signup.status, 201, JSON.stringify(signup.json));
  assert.equal(signup.json.referral.attributed, true);
  assert.equal(db.get('users/newclient').referredByUid, 'client1');

  // Second attribution attempt never overwrites.
  const second = await ReferralsService.attributeReferral('newclient', other.json.data.referral.referral_code);
  assert.equal(second.attributed, false);
  assert.equal(second.reason, 'already_attributed');
  assert.equal(db.get('users/newclient').referredByUid, 'client1');

  // Self-referral and unknown/invalid codes are refused without failing signup.
  const self = await ReferralsService.attributeReferral('client1', code);
  assert.deepEqual(self, { attributed: false, reason: 'self_referral' });
  assert.equal((await ReferralsService.attributeReferral('client2', 'ART-22222222')).reason, 'unknown_code');
  assert.equal((await ReferralsService.attributeReferral('client2', 'bogus')).reason, 'invalid_code');

  const counts = await call('GET', '/api/referrals/me', 'tok-client');
  assert.equal(counts.json.data.referral.counts.signed_up, 1);
  assert.equal(counts.json.data.referral.counts.qualified, 0);
});

test('referrals: qualifies on first released job only, admin list, tracking-only reward', async () => {
  seed();
  const code = (await call('GET', '/api/referrals/me', 'tok-client')).json.data.referral.referral_code;
  await call('POST', '/api/auth/register/client', 'tok-new', {
    first_name: 'New', last_name: 'Client', referral_code: code,
  });

  // No released job yet -> does not qualify.
  let result = await ReferralsService.maybeQualifyReferral('newclient', 'jobX');
  assert.equal(result.qualified, false);

  // First job released -> qualifies exactly once.
  const now = new Date();
  db.seed('jobs/jobFirst', {
    clientId: 'newclient', artisanId: 'artisan1', trade: 'Electricians',
    budget: 5000, status: 'completed', escrowStatus: 'RELEASED', paymentReference: 'ref-first',
  });
  db.seed('payments/ref-first', {
    reference: 'ref-first', jobId: 'jobFirst', clientId: 'newclient', artisanId: 'artisan1',
    jobValue: 5000, amount: 5500, status: 'paid', escrowStatus: 'RELEASED', releasedAt: now,
  });
  result = await ReferralsService.maybeQualifyReferral('newclient', 'jobFirst');
  assert.equal(result.qualified, true);
  assert.equal(result.rewardKobo, 0);
  const referred = db.get('users/newclient');
  assert.ok(referred.referralQualifiedAt);
  assert.equal(referred.referralQualifyingJobId, 'jobFirst');
  assert.equal(referred.referralRewardStatus, 'tracking_only');

  // Second released job does not re-qualify or move the qualifying job.
  db.seed('payments/ref-second', {
    reference: 'ref-second', jobId: 'jobSecond', clientId: 'newclient', artisanId: 'artisan1',
    jobValue: 7000, amount: 7500, status: 'paid', escrowStatus: 'RELEASED', releasedAt: now,
  });
  result = await ReferralsService.maybeQualifyReferral('newclient', 'jobSecond');
  assert.equal(result.qualified, false);
  assert.equal(db.get('users/newclient').referralQualifyingJobId, 'jobFirst');

  const counts = await call('GET', '/api/referrals/me', 'tok-client');
  assert.equal(counts.json.data.referral.counts.signed_up, 1);
  assert.equal(counts.json.data.referral.counts.first_job_completed, 1);
  assert.equal(counts.json.data.referral.counts.qualified, 1);

  // Admin list shows it; non-admin blocked.
  const admin = await call('GET', '/api/referrals/admin/qualified', 'tok-admin');
  assert.equal(admin.status, 200, JSON.stringify(admin.json));
  assert.equal(admin.json.count, 1);
  assert.equal(admin.json.data.referrals[0].referred_uid, 'newclient');
  assert.equal(admin.json.data.referrals[0].referrer_uid, 'client1');
  assert.equal(admin.json.data.referrals[0].reward_status, 'tracking_only');
  assert.equal((await call('GET', '/api/referrals/admin/qualified', 'tok-client')).status, 403);
});
