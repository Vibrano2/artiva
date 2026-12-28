process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.FRONTEND_URL = 'https://artiva.example';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const Trust = require('../src/services/trust');
const { MatchingService } = require('../src/services/matching');

const USERS = {
  'tok-admin': { uid: 'admin1', email: 'admin@example.com', admin: true, adminRoles: ['super_admin'] },
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-trusted1': { uid: 'trusted1' },
  'tok-plain1': { uid: 'plain1' },
};

let db; let server; let base;
let seq = 0;
const uniq = (prefix) => `${prefix}${++seq}`;

function seedArtisan(uid, overrides = {}) {
  db.seed(`users/${uid}`, { uid, role: 'artisan', first_name: uid, phone: '+2348030000000' });
  db.seed(`artisanProfiles/${uid}`, {
    uid,
    name: `Artisan ${uid}`, first_name: 'Artisan', last_name: uid,
    trade: 'Plumbers', services: ['Leak repair'],
    isVerified: true, verified: true, is_available: true, available: true,
    reputation_score: 0, completed_jobs: 0,
    location: { address: '12 Secret Street', area: 'Life Camp', city: 'Abuja' },
    location_details: { address: '12 Secret Street', area: 'Life Camp', city: 'Abuja' },
    createdAt: new Date('2025-01-01T10:00:00Z'),
    updatedAt: new Date('2026-12-01T10:00:00Z'),
    ...overrides,
  });
  db.seed(`privateArtisans/${uid}`, {
    uid, phone: '+2348030000000', nin: '12345678901',
    bankDetails: { accountNumber: '0123456789', bankCode: '001', recipientCode: 'RCP_fake' },
  });
}

/** Seed completed jobs (+ optional ratings/disputes/favorites) for an artisan. */
function seedWork(uid, {
  completed = 0, ratings = [], disputes = [], favorites = 0,
  repeat = 0, catalogue = 0, catalogueRatings = [],
  responseMinutes = null, responseSamples = 0,
  scheduledArrivals = [], // minutes late vs slot (negative = early)
} = {}) {
  const jobIds = [];
  for (let i = 0; i < completed; i++) {
    const id = uniq(`job_${uid}_`);
    const created = new Date('2026-06-01T10:00:00Z');
    const job = {
      clientId: 'client1', artisanId: uid, trade: 'Plumbing', status: 'completed',
      createdAt: created, completedAt: new Date('2026-06-02T10:00:00Z'),
    };
    if (i < catalogue) { job.mode = 'catalogue'; job.catalogueServiceId = 'leak-repair-visit'; }
    if (i < repeat) job.rebookedFromJobId = `orig_${uid}_${i}`;
    if (responseMinutes !== null && i < responseSamples) {
      job.artisanAcceptedAt = new Date(created.getTime() + responseMinutes * 60000);
    }
    if (i < scheduledArrivals.length) {
      const slot = new Date('2026-06-03T10:00:00Z');
      job.scheduledFor = slot;
      job.trackingArrivedAt = new Date(slot.getTime() + scheduledArrivals[i] * 60000);
    }
    db.seed(`jobs/${id}`, job);
    jobIds.push(id);
  }
  ratings.forEach((score, i) => {
    const id = jobIds[i] || uniq(`rated_${uid}_`);
    db.seed(`ratings/${id}`, {
      ratingId: id, jobId: id, artisanId: uid, clientId: 'client1',
      score, review: 'Good work', createdAt: new Date('2026-06-02T12:00:00Z'),
    });
  });
  catalogueRatings.forEach((score, i) => {
    const id = jobIds[i];
    db.seed(`ratings/${id}`, {
      ratingId: id, jobId: id, artisanId: uid, clientId: 'client1',
      score, review: 'Catalogue job', createdAt: new Date('2026-06-02T12:00:00Z'),
    });
  });
  disputes.forEach((status) => {
    const id = uniq(`dsp_${uid}_`);
    db.seed(`disputes/${id}`, {
      jobId: jobIds[0] || 'jobx', clientId: 'client1', artisanId: uid, status,
      createdAt: new Date('2026-06-04T10:00:00Z'),
    });
  });
  for (let i = 0; i < favorites; i++) {
    db.seed(`favorites/fan${i}_${uid}`, {
      clientId: `fan${i}`, artisanId: uid, createdAt: new Date('2026-06-01T10:00:00Z'),
    });
  }
  return jobIds;
}

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Chidi' });
  db.seed('users/admin1', { uid: 'admin1', role: 'admin' });

  seedArtisan('trusted1');
  seedWork('trusted1', { completed: 10, ratings: [5, 5, 4, 5, 4] }); // avg 4.6
  seedArtisan('plain1');
  seedWork('plain1', { completed: 3, ratings: [5, 4] });
  seedArtisan('toppro1');
  seedWork('toppro1', {
    completed: 50,
    ratings: [...Array(14).fill(5), ...Array(6).fill(4)], // avg 4.7, 20 reviews
    responseMinutes: 60, responseSamples: 12,
  });
  seedArtisan('elite1');
  seedWork('elite1', {
    completed: 150,
    ratings: [...Array(40).fill(5), ...Array(10).fill(4)], // avg 4.8, 50 reviews
    responseMinutes: 30, responseSamples: 15,
    favorites: 12,
  });
  seedArtisan('unverified1', { isVerified: false, verified: false, verificationStatus: 'pending' });
  seedWork('unverified1', { completed: 200, ratings: Array(60).fill(5) });
  // Rating gap: plenty of jobs/reviews but 4.6 average stops at Trusted.
  seedArtisan('gap1');
  seedWork('gap1', { completed: 60, ratings: [...Array(12).fill(5), ...Array(8).fill(4)] }); // 4.6
  // Dispute rate exactly 10% is not below 10%; rejected disputes don't count.
  seedArtisan('disputed1');
  seedWork('disputed1', { completed: 10, ratings: [5, 5, 5, 5, 5], disputes: ['resolved_refund'] });
  seedArtisan('dismissed1');
  seedWork('dismissed1', { completed: 10, ratings: [5, 5, 5, 5, 5], disputes: ['rejected', 'withdrawn'] });
  // New account: everything met except 30-day age.
  seedArtisan('newbie1', { createdAt: new Date(Date.now() - 5 * 86400000) });
  seedWork('newbie1', { completed: 12, ratings: [5, 5, 5, 5, 5] });
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/artisans', require('../src/routes/artisans'));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use('/api/public', require('../src/routes/public'));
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
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.status, json, text };
}

test('tier computation: thresholds, cumulative gaps, unverified cap', async () => {
  assert.equal((await Trust.recompute('trusted1', { reason: 'test' })).tier, 'trusted');
  assert.equal((await Trust.recompute('plain1', { reason: 'test' })).tier, 'verified');
  assert.equal((await Trust.recompute('toppro1', { reason: 'test' })).tier, 'top_pro');
  assert.equal((await Trust.recompute('elite1', { reason: 'test' })).tier, 'elite');
  assert.equal((await Trust.recompute('unverified1', { reason: 'test' })).tier, 'unverified');
  assert.equal((await Trust.recompute('gap1', { reason: 'test' })).tier, 'trusted');
  assert.equal((await Trust.recompute('disputed1', { reason: 'test' })).tier, 'verified');
  assert.equal((await Trust.recompute('dismissed1', { reason: 'test' })).tier, 'trusted');
  const newbie = await Trust.recompute('newbie1', { reason: 'test' });
  assert.equal(newbie.tier, 'verified');
  const ageRow = newbie.next_tier.criteria.find((r) => r.id === 'account_age_days');
  assert.equal(ageRow.met, false);
  assert.equal(ageRow.required, 30);
  // Stored on the profile for cheap public reads.
  assert.equal(db.get('artisanProfiles/elite1').trustTier, 'elite');
  assert.ok(db.get('artisanProfiles/elite1').trustBadges.some((b) => b.id === 'client_favourite'));
});

test('demotion when criteria fail, with history and notification', async () => {
  seedArtisan('demote1');
  seedWork('demote1', { completed: 10, ratings: [5, 5, 5, 5, 5] });
  const beforeTier = await Trust.recompute('demote1', { reason: 'test' });
  assert.equal(beforeTier.tier, 'trusted');
  // A counted dispute pushes the rate to 10% — no longer below the limit.
  seedWork('demote1', { disputes: ['resolved_split'] });
  const afterTier = await Trust.recompute('demote1', { reason: 'dispute_resolved' });
  assert.equal(afterTier.tier, 'verified');
  const history = db.get('trustRecords/demote1').history;
  assert.ok(history.some((h) => h.from === 'trusted' && h.to === 'verified'
    && h.reason === 'dispute_resolved'));
  const notifications = [...db.store.entries()]
    .filter(([path, data]) => path.startsWith('notifications/')
      && data.recipient_uid === 'demote1' && data.type === 'trust_tier_changed');
  assert.ok(notifications.length >= 1, 'demotion notified in-app');
});

test('badges: criteria, on-time omitted without arrival data', async () => {
  seedArtisan('badge1');
  seedWork('badge1', {
    completed: 25, catalogue: 21,
    catalogueRatings: [5, 5, 5, 5, 4], // catalogue avg 4.8
    ratings: [5, 5, 5, 5, 5, 5, 5, 5, 5, 5], // highly rated (also overwrites first 10 rating docs)
    favorites: 3, repeat: 5,
    responseMinutes: 45, responseSamples: 10,
  });
  const trust = await Trust.recompute('badge1', { reason: 'test' });
  const earned = trust.earned_badges.map((b) => b.id);
  for (const id of ['id_verified', 'fast_responder', 'client_favourite', 'catalogue_pro', 'highly_rated']) {
    assert.ok(earned.includes(id), `${id} earned (got ${earned.join(',')})`);
  }
  assert.ok(!trust.badges.some((b) => b.id === 'on_time'), 'on_time omitted without arrival data');
  assert.ok(!earned.includes('background_checked'));

  seedArtisan('ontime1');
  seedWork('ontime1', {
    completed: 6, ratings: [5, 5, 5, 5, 5],
    scheduledArrivals: [-10, 0, 10, 15, 5, 90], // 5/6 within 15-min grace = 83% < 90%
  });
  const onTime = await Trust.recompute('ontime1', { reason: 'test' });
  const badge = onTime.badges.find((b) => b.id === 'on_time');
  assert.ok(badge, 'on_time appears once arrival data exists');
  assert.equal(badge.earned, false);
  assert.equal(badge.progress.on_time_samples ?? badge.progress.current, 6);

  seedArtisan('ontime2');
  seedWork('ontime2', {
    completed: 10, ratings: [5, 5, 5, 5, 5],
    scheduledArrivals: [0, 5, -5, 10, 0, 15, 0, 5, 0, 0], // 10/10 on time
  });
  const onTime2 = await Trust.recompute('ontime2', { reason: 'test' });
  assert.ok(onTime2.earned_badges.some((b) => b.id === 'on_time'));
});

test('background check: grant, public copy, expiry, revoke', async () => {
  const grant = await call('POST', '/api/admin/trust/trusted1/background-check', 'tok-admin', {
    check_type: 'NIN + guarantor + address visit',
    provider_note: 'Checked by Ops via SECRET_PROVIDER_X ref 99',
    expiry_months: 12,
  });
  assert.equal(grant.status, 200, grant.text);
  assert.equal(grant.json.data.background_check.active, true);

  // Public payload shows the badge with admin-attestation copy, never the note.
  const list = await call('GET', '/api/artisans?tier=trusted');
  const row = list.json.data.artisans.find((a) => a.uid === 'trusted1');
  const badge = row.trust_badges.find((b) => b.id === 'background_checked');
  assert.ok(badge, 'background_checked badge public');
  assert.match(badge.criteria, /recorded by Artiva admin/);
  assert.ok(!list.text.includes('SECRET_PROVIDER_X'), 'provider note never public');
  assert.ok(!list.text.includes('12345678901'), 'NIN never public');

  // Own view: check type/dates visible, provider note hidden.
  const own = await call('GET', '/api/artisans/me/trust', 'tok-trusted1');
  assert.equal(own.status, 200, own.text);
  assert.equal(own.json.data.trust.background_check.active, true);
  assert.ok(!own.text.includes('SECRET_PROVIDER_X'), 'provider note hidden from artisan');

  // Expiry: recompute 13 months later drops the badge.
  const future = new Date(Date.now() + 400 * 86400000);
  const expired = await Trust.recompute('trusted1', { reason: 'daily_cron', nowDate: future });
  assert.ok(!expired.earned_badges.some((b) => b.id === 'background_checked'));

  // Re-grant then revoke with reason; revoke without reason is rejected.
  await call('POST', '/api/admin/trust/trusted1/background-check', 'tok-admin', {
    check_type: 'NIN re-check', provider_note: 'internal',
  });
  const noReason = await call('POST', '/api/admin/trust/trusted1/background-check/revoke', 'tok-admin', {});
  assert.equal(noReason.status, 400);
  const revoked = await call('POST', '/api/admin/trust/trusted1/background-check/revoke', 'tok-admin', {
    reason: 'Guarantor withdrew',
  });
  assert.equal(revoked.status, 200, revoked.text);
  assert.equal(revoked.json.data.background_check.active, false);
  assert.ok(!revoked.json.data.trust.earned_badges.some((b) => b.id === 'background_checked'));

  // Non-admin cannot grant.
  const forbidden = await call('POST', '/api/admin/trust/plain1/background-check', 'tok-client', {
    check_type: 'x',
  });
  assert.equal(forbidden.status, 403);
});

test('tier override: set, internal-only detail, expiry, audit, unverified blocked', async () => {
  const set = await call('POST', '/api/admin/trust/plain1/tier-override', 'tok-admin', {
    tier: 'top_pro', reason: 'SECRET_OVERRIDE_REASON founding artisan', duration_days: 30,
  });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.json.data.trust.tier, 'top_pro');
  assert.equal(set.json.data.trust.computed_tier, 'verified');

  // Public + own views show the tier, never the override or its reason.
  const list = await call('GET', '/api/artisans?tier=top_pro');
  assert.ok(list.json.data.artisans.some((a) => a.uid === 'plain1'));
  assert.ok(!list.text.includes('SECRET_OVERRIDE_REASON'));
  const own = await call('GET', '/api/artisans/me/trust', 'tok-plain1');
  assert.equal(own.json.data.trust.tier, 'top_pro');
  assert.ok(!own.text.includes('SECRET_OVERRIDE_REASON'), 'override reason hidden from artisan');

  // Audit log records the action.
  const audit = [...db.store.entries()]
    .filter(([path, data]) => path.startsWith('trustAuditLog/')
      && data.artisanId === 'plain1' && data.action === 'tier_override_set');
  assert.equal(audit.length, 1);
  assert.equal(audit[0][1].actorUid, 'admin1');

  // Expiry: daily recompute after the window restores the computed tier.
  const future = new Date(Date.now() + 31 * 86400000);
  const result = await Trust.recomputeAll({ nowDate: future });
  assert.ok(result.processed >= 5);
  assert.equal(db.get('artisanProfiles/plain1').trustTier, 'verified');
  const history = db.get('trustRecords/plain1').history;
  assert.ok(history.some((h) => h.from === 'top_pro' && h.to === 'verified'));

  // Clear + validation.
  const cleared = await call('DELETE', '/api/admin/trust/plain1/tier-override', 'tok-admin', {
    reason: 'no longer needed',
  });
  assert.equal(cleared.status, 200, cleared.text);
  const unverified = await call('POST', '/api/admin/trust/unverified1/tier-override', 'tok-admin', {
    tier: 'elite', reason: 'trying',
  });
  assert.equal(unverified.status, 409);
  const noReason = await call('POST', '/api/admin/trust/plain1/tier-override', 'tok-admin', {
    tier: 'elite',
  });
  assert.equal(noReason.status, 400);
});

test('ranking boost: score weights and matching order', async () => {
  const baseScore = { avgRating: 4.5, completedJobs: 20, responseSpeedMinutes: 60, isVerified: true };
  const verified = MatchingService.calculatePriorityScore({ ...baseScore, trustTier: 'verified' });
  const trusted = MatchingService.calculatePriorityScore({ ...baseScore, trustTier: 'trusted' });
  const elite = MatchingService.calculatePriorityScore({ ...baseScore, trustTier: 'elite' });
  assert.ok(Math.abs((trusted - verified) - 0.03) < 0.0001);
  assert.ok(Math.abs((elite - verified) - 0.10) < 0.0001);

  // Same stats, different tier: elite artisan ranks first in matching.
  for (const [uid, tier] of [['rankverified', 'verified'], ['rankelite', 'elite']]) {
    seedArtisan(uid, {
      reputation_score: 4.5, completed_jobs: 20, trustTier: tier,
      location: 'Life Camp (Abuja)', location_details: 'Life Camp (Abuja)',
    });
  }
  db.seed('jobs/rankjob', {
    clientId: 'client1', trade: 'Plumbing', status: 'open',
    location: 'Life Camp (Abuja)', createdAt: new Date(),
  });
  const matches = await MatchingService.getMatchingArtisans('rankjob');
  const ids = matches.map((m) => m.artisan.uid);
  assert.ok(ids.indexOf('rankelite') < ids.indexOf('rankverified'),
    `elite ranks above verified (${ids.join(',')})`);
  assert.equal(matches.find((m) => m.artisan.uid === 'rankelite').artisan.trust_tier, 'elite');
});

test('filters and sort: artisans list + public directory', async () => {
  await Trust.recompute('elite1', { reason: 'test' });
  await Trust.recompute('trusted1', { reason: 'test' });
  const eliteOnly = await call('GET', '/api/artisans?tier=elite');
  assert.ok(eliteOnly.json.data.artisans.length >= 1);
  assert.ok(eliteOnly.json.data.artisans.every((a) => a.trust_tier === 'elite'));
  const badTier = await call('GET', '/api/artisans?tier=platinum');
  assert.equal(badTier.status, 400);

  const sorted = await call('GET', '/api/artisans?sort=tier&limit=100');
  const tiers = sorted.json.data.artisans.map((a) => Trust.tierRank(a.trust_tier));
  assert.deepEqual(tiers, [...tiers].sort((a, b) => b - a), 'tier sort descending');

  const directory = await call('GET', '/api/public/artisans?tier=elite&sort=tier');
  assert.equal(directory.status, 200, directory.text);
  assert.ok(directory.json.data.artisans.every((a) => a.trust_tier === 'elite'));
  assert.ok(directory.json.data.artisans[0].trust_badges.length > 0);
  assert.ok(!directory.text.includes('12 Secret Street'), 'no exact address in directory');
  assert.ok(!directory.text.includes('0123456789'), 'no bank details in directory');
});

test('admin overview: distribution, near promotion/demotion; analytics distribution', async () => {
  // Near promotion: 9/10 jobs, everything else met.
  seedArtisan('nearpro1');
  seedWork('nearpro1', { completed: 9, ratings: [5, 5, 5, 5, 5] });
  await Trust.recompute('nearpro1', { reason: 'test' });
  // Near demotion: trusted with rating exactly at the edge.
  seedArtisan('neardem1');
  seedWork('neardem1', { completed: 10, ratings: [5, 4, 5, 4, 4, 5] }); // avg 4.5
  await Trust.recompute('neardem1', { reason: 'test' });

  const overview = await call('GET', '/api/admin/trust', 'tok-admin');
  assert.equal(overview.status, 200, overview.text);
  const dist = overview.json.data.distribution;
  assert.ok(dist.elite >= 1 && dist.trusted >= 1 && dist.unverified >= 1);
  assert.ok(overview.json.data.near_promotion.some((r) => r.artisan_id === 'nearpro1'
    && r.next_tier === 'trusted'));
  assert.ok(overview.json.data.near_demotion.some((r) => r.artisan_id === 'neardem1'));

  const forbidden = await call('GET', '/api/admin/trust', 'tok-client');
  assert.equal(forbidden.status, 403);

  const analytics = await call('GET', '/api/admin/analytics', 'tok-admin');
  assert.equal(analytics.status, 200, analytics.text);
  assert.ok(analytics.json.data.kpis.trust_tier_distribution.elite >= 1);
  assert.ok(analytics.json.data.current.trust_tiers.trusted >= 1);
});
