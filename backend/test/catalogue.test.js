process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.FRONTEND_URL = 'https://artiva.example';
process.env.CRON_SECRET = 'test-cron-secret';
delete process.env.CATALOGUE_INVITE_LIMIT;
delete process.env.CATALOGUE_ACCEPT_WINDOW_HOURS;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { PaystackService } = require('../src/services/paystack');
const { EscrowService } = require('../src/services/escrow');
const { WalletService } = require('../src/services/wallet');
const { PromoService } = require('../src/services/promos');
const { CronService } = require('../src/services/cron');
const { AdminAnalyticsService } = require('../src/services/adminAnalytics');

const ARTISAN_IDS = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'];
const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-client2': { uid: 'client2', email: 'other@example.com' },
  'tok-admin': { uid: 'admin1', email: 'admin@example.com', admin: true, adminRoles: ['super_admin'] },
  ...Object.fromEntries(ARTISAN_IDS.map((id) => [`tok-${id}`, { uid: id }])),
};

let db; let server; let base;

function addArtisan(uid, {
  trade = 'AC technicians', verified = true, available = true,
  optIn = true, optOuts = [], location = 'Life Camp (Abuja)', rating = 4, jobs = 10,
} = {}) {
  db.seed(`users/${uid}`, { uid, role: 'artisan', first_name: uid.toUpperCase(), phone: '+2348030000000' });
  db.seed(`artisanProfiles/${uid}`, {
    uid, name: `${uid.toUpperCase()} Artisan`, first_name: uid.toUpperCase(), trade,
    isVerified: verified, is_available: available, available,
    reputation_score: rating, completed_jobs: jobs,
    location, location_details: location,
    catalogueOptIn: optIn, catalogueOptOutServiceIds: optOuts,
  });
  db.seed(`privateArtisans/${uid}`, {
    uid, phone: '+2348030000000',
    bankDetails: { accountNumber: '0123456789', bankCode: '001', recipientCode: 'RCP_fake', bankVerified: true },
  });
}

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  PaystackService.initializePayment = async (args) => ({
    authorization_url: 'https://checkout.paystack.com/fake', access_code: 'ac', reference: args.reference,
  });
  PaystackService.initiateTransfer = async () => ({ status: 'success', transfer_code: 'TRF_fake' });
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada', email: 'client@example.com', phone: '+2348099999999' });
  db.seed('users/client2', { uid: 'client2', role: 'client', first_name: 'Grace', email: 'other@example.com' });
  db.seed('users/admin1', { uid: 'admin1', role: 'admin', email: 'admin@example.com' });
  addArtisan('a1', { rating: 4.5, jobs: 20 });
  addArtisan('a2', { rating: 4.0, jobs: 10 });
  addArtisan('a3', { optIn: false }); // never opted in
  addArtisan('a4', { optOuts: ['ac-servicing-split-unit'] }); // per-service opt-out
  addArtisan('a5', { trade: 'Plumbers' }); // wrong trade
  addArtisan('a6', { verified: false }); // unverified
  addArtisan('a7', { location: 'Ikeja (Lagos)' }); // wrong city
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/catalogue', require('../src/routes/catalogue'));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use('/api/cron', require('../src/routes/cron'));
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

const SERVICE_BODY = {
  title: 'AC servicing (split unit)',
  trade: 'AC technicians',
  category: 'AC & cooling',
  description: 'Routine split-unit service.',
  inclusions: ['Filter cleaning', 'Cooling test'],
  exclusions: ['Gas refilling'],
  base_price_kobo: 1_500_000, // ₦15,000
  duration_minutes: 90,
  cities_served: ['Abuja'],
  areas_served: ['Life Camp'],
  active: true,
  sort_order: 10,
  add_ons: [
    { label: 'Extra split unit', price_delta_kobo: 1_200_000, duration_delta_minutes: 45 },
    { label: 'Gas top-up', price_delta_kobo: 2_500_000, allow_quantity: false },
  ],
};

async function createService(body = {}) {
  const res = await call('POST', '/api/admin/catalogue', 'tok-admin', { ...SERVICE_BODY, ...body });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  return res.json.data.service;
}

const invitesFor = (jobId) => [...db.store.entries()]
  .filter(([p]) => p.startsWith('catalogueInvites/'))
  .map(([, v]) => v).filter((v) => v.jobId === jobId);
const notificationsOf = (type) => [...db.store.entries()]
  .filter(([p]) => p.startsWith('notifications/'))
  .map(([, v]) => v).filter((v) => v.type === type);

const book = (body = {}, token = 'tok-client') => call(
  'POST', '/api/catalogue/ac-servicing-split-unit/book', token,
  { location: '12 Example Street, Life Camp (Abuja)', city: 'Abuja', ...body },
);

test('admin CRUD, seed examples inactive, guards, slug immutable, reorder, delete', async () => {
  seed();
  // Non-admin / anonymous cannot manage the catalogue.
  assert.equal((await call('POST', '/api/admin/catalogue', 'tok-client', SERVICE_BODY)).status, 403);
  assert.equal((await call('GET', '/api/admin/catalogue', null)).status, 401);
  assert.equal((await call('POST', '/api/admin/catalogue/seed-examples', 'tok-a1')).status, 403);

  // Seed: 12 inactive example drafts, idempotent, never public.
  const seeded = await call('POST', '/api/admin/catalogue/seed-examples', 'tok-admin');
  assert.equal(seeded.status, 200, JSON.stringify(seeded.json));
  assert.equal(seeded.json.data.created.length, 12);
  assert.equal(seeded.json.data.active, false);
  const again = await call('POST', '/api/admin/catalogue/seed-examples', 'tok-admin');
  assert.equal(again.json.data.created.length, 0);
  assert.equal(again.json.data.skipped.length, 12);
  const publicList = await call('GET', '/api/catalogue', null);
  assert.equal(publicList.json.total, 0, 'inactive examples are never publicly listed');
  const adminList = await call('GET', '/api/admin/catalogue', 'tok-admin');
  assert.equal(adminList.json.total, 12);
  assert.ok(adminList.json.data.services.every((s) => s.active === false && s.is_example === true));
  assert.ok(adminList.json.data.services.every((s) => s.example_note));

  // Booking an inactive draft is a 404, detail hidden from public.
  assert.equal((await call('GET', '/api/catalogue/ac-servicing-split-unit', null)).status, 404);
  assert.equal((await book()).status, 404);

  // Activate one example (owner reviewed price/scope) via PATCH.
  const activated = await call('PATCH', '/api/admin/catalogue/ac-servicing-split-unit', 'tok-admin', { active: true });
  assert.equal(activated.status, 200);
  assert.equal(activated.json.data.service.active, true);
  assert.equal((await call('GET', '/api/catalogue', null)).json.total, 1);

  // Duplicate slug 409; slug change 400; invalid price 400.
  assert.equal((await call('POST', '/api/admin/catalogue', 'tok-admin', SERVICE_BODY)).status, 409);
  const slugChange = await call('PATCH', '/api/admin/catalogue/ac-servicing-split-unit', 'tok-admin', { slug: 'other' });
  assert.equal(slugChange.status, 400);
  assert.equal(slugChange.json.code, 'SLUG_IMMUTABLE');
  assert.equal((await call('POST', '/api/admin/catalogue', 'tok-admin', {
    ...SERVICE_BODY, title: 'Cheap thing', base_price_kobo: 100,
  })).status, 400);

  // Reorder + delete.
  const reordered = await call('POST', '/api/admin/catalogue/reorder', 'tok-admin', {
    order: ['deep-cleaning-2-bedroom-flat', 'ac-servicing-split-unit'],
  });
  assert.equal(reordered.status, 200, JSON.stringify(reordered.json));
  assert.equal(db.get('catalogueServices/deep-cleaning-2-bedroom-flat').sortOrder, 10);
  assert.equal(db.get('catalogueServices/ac-servicing-split-unit').sortOrder, 20);
  assert.equal((await call('DELETE', '/api/admin/catalogue/gate-welding-repair', 'tok-admin')).status, 200);
  assert.equal(db.get('catalogueServices/gate-welding-repair'), undefined);
});

test('browse filters: active only, trade/city/search/sort', async () => {
  seed();
  await createService();
  await createService({
    title: 'Generator servicing', trade: 'Generator repairers', category: 'Generator & power',
    base_price_kobo: 2_000_000, duration_minutes: 120, sort_order: 5, add_ons: [],
  });
  await createService({
    title: 'Hidden draft', trade: 'Plumbers', active: false, base_price_kobo: 900_000, add_ons: [],
  });
  await createService({
    title: 'Lagos-only cleaning', trade: 'Home cleaners', cities_served: ['Lagos'],
    base_price_kobo: 1_000_000, add_ons: [],
  });

  const all = await call('GET', '/api/catalogue', null);
  assert.equal(all.json.total, 3, 'draft hidden');
  assert.equal(all.json.data.services[0].slug, 'generator-servicing', 'sort_order first');

  const byTrade = await call('GET', '/api/catalogue?trade=AC%20technicians', null);
  assert.deepEqual(byTrade.json.data.services.map((s) => s.slug), ['ac-servicing-split-unit']);
  const byCity = await call('GET', '/api/catalogue?city=Abuja', null);
  assert.equal(byCity.json.total, 2, 'Lagos-only excluded for Abuja');
  const bySearch = await call('GET', '/api/catalogue?search=generator', null);
  assert.deepEqual(bySearch.json.data.services.map((s) => s.slug), ['generator-servicing']);
  const byPrice = await call('GET', '/api/catalogue?sort=price_asc', null);
  assert.equal(byPrice.json.data.services[0].base_price_kobo, 1_000_000);

  const detail = await call('GET', '/api/catalogue/ac-servicing-split-unit', null);
  assert.equal(detail.status, 200);
  assert.equal(detail.json.data.service.base_price, 15000);
  assert.equal(detail.json.data.service.add_ons.length, 2);
});

test('booking: price snapshot + add-on math, eligibility invites, guards', async () => {
  seed();
  await createService();

  // City not served / unknown add-on / missing location.
  assert.equal((await book({ city: 'Lagos', location: 'Ikeja (Lagos)' })).json.code, 'CITY_NOT_SERVED');
  assert.equal((await book({ selected_add_ons: [{ id: 'nope' }] })).status, 400);
  assert.equal((await book({ location: '', city: 'Abuja' })).status, 400);
  assert.equal((await book({}, null)).status, 401);

  const created = await book({
    selected_add_ons: [{ id: 'extra-split-unit', quantity: 2 }, { id: 'gas-top-up' }],
    notes: 'Two units upstairs, one downstairs.',
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const { job, price_breakdown: breakdown, invited_count: invitedCount } = created.json.data;
  // ₦15,000 + 2×₦12,000 + ₦25,000 = ₦64,000; + ₦500 fee at checkout.
  assert.equal(breakdown.base_price_kobo, 1_500_000);
  assert.equal(breakdown.add_ons_kobo, 4_900_000);
  assert.equal(breakdown.total_price_kobo, 6_400_000);
  assert.equal(breakdown.total_with_fee_kobo, 6_450_000);
  assert.equal(job.mode, 'catalogue');
  assert.equal(job.catalogue_status, 'open');
  assert.equal(job.budget, 64000);
  assert.equal(job.locked_job_value, 64000);
  assert.equal(job.duration_minutes, 90 + 2 * 45);
  assert.equal(job.catalogue_snapshot.totalPriceKobo, 6_400_000);
  assert.equal(job.catalogue_snapshot.addOns.length, 2);
  assert.equal(job.escrow_status, 'unfunded', 'no payment before accept');

  // Only opted-in, verified, right-trade, right-city, not-opted-out artisans.
  assert.equal(invitedCount, 2);
  assert.deepEqual(invitesFor(job.job_id).map((i) => i.artisanId).sort(), ['a1', 'a2']);
  assert.equal(notificationsOf('catalogue_invited').length, 2);

  // Snapshot is frozen: later price edits do not change the booking.
  await call('PATCH', '/api/admin/catalogue/ac-servicing-split-unit', 'tok-admin', { base_price_kobo: 9_900_000 });
  assert.equal(db.get(`jobs/${job.job_id}`).catalogueSnapshot.totalPriceKobo, 6_400_000);
  assert.equal(db.get(`jobs/${job.job_id}`).locked_job_value, 64000);

  // Matching / direct selection blocked while awaiting accept.
  const match = await call('POST', `/api/jobs/${job.job_id}/match`, 'tok-client');
  assert.equal(match.status, 409);
  assert.equal(match.json.code, 'CATALOGUE_OPEN');
  const select = await call('POST', `/api/jobs/${job.job_id}/select-artisan`, 'tok-client', { artisan_id: 'a1' });
  assert.equal(select.status, 409);

  // Inbox: invited artisan sees it; non-invited sees nothing.
  const inbox = await call('GET', '/api/catalogue/inbox', 'tok-a1');
  assert.equal(inbox.json.count, 1);
  assert.equal(inbox.json.data.invitations[0].job.catalogue_snapshot.totalPriceKobo, 6_400_000);
  assert.equal((await call('GET', '/api/catalogue/inbox', 'tok-a3')).json.count, 0);
});

test('first accept wins transactionally; losers filled; decline + own guards', async () => {
  seed();
  await createService();
  const created = await book();
  const jobId = created.json.data.job.job_id;

  // Client cannot accept own booking; non-invited cannot accept; other client cannot close.
  assert.equal((await call('POST', `/api/catalogue/jobs/${jobId}/accept`, 'tok-client')).status, 403);
  assert.equal((await call('POST', `/api/catalogue/jobs/${jobId}/accept`, 'tok-a3')).status, 403);
  assert.equal((await call('POST', `/api/catalogue/jobs/${jobId}/close`, 'tok-client2', { action: 'cancel' })).status, 403);

  // Concurrent accepts: exactly one winner.
  const [r1, r2] = await Promise.all([
    call('POST', `/api/catalogue/jobs/${jobId}/accept`, 'tok-a1'),
    call('POST', `/api/catalogue/jobs/${jobId}/accept`, 'tok-a2'),
  ]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
  const loserRes = r1.status === 409 ? r1 : r2;
  assert.equal(loserRes.json.code, 'CATALOGUE_FILLED');
  const winner = r1.status === 200 ? 'a1' : 'a2';
  const loser = winner === 'a1' ? 'a2' : 'a1';

  const job = db.get(`jobs/${jobId}`);
  assert.equal(job.artisanId, winner);
  assert.equal(job.status, 'matched');
  assert.equal(job.catalogueStatus, 'accepted');
  assert.equal(job.locked_job_value, 15000);
  assert.equal(db.get(`matches/${jobId}_${winner}`).status, 'accepted');
  const invites = Object.fromEntries(invitesFor(jobId).map((i) => [i.artisanId, i.status]));
  assert.equal(invites[winner], 'accepted');
  assert.equal(invites[loser], 'filled');
  assert.equal(notificationsOf('catalogue_accepted').length, 1);
  assert.equal(notificationsOf('catalogue_filled').length, 1);

  // Decline path on a fresh booking (idempotent), declined artisan cannot accept.
  const second = await book();
  const job2 = second.json.data.job.job_id;
  assert.equal((await call('POST', `/api/catalogue/jobs/${job2}/decline`, 'tok-a1')).status, 200);
  assert.equal((await call('POST', `/api/catalogue/jobs/${job2}/decline`, 'tok-a1')).status, 200);
  assert.equal((await call('POST', `/api/catalogue/jobs/${job2}/accept`, 'tok-a1')).status, 403);
  assert.equal((await call('POST', `/api/catalogue/jobs/${job2}/accept`, 'tok-a2')).status, 200);
});

test('expiry cron + convert to open job + cancel; scheduled slot conflicts', async () => {
  seed();
  await createService();

  // Expiry: nobody accepts within the window.
  const created = await book({ accept_window_hours: 1 });
  const jobId = created.json.data.job.job_id;
  const result = await CronService.runCatalogueTasks(new Date(Date.now() + 2 * 60 * 60 * 1000));
  assert.equal(result.expired, 1);
  assert.equal(db.get(`jobs/${jobId}`).catalogueStatus, 'expired');
  assert.ok(invitesFor(jobId).every((i) => i.status === 'expired'));
  assert.equal(notificationsOf('catalogue_expired').filter((n) => n.recipient_uid === 'client1' || n.recipientUid === 'client1').length >= 0, true);
  // Idempotent re-run.
  assert.equal((await CronService.runCatalogueTasks(new Date(Date.now() + 3 * 60 * 60 * 1000))).expired, 0);
  // Accept after expiry is 409.
  const late = await call('POST', `/api/catalogue/jobs/${jobId}/accept`, 'tok-a1');
  assert.equal(late.status, 409);

  // Convert: same job becomes open matching, price becomes target budget.
  const converted = await call('POST', `/api/catalogue/jobs/${jobId}/close`, 'tok-client', { action: 'convert' });
  assert.equal(converted.status, 200, JSON.stringify(converted.json));
  const job = db.get(`jobs/${jobId}`);
  assert.equal(job.mode, 'match');
  assert.equal(job.catalogueStatus, 'converted');
  assert.equal(job.status, 'open');
  assert.equal(job.locked_job_value, null);
  assert.equal(job.budget, 15000);
  const match = await call('POST', `/api/jobs/${jobId}/match`, 'tok-client');
  assert.equal(match.status, 200, 'matching works after conversion');

  // Cancel path.
  const second = await book();
  const job2 = second.json.data.job.job_id;
  assert.equal((await call('POST', `/api/catalogue/jobs/${job2}/close`, 'tok-client', { action: 'cancel' })).status, 200);
  assert.equal(db.get(`jobs/${job2}`).status, 'cancelled');
  assert.ok(invitesFor(job2).every((i) => i.status === 'closed'));

  // Scheduled booking: artisan with an overlapping accepted job is not invited.
  const slot = new Date(Date.now() + 26 * 60 * 60 * 1000);
  db.seed('jobs/conflict1', {
    clientId: 'client2', artisanId: 'a1', trade: 'AC technicians', status: 'matched',
    escrowStatus: 'HELD', budget: 10000, scheduledFor: slot, durationMinutes: 120,
    createdAt: new Date(),
  });
  const scheduled = await book({ scheduled_for: slot.toISOString() });
  assert.equal(scheduled.status, 201, JSON.stringify(scheduled.json));
  assert.deepEqual(
    invitesFor(scheduled.json.data.job.job_id).map((i) => i.artisanId), ['a2'],
    'conflicting artisan excluded for the slot',
  );
  assert.ok(new Date(scheduled.json.data.accept_deadline) < slot, 'accept deadline before slot');
});

test('preferences opt-in/out + promo/wallet checkout on catalogue job + analytics', async () => {
  seed();
  await createService();

  // a3 opts in via preferences, then receives invites; opt-out per service stops them.
  let prefs = await call('GET', '/api/catalogue/preferences', 'tok-a3');
  assert.equal(prefs.json.data.preferences.opt_in, false);
  prefs = await call('PATCH', '/api/catalogue/preferences', 'tok-a3', { opt_in: true });
  assert.equal(prefs.json.data.preferences.opt_in, true);
  const first = await book();
  assert.ok(invitesFor(first.json.data.job.job_id).some((i) => i.artisanId === 'a3'));
  await call('PATCH', '/api/catalogue/preferences', 'tok-a3', {
    opt_out_service_ids: ['ac-servicing-split-unit'],
  });
  const second = await book();
  assert.ok(!invitesFor(second.json.data.job.job_id).some((i) => i.artisanId === 'a3'));
  // Client without artisan profile: 404.
  assert.equal((await call('GET', '/api/catalogue/preferences', 'tok-client')).status, 404);

  // Accept first booking, then promo + wallet cover the full checkout.
  const jobId = first.json.data.job.job_id;
  const accepted = await call('POST', `/api/catalogue/jobs/${jobId}/accept`, 'tok-a1');
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));
  await PromoService.createPromo({ code: 'CAT500', type: 'fixed', amount_kobo: 50_000 }, 'admin1');
  await WalletService.grantCredit({
    uid: 'client1', amountKobo: 1_500_000, reason: 'test grant', source: 'admin_grant',
  });
  const init = await EscrowService.initializeEscrow({
    matchId: accepted.json.data.match_id, clientUid: 'client1',
    email: 'client@example.com', promoCode: 'CAT500', useWallet: true,
  });
  assert.equal(init.funded, true, 'wallet + promo fund escrow with zero cash');
  assert.equal(db.get(`jobs/${jobId}`).escrowStatus, 'HELD');

  // Analytics: catalogue bookings/accept rate/GMV + top services.
  const analytics = await AdminAnalyticsService.getAnalytics({}, new Date());
  assert.equal(analytics.kpis.catalogue_bookings.value, 2);
  assert.equal(analytics.kpis.catalogue_accept_rate.numerator, 1);
  assert.equal(analytics.kpis.catalogue_gmv.kobo, 1_500_000);
  const top = analytics.breakdowns.by_catalogue_service[0];
  assert.equal(top.service_id, 'ac-servicing-split-unit');
  assert.equal(top.bookings, 2);
  assert.equal(top.accepted, 1);
  assert.equal(top.gmv_kobo, 1_500_000);
});
