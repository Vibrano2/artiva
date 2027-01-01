process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.FRONTEND_URL = 'https://artiva.example';
delete process.env.AI_JOB_HELPER_PROVIDER;
delete process.env.AI_JOB_HELPER_API_KEY;
delete process.env.AI_JOB_HELPER_MODEL;
delete process.env.ARTIVA_PRO_PRICE_KOBO;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const AiJobHelper = require('../src/services/aiJobHelper');

const USERS = {
  'tok-client': { uid: 'client1' },
  'tok-client2': { uid: 'client2' },
  'tok-a1': { uid: 'a1' },
  'tok-a2': { uid: 'a2' },
  'tok-owner': { uid: 'owner1' },
  'tok-viewer': { uid: 'viewer1' },
};
let db; let server; let base;

function artisan(uid, extra = {}) {
  db.seed(`users/${uid}`, { uid, role: 'artisan', first_name: uid.toUpperCase() });
  db.seed(`artisanProfiles/${uid}`, {
    uid, name: `${uid.toUpperCase()} Artisan`, trade: 'Electricians',
    services: ['Wiring', 'Inverter installation'], tagline: 'Careful wiring work',
    isVerified: true, is_available: true, available: true,
    reputation_score: 4.8, completed_jobs: 20, hourly_rate: 7000,
    location: { area: 'Life Camp', city: 'Abuja' },
    ...extra,
  });
}

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  AiJobHelper._resetForTests();
  db.seed('users/client1', {
    uid: 'client1', role: 'client', first_name: 'Ada',
    customerPreferences: { preferredTrades: ['Plumbers'], preferredTime: 'morning' },
  });
  db.seed('users/client2', { uid: 'client2', role: 'client', first_name: 'Grace' });
  db.seed('users/owner1', { uid: 'owner1', role: 'client', first_name: 'Owner' });
  db.seed('users/viewer1', { uid: 'viewer1', role: 'client', first_name: 'Viewer' });
  // a1: featured-eligible, with real stored coordinates near Life Camp.
  artisan('a1', { location: { area: 'Life Camp', city: 'Abuja', lat: 9.0765, lng: 7.3986 } });
  // a2: plumber, fewer jobs, no coordinates.
  artisan('a2', {
    trade: 'Plumbers', services: ['Leak repair'], reputation_score: 4.2, completed_jobs: 3,
  });
  artisan('demo1', { isDemo: true, isVerified: false, reputation_score: 5, completed_jobs: 99 });
  artisan('unv1', { isVerified: false, completed_jobs: 50, reputation_score: 5 });

  db.seed('catalogueServices/fix-leak', {
    title: 'Fix a leaking tap', trade: 'Plumbers', category: 'Plumbing',
    basePriceKobo: 1500000, durationMinutes: 60, active: true, sortOrder: 1,
    citiesServed: ['Abuja'], areasServed: [], inclusions: [], exclusions: [], addOns: [],
  });
  db.seed('catalogueServices/home-wiring', {
    title: 'Home wiring check', trade: 'Electricians', category: 'Electrical',
    basePriceKobo: 2500000, durationMinutes: 120, active: true, sortOrder: 2,
    citiesServed: ['Abuja'], areasServed: [], inclusions: [], exclusions: [], addOns: [],
  });

  // Loyalty + matching + payments fixtures.
  db.seed('jobs/job-done', {
    clientId: 'client1', artisanId: 'a1', trade: 'Electricians', title: 'Rewire flat',
    status: 'completed', escrowStatus: 'RELEASED', completedAt: new Date('2026-12-20T10:00:00Z'),
    budget: 50000, createdAt: new Date('2026-12-18T10:00:00Z'),
  });
  db.seed('jobs/job-demo-done', {
    clientId: 'client1', artisanId: 'demo1', trade: 'Electricians', title: 'Demo job',
    status: 'completed', escrowStatus: 'RELEASED', demoArtisan: true,
    completedAt: new Date('2026-12-21T10:00:00Z'), budget: 1000,
  });
  db.seed('jobs/job-refunded', {
    clientId: 'client1', artisanId: 'a1', trade: 'Electricians', title: 'Refunded job',
    status: 'completed', escrowStatus: 'REFUNDED', budget: 1000,
  });
  db.seed('users/referred1', {
    uid: 'referred1', role: 'client', referredByUid: 'client1',
    referralQualifiedAt: new Date('2026-12-22T10:00:00Z'),
    referralQualifyingJobId: 'job-done',
  });
  db.seed('jobs/job-open', {
    clientId: 'client1', artisanId: null, trade: 'Electricians', title: 'Fix sockets',
    description: 'Three sockets stopped working', status: 'open', escrowStatus: 'unfunded',
    budget: 30000, createdAt: new Date(),
  });
  db.seed('payments/pay-1', {
    reference: 'pay-1', jobId: 'job-done', clientId: 'client1', artisanId: 'a1',
    status: 'paid', escrowStatus: 'RELEASED', currency: 'NGN',
    amount: 50500, jobValue: 50000, platformFee: 500, commission: 5000,
    artisanLabor: 45000, grossTotalKobo: 5050000, cashPaidKobo: 5050000,
    createdAt: new Date('2026-12-18T11:00:00Z'), paidAt: new Date('2026-12-18T11:05:00Z'),
    releasedAt: new Date('2026-12-20T10:00:00Z'),
  });
  db.seed('walletLedger/led-1', {
    uid: 'client1', type: 'credit', amountKobo: 100000, signedKobo: 100000,
    source: 'referral_reward', reason: 'Referral reward', createdAt: new Date('2026-12-22T10:00:00Z'),
  });
  db.seed('walletLedger/led-2', {
    uid: 'client1', type: 'debit', amountKobo: 40000, signedKobo: -40000,
    source: 'checkout', reason: 'Wallet applied at checkout', createdAt: new Date('2026-12-23T10:00:00Z'),
  });
  db.seed('walletLots/lot-1', {
    uid: 'client1', source: 'referral_reward', originalKobo: 100000,
    remainingKobo: 60000, reservedKobo: 0, status: 'active', createdAt: new Date(),
  });

  // Organisation fixtures.
  db.seed('organizations/org1', {
    name: 'Estate Co', type: 'estate', ownerId: 'owner1', city: 'Abuja', status: 'active',
  });
  for (const [uid, role] of [['owner1', 'owner'], ['a1', 'member'], ['a2', 'member'], ['viewer1', 'viewer']]) {
    db.seed(`orgMembers/org1_${uid}`, { orgId: 'org1', uid, role, status: 'active' });
  }
  const scheduled = new Date(Date.now() + 2 * 24 * 3600 * 1000);
  db.seed('jobs/org-job-1', {
    clientId: 'owner1', artisanId: null, orgId: 'org1', trade: 'Electricians',
    title: 'Gate light repair', status: 'open', escrowStatus: 'unfunded', budget: 40000,
    scheduledFor: scheduled, durationMinutes: 120, createdAt: new Date(),
  });
  db.seed('jobs/org-job-held', {
    clientId: 'owner1', artisanId: 'a1', orgId: 'org1', trade: 'Electricians',
    title: 'Held job', status: 'matched', escrowStatus: 'HELD', budget: 40000,
    createdAt: new Date(),
  });
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/all-pages', require('../src/routes/allPages'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code, details: err.details,
  }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(method, path, token, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

test('discovery: categories, featured, popular, nearby only with real coords', async () => {
  seed();
  const anon = await call('GET', '/api/all-pages/discovery');
  assert.equal(anon.status, 200, JSON.stringify(anon.json));
  const d = anon.json.data;
  assert.ok(d.categories.some((c) => c.name === 'Plumbing'
    && c.subcategories.some((s) => s.name === 'Plumbers')));
  assert.deepEqual(d.featured.map((a) => a.id), ['a1'], 'demo/unverified never featured');
  assert.equal(d.popular[0].id, 'a1');
  assert.ok(!d.popular.some((a) => a.id === 'demo1'));
  assert.deepEqual(d.nearby, []);
  assert.equal(d.nearby_status, 'location_required');
  assert.deepEqual(d.recently_viewed, []);
  assert.ok(d.suggestions.length > 0);

  const near = await call('GET', '/api/all-pages/discovery?lat=9.0765&lng=7.3986&radius_km=10');
  assert.deepEqual(near.json.data.nearby.map((a) => a.id), ['a1'], 'only artisans with stored coords');
  assert.equal(near.json.data.nearby[0].distance_km, 0);
  assert.equal(near.json.data.nearby[0].location.lat, undefined, 'exact coords never exposed');
  assert.equal((await call('GET', '/api/all-pages/discovery?lat=999&lng=7')).status, 400);
});

test('discovery: recently viewed + recommended are own-account', async () => {
  seed();
  assert.equal((await call('POST', '/api/all-pages/discovery/recently-viewed', 'tok-client', { artisan_id: 'a1' })).status, 201);
  assert.equal((await call('POST', '/api/all-pages/recently-viewed', 'tok-client', { artisan_id: 'unv1' })).status, 404);
  const mine = await call('GET', '/api/all-pages/discovery', 'tok-client');
  assert.deepEqual(mine.json.data.recently_viewed.map((a) => a.id), ['a1']);
  // Preferred trade Plumbers recommends a2.
  assert.ok(mine.json.data.recommended.some((a) => a.id === 'a2'));
  const other = await call('GET', '/api/all-pages/discovery', 'tok-client2');
  assert.deepEqual(other.json.data.recently_viewed, []);
});

test('loyalty: derived from real completed jobs + qualified referrals, no cash promise', async () => {
  seed();
  const r = await call('GET', '/api/all-pages/loyalty', 'tok-client');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  // 10 (job-done) + 25 (referral); demo + refunded jobs earn nothing.
  assert.equal(r.json.data.points, 35);
  assert.equal(r.json.data.counts.completed_jobs, 1);
  assert.equal(r.json.data.counts.qualified_referrals, 1);
  assert.equal(r.json.data.rewards_history.length, 2);
  assert.equal(r.json.data.redemption_enabled, false);
  assert.equal(r.json.data.cash_value_kobo, 0);
  assert.match(r.json.data.note, /no cash value/);
  assert.equal((await call('GET', '/api/all-pages/loyalty')).status, 401);
});

test('AI: fail-closed without provider; explanation is deterministic', async () => {
  seed();
  const assistant = await call('POST', '/api/all-pages/ai/assistant', 'tok-client', {
    message: 'My kitchen tap is leaking badly',
  });
  assert.equal(assistant.status, 503);
  assert.equal(assistant.json.code, 'AI_NOT_CONFIGURED');
  const quote = await call('POST', '/api/all-pages/ai/quotation-draft', 'tok-a1', { job_id: 'job-open' });
  assert.equal(quote.status, 503);

  const expl = await call('POST', '/api/all-pages/ai/recommendation-explanation', 'tok-client', {
    job_id: 'job-done',
  });
  assert.equal(expl.status, 200, JSON.stringify(expl.json));
  assert.equal(expl.json.data.ai_used, false);
  assert.equal(expl.json.data.source, 'deterministic');
  assert.ok(expl.json.data.factors.some((f) => f.key === 'completed_jobs' && f.value === 20));
  assert.ok(expl.json.data.score > 0 && expl.json.data.score <= 1);
  // Another client cannot explain a job that is not theirs.
  assert.equal((await call('POST', '/api/all-pages/ai/recommendation-explanation', 'tok-client2', {
    job_id: 'job-done',
  })).status, 404);
});

test('AI quotation draft with provider: artisan review, totals from own line items', async () => {
  seed();
  process.env.AI_JOB_HELPER_PROVIDER = 'openai';
  process.env.AI_JOB_HELPER_API_KEY = 'test-key-not-real';
  process.env.AI_JOB_HELPER_MODEL = 'test-model';
  AiJobHelper._setProviderForTests(async () => ({
    trade: 'Electricians', title: 'Socket repair quotation',
    description: 'Replace three faulty sockets and test the circuit.',
    urgency: 'This Week', language: 'en', clarifying_questions: [],
  }));
  try {
    // Client cannot draft a quotation for their own job.
    assert.equal((await call('POST', '/api/all-pages/ai/quotation-draft', 'tok-client', {
      job_id: 'job-open',
    })).status, 403);
    db.seed('quoteInvites/job-open_a1', { jobId: 'job-open', artisanId: 'a1', status: 'invited' });
    const r = await call('POST', '/api/all-pages/ai/quotation-draft', 'tok-a1', {
      job_id: 'job-open',
      line_items: [
        { label: 'Socket replacement', quantity: 3, unit_price: 5000 },
        { label: 'Testing', unit_price_kobo: 200000 },
      ],
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.data.artisan_review_required, true);
    assert.equal(r.json.data.sent, false);
    assert.equal(r.json.data.draft.total_kobo, 1700000);
    const assistant = await call('POST', '/api/all-pages/ai/assistant', 'tok-client', {
      message: 'Three sockets in my flat stopped working',
    });
    assert.equal(assistant.status, 200, JSON.stringify(assistant.json));
    assert.equal(assistant.json.data.source, 'ai');
    assert.equal(assistant.json.data.never_auto_posts, true);
  } finally {
    AiJobHelper._resetForTests();
    delete process.env.AI_JOB_HELPER_PROVIDER;
    delete process.env.AI_JOB_HELPER_API_KEY;
    delete process.env.AI_JOB_HELPER_MODEL;
  }
});

test('featured info + eligibility; subscriptions from Pro config, no invented price', async () => {
  seed();
  const info = await call('GET', '/api/all-pages/featured', 'tok-a2');
  assert.equal(info.status, 200);
  assert.equal(info.json.data.purchasable, false);
  assert.equal(info.json.data.eligibility.eligible, false);
  assert.ok(info.json.data.eligibility.missing.includes('completed_jobs'));
  const eligible = await call('GET', '/api/all-pages/featured', 'tok-a1');
  assert.equal(eligible.json.data.eligibility.eligible, true);
  assert.equal(eligible.json.data.eligibility.currently_featured, true);

  const subs = await call('GET', '/api/all-pages/subscriptions', 'tok-a1');
  assert.equal(subs.status, 200, JSON.stringify(subs.json));
  const pro = subs.json.data.plans.find((p) => p.id === 'pro');
  assert.equal(pro.price_kobo, null, 'owner price unset = null, never invented');
  assert.equal(pro.subscribe_enabled, false);
  assert.equal(subs.json.data.current.plan, 'free');
  assert.equal(subs.json.data.manage.can_cancel, false);
  assert.equal((await call('GET', '/api/all-pages/subscriptions/plans')).status, 200);
  assert.equal((await call('POST', '/api/all-pages/subscriptions/cancel', 'tok-a1', {})).status, 409);
});

test('business: team calendar, assign/reassign rules, availability permissions', async () => {
  seed();
  // Non-member sees nothing.
  assert.equal((await call('GET', '/api/all-pages/business/org1/team-calendar', 'tok-client')).status, 404);
  const cal = await call('GET', '/api/all-pages/business/org1/team-calendar', 'tok-viewer');
  assert.equal(cal.status, 200, JSON.stringify(cal.json));
  assert.equal(cal.json.data.events.length, 1);
  assert.equal(cal.json.data.team.length, 4);

  // Viewer cannot assign; owner can.
  assert.equal((await call('POST', '/api/all-pages/business/org1/assign', 'tok-viewer', {
    job_id: 'org-job-1', artisan_id: 'a1',
  })).status, 403);
  const assigned = await call('POST', '/api/all-pages/business/org1/assign', 'tok-owner', {
    job_id: 'org-job-1', artisan_id: 'a1',
  });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.json));
  assert.equal(assigned.json.data.job.artisan_id, 'a1');
  assert.equal(assigned.json.data.job.status, 'matched');
  // Reassign needs a reason, then works while escrow is unfunded.
  assert.equal((await call('POST', '/api/all-pages/business/org1/reassign', 'tok-owner', {
    job_id: 'org-job-1', artisan_id: 'a2',
  })).status, 400);
  const moved = await call('POST', '/api/all-pages/business/org1/reassign', 'tok-owner', {
    job_id: 'org-job-1', artisan_id: 'a2', reason: 'a1 is on another estate job',
  });
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  assert.equal(moved.json.data.previous_artisan_id, 'a1');
  // Escrow-held job cannot change artisan.
  assert.equal((await call('POST', '/api/all-pages/business/org1/reassign', 'tok-owner', {
    job_id: 'org-job-held', artisan_id: 'a2', reason: 'swap',
  })).status, 409);
  // Assignee must be an org member.
  assert.equal((await call('POST', '/api/all-pages/business/org1/assign', 'tok-owner', {
    job_id: 'org-job-1', artisan_id: 'demo1',
  })).status, 404);

  // Availability: member sets own, not another member's; owner sets any.
  const own = await call('PUT', '/api/all-pages/business/org1/availability', 'tok-a1', {
    weekly: { mon: [{ start: '08:00', end: '17:00' }] }, blocked_dates: [],
  });
  assert.equal(own.status, 200, JSON.stringify(own.json));
  assert.equal((await call('PUT', '/api/all-pages/business/org1/availability', 'tok-a1', {
    member_uid: 'a2', weekly: {},
  })).status, 403);
  assert.equal((await call('PUT', '/api/all-pages/business/org1/availability', 'tok-owner', {
    member_uid: 'a2', weekly: { tue: [{ start: '09:00', end: '12:00' }] },
  })).status, 200);
  const all = await call('GET', '/api/all-pages/business/org1/availability', 'tok-viewer');
  assert.equal(all.json.data.availability.length, 4);
  assert.equal(all.json.data.availability.find((a) => a.member_uid === 'a1').source, 'organisation');
});

test('business: locations + services CRUD with org permission', async () => {
  seed();
  assert.equal((await call('POST', '/api/all-pages/business/org1/locations', 'tok-viewer', {
    name: 'Main gate', city: 'Abuja',
  })).status, 403);
  const loc = await call('POST', '/api/all-pages/business/org1/locations', 'tok-owner', {
    name: 'Main estate office', address: '1 Estate Way', area: 'Life Camp', city: 'Abuja',
    lat: 9.0765, lng: 7.3986, opening_hours: { mon: '08:00-17:00' },
  });
  assert.equal(loc.status, 201, JSON.stringify(loc.json));
  const locId = loc.json.data.location.id;
  assert.equal(loc.json.data.location.is_primary, true);
  assert.equal((await call('POST', '/api/all-pages/business/org1/locations', 'tok-owner', {
    name: 'Bad coords', city: 'Abuja', lat: 999, lng: 7,
  })).status, 400);
  const updated = await call('PATCH', `/api/all-pages/business/org1/locations/${locId}`, 'tok-owner', {
    area: 'Gwarinpa',
  });
  assert.equal(updated.json.data.location.area, 'Gwarinpa');
  assert.equal(updated.json.data.location.name, 'Main estate office');

  const svc = await call('POST', '/api/all-pages/business/org1/services', 'tok-owner', {
    name: 'Gate light maintenance', trade: 'Electricians', price: 25000,
    duration_minutes: 90, location_ids: [locId],
  });
  assert.equal(svc.status, 201, JSON.stringify(svc.json));
  assert.equal(svc.json.data.service.price_kobo, 2500000);
  const svcId = svc.json.data.service.id;
  assert.equal((await call('POST', '/api/all-pages/business/org1/services', 'tok-owner', {
    name: 'Bad location', trade: 'Electricians', location_ids: ['loc_missing'],
  })).status, 404);
  const quoteSvc = await call('POST', '/api/all-pages/business/org1/services', 'tok-owner', {
    name: 'Full rewiring', trade: 'Electricians',
  });
  assert.equal(quoteSvc.json.data.service.price_kobo, null);
  assert.equal(quoteSvc.json.data.service.price_note, 'Price on quotation');

  assert.equal((await call('GET', '/api/all-pages/business/org1/services', 'tok-viewer')).json.count, 2);
  assert.equal((await call('DELETE', `/api/all-pages/business/org1/services/${svcId}`, 'tok-owner')).status, 200);
  assert.equal((await call('GET', '/api/all-pages/business/org1/services', 'tok-owner')).json.count, 1);
  assert.equal((await call('GET', '/api/all-pages/business/org1/services?include_archived=true', 'tok-owner')).json.count, 2);
  assert.equal((await call('DELETE', `/api/all-pages/business/org1/locations/${locId}`, 'tok-owner')).status, 200);
  assert.equal((await call('GET', '/api/all-pages/business/org1/locations', 'tok-owner')).json.count, 0);
  // Cross-org / non-member access is not found.
  assert.equal((await call('GET', `/api/all-pages/business/org1/locations/${locId}`, 'tok-client')).status, 404);
});

test('calendar: holidays + block ranges block matching dates, own only', async () => {
  seed();
  const future = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const future2 = new Date(Date.now() + 9 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  assert.equal((await call('GET', '/api/all-pages/calendar/holidays', 'tok-client')).status, 403);
  const holiday = await call('POST', '/api/all-pages/calendar/holidays', 'tok-a1', {
    title: 'Family holiday', date: future,
  });
  assert.equal(holiday.status, 201, JSON.stringify(holiday.json));
  assert.ok(holiday.json.data.holiday.blocked_dates.includes(future));
  assert.ok(db.get('privateArtisans/a1').calendarBlockDates.includes(future));

  const block = await call('POST', '/api/all-pages/calendar/block-ranges', 'tok-a1', {
    title: 'Training', start_date: future, end_date: future2,
  });
  assert.equal(block.status, 201, JSON.stringify(block.json));
  assert.equal(block.json.data.block_range.days, 3);
  assert.equal((await call('POST', '/api/all-pages/calendar/block-ranges', 'tok-a1', {
    start_date: '2020-01-01', end_date: '2020-01-02',
  })).status, 400);

  const list = await call('GET', '/api/all-pages/calendar/holidays', 'tok-a1');
  assert.equal(list.json.count, 1);
  assert.match(list.json.data.note, /no dates are invented/);
  // Another artisan cannot delete it.
  const holidayId = holiday.json.data.holiday.id;
  assert.equal((await call('DELETE', `/api/all-pages/calendar/holidays/${holidayId}`, 'tok-a2')).status, 404);
  assert.equal((await call('DELETE', `/api/all-pages/calendar/holidays/${holidayId}`, 'tok-a1')).status, 200);
  // Block range still covers the date after the holiday is removed.
  assert.ok(db.get('privateArtisans/a1').calendarBlockDates.includes(future));
  const blockId = block.json.data.block_range.id;
  assert.equal((await call('DELETE', `/api/all-pages/calendar/block-ranges/${blockId}`, 'tok-a1')).status, 200);
  assert.deepEqual(db.get('privateArtisans/a1').calendarBlockDates, []);
});

test('wallet statement + payments history/details are own only', async () => {
  seed();
  const stmt = await call('GET', '/api/all-pages/wallet/statement', 'tok-client');
  assert.equal(stmt.status, 200, JSON.stringify(stmt.json));
  assert.equal(stmt.json.data.totals.credits_kobo, 100000);
  assert.equal(stmt.json.data.totals.debits_kobo, -40000);
  assert.equal(stmt.json.data.totals.net_kobo, 60000);
  assert.equal(stmt.json.data.balances.available_kobo, 60000);
  assert.equal(stmt.json.data.entries.length, 2);

  const history = await call('GET', '/api/all-pages/payments/history', 'tok-client');
  assert.equal(history.json.data.pagination.total, 1);
  assert.equal(history.json.data.payments[0].reference, 'pay-1');
  assert.equal(history.json.data.payments[0].role, 'client');
  const artisanHistory = await call('GET', '/api/all-pages/payments/history', 'tok-a1');
  assert.equal(artisanHistory.json.data.payments[0].role, 'artisan');
  const details = await call('GET', '/api/all-pages/payments/details/pay-1', 'tok-client');
  assert.equal(details.status, 200);
  assert.equal(details.json.data.job.id, 'job-done');
  assert.ok(details.json.data.timeline.some((e) => e.event === 'released'));
  assert.equal((await call('GET', '/api/all-pages/payments/details/pay-1', 'tok-client2')).status, 404);
  assert.equal((await call('GET', '/api/all-pages/payments/history', 'tok-client2')).json.data.pagination.total, 0);
});

test('matching explanation: deterministic candidates, participant only', async () => {
  seed();
  const r = await call('GET', '/api/all-pages/matching/explanation/job-open', 'tok-client');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.data.ai_used, false);
  assert.ok(r.json.data.top_candidates.some((c) => c.artisan.id === 'a1'));
  assert.ok(!r.json.data.top_candidates.some((c) => c.artisan.id === 'unv1'));
  assert.equal((await call('GET', '/api/all-pages/matching/explanation/job-open', 'tok-client2')).status, 404);
  const done = await call('GET', '/api/all-pages/matching/explanation/job-done', 'tok-a1');
  assert.equal(done.json.data.assigned_artisan_id, 'a1');
  assert.ok(done.json.data.assigned_explanation.factors.length >= 5);
});

test('compatibility aliases: calendar/blocks, payments/:id, business ?orgId=', async () => {
  seed();
  const future = new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const block = await call('POST', '/api/all-pages/calendar/blocks', 'tok-a1', {
    date: future, start_time: '09:00', end_time: '12:00', reason: 'Family event',
  });
  assert.equal(block.status, 201, JSON.stringify(block.json));
  assert.equal(block.json.data.block.start_time, '09:00');
  assert.equal((await call('GET', '/api/all-pages/calendar/blocks', 'tok-a1')).json.count, 1);
  assert.equal((await call('GET', '/api/all-pages/payments/pay-1', 'tok-client')).status, 200);
  assert.equal((await call('GET', '/api/all-pages/business/calendar?orgId=org1', 'tok-owner')).status, 200);
  assert.equal((await call('GET', '/api/all-pages/business/services?orgId=org1', 'tok-viewer')).status, 200);
  assert.equal((await call('GET', '/api/all-pages/business/calendar?orgId=org1', 'tok-client')).status, 404);
});
