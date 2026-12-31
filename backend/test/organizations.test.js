process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.FRONTEND_URL = 'https://artiva.example';
delete process.env.WHATSAPP_ACCESS_TOKEN;
delete process.env.WHATSAPP_PHONE_NUMBER_ID;
delete process.env.CATALOGUE_INVITE_LIMIT;
delete process.env.QUOTE_INVITE_LIMIT;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const Notifications = require('../src/services/notifications');
const Organizations = require('../src/services/organizations');

const USERS = {
  'tok-owner': { uid: 'owner1', email: 'owner@example.com', email_verified: true },
  'tok-admin': { uid: 'orgadmin1', email: 'orgadmin@example.com', email_verified: true },
  'tok-member': { uid: 'member1', email: 'member@example.com', email_verified: true },
  'tok-viewer': { uid: 'viewer1', email: 'viewer@example.com', email_verified: true },
  'tok-outsider': { uid: 'outsider1', email: 'outsider@example.com', email_verified: true },
  'tok-new': { uid: 'newuser1', email: 'new@example.com', email_verified: true, phone_number: '+2348077777777' },
  'tok-pool': { uid: 'aPool' },
  'tok-star': { uid: 'aStar' },
};

let db; let server; let base;

function addArtisan(uid, overrides = {}) {
  db.seed(`users/${uid}`, { uid, role: 'artisan', first_name: uid, email: `${uid}@example.com` });
  db.seed(`artisanProfiles/${uid}`, {
    uid, name: `${uid} Artisan`, first_name: uid, trade: 'Plumbers',
    isVerified: true, verified: true, is_available: true, available: true,
    reputation_score: 3, completed_jobs: 2,
    location: 'Life Camp (Abuja)', location_details: 'Life Camp (Abuja)',
    catalogueOptIn: true, catalogueOptOutServiceIds: [],
    ...overrides,
  });
  db.seed(`privateArtisans/${uid}`, { uid, phone: '+2348030000000' });
}

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  Notifications._resetForTests();
  delete process.env.CATALOGUE_INVITE_LIMIT;
  const people = [
    ['owner1', 'owner@example.com', '+2348011111111'],
    ['orgadmin1', 'orgadmin@example.com', '+2348022222222'],
    ['member1', 'member@example.com', '+2348033333333'],
    ['viewer1', 'viewer@example.com', '+2348044444444'],
    ['outsider1', 'outsider@example.com', '+2348055555555'],
    ['newuser1', 'new@example.com', '+2348077777777'],
  ];
  for (const [uid, email, phone] of people) {
    db.seed(`users/${uid}`, { uid, role: 'client', first_name: uid, email, phone });
  }
  addArtisan('aPool', { reputation_score: 3, completed_jobs: 2, publicSlug: 'apool-plumbing' });
  db.seed('artisanSlugs/apool-plumbing', { artisanId: 'aPool', slug: 'apool-plumbing' });
  addArtisan('aStar', { reputation_score: 5, completed_jobs: 50 });
  addArtisan('aUnverified', { isVerified: false, verified: false });
  db.seed('catalogueServices/plumbing-fix', {
    slug: 'plumbing-fix', title: 'Plumbing fix', trade: 'Plumbers',
    category: 'Plumbing', description: 'Fixed-price plumbing visit.',
    inclusions: ['Visit'], exclusions: [], basePriceKobo: 1_500_000,
    addOns: [], durationMinutes: 90, citiesServed: ['Abuja'],
    areasServed: [], active: true, sortOrder: 10,
  });
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/organizations', require('../src/routes/organizations'));
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use('/api/jobs', require('../src/routes/quotes').jobQuotesRouter);
  app.use('/api/catalogue', require('../src/routes/catalogue'));
  app.use('/api/public', require('../src/routes/public'));
  app.use('/api/recurring-plans', require('../src/routes/recurring'));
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
  try { json = JSON.parse(text); } catch { /* CSV */ }
  return { status: res.status, json, text, headers: res.headers };
}

const orgBody = (overrides = {}) => ({
  name: 'Sunrise Estates', type: 'estate',
  contact_email: 'ops@sunrise.example', city: 'Abuja', ...overrides,
});

/** Org with owner/admin/member/viewer + one property, via the API. */
async function makeOrg() {
  const created = await call('POST', '/api/organizations', 'tok-owner', orgBody());
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const orgId = created.json.data.organisation.id;
  const join = async (email, role, token) => {
    const inv = await call('POST', `/api/organizations/${orgId}/invites`, 'tok-owner', { email, role });
    assert.equal(inv.status, 201, JSON.stringify(inv.json));
    const accepted = await call('POST', `/api/organizations/invites/${inv.json.data.invite_token}/accept`, token, {});
    assert.equal(accepted.status, 200, JSON.stringify(accepted.json));
  };
  await join('orgadmin@example.com', 'admin', 'tok-admin');
  await join('member@example.com', 'member', 'tok-member');
  await join('viewer@example.com', 'viewer', 'tok-viewer');
  const prop = await call('POST', `/api/organizations/${orgId}/properties`, 'tok-owner', {
    name: 'Block A', address: '1 Sunrise Close, Life Camp', city: 'Abuja',
    area: 'Life Camp', units_count: 24, notes: 'Gatehouse logbook',
    access_instructions: 'Call estate office on arrival',
  });
  assert.equal(prop.status, 201, JSON.stringify(prop.json));
  return { orgId, propertyId: prop.json.data.property.id };
}

const jobBody = (orgId, propertyId, overrides = {}) => ({
  trade_needed: 'Plumbers', description: 'Fix the leaking riser pipe',
  budget: 20000, org_id: orgId, property_id: propertyId, ...overrides,
});

const jobsInDb = () => [...db.store.entries()].filter(([p]) => p.startsWith('jobs/'));
const notificationsTo = (uid, type) => [...db.store.entries()]
  .filter(([p]) => p.startsWith('notifications/'))
  .map(([, v]) => v)
  .filter((v) => v.recipient_uid === uid && (!type || v.type === type));

test('create org: validation, owner role, permissions, mine list', async () => {
  seed();
  let res = await call('POST', '/api/organizations', 'tok-owner', orgBody({ type: 'mall' }));
  assert.equal(res.status, 400);
  res = await call('POST', '/api/organizations', 'tok-owner', orgBody({ contact_email: '', contact_phone: '' }));
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'CONTACT_REQUIRED');
  res = await call('POST', '/api/organizations', 'tok-owner', orgBody({ contact_email: 'bad' }));
  assert.equal(res.status, 400);

  res = await call('POST', '/api/organizations', 'tok-owner', orgBody());
  assert.equal(res.status, 201);
  const org = res.json.data.organisation;
  assert.equal(org.my_role, 'owner');
  assert.equal(org.permissions.transfer_ownership, true);
  assert.equal(org.permissions.book, true);

  const mine = await call('GET', '/api/organizations/mine', 'tok-owner');
  assert.equal(mine.json.count, 1);
  const outsiderMine = await call('GET', '/api/organizations/mine', 'tok-outsider');
  assert.equal(outsiderMine.json.count, 0);
  // Non-member cannot even confirm the org exists.
  assert.equal((await call('GET', `/api/organizations/${org.id}`, 'tok-outsider')).status, 404);
});

test('invites: accept by matching email/phone, mismatch, expiry, revoke, already-member', async () => {
  seed();
  const created = await call('POST', '/api/organizations', 'tok-owner', orgBody());
  const orgId = created.json.data.organisation.id;

  const inv = await call('POST', `/api/organizations/${orgId}/invites`, 'tok-owner',
    { email: 'member@example.com', role: 'member' });
  assert.equal(inv.status, 201);
  assert.equal(inv.json.data.delivery, 'share_link_manually');
  assert.match(inv.json.data.invite_link, /\/org-invite\/[a-f0-9]{64}$/);
  const token = inv.json.data.invite_token;

  const preview = await call('GET', `/api/organizations/invites/${token}`, null);
  assert.equal(preview.json.data.invite.organisation_name, 'Sunrise Estates');
  assert.equal(preview.json.data.invite.email, undefined); // contact not echoed

  // Wrong account cannot accept a forwarded link.
  let res = await call('POST', `/api/organizations/invites/${token}/accept`, 'tok-outsider', {});
  assert.equal(res.status, 403);
  assert.equal(res.json.code, 'INVITE_CONTACT_MISMATCH');

  res = await call('POST', `/api/organizations/invites/${token}/accept`, 'tok-member', {});
  assert.equal(res.status, 200);
  assert.equal(res.json.data.organisation.my_role, 'member');
  // Re-accept is a clean conflict; re-inviting a member is honest 409.
  assert.equal((await call('POST', `/api/organizations/invites/${token}/accept`, 'tok-member', {})).status, 409);
  res = await call('POST', `/api/organizations/${orgId}/invites`, 'tok-owner',
    { email: 'member@example.com', role: 'viewer' });
  assert.equal(res.status, 409);
  assert.equal(res.json.code, 'ALREADY_MEMBER');

  // Phone invite for a brand-new user account.
  const phoneInv = await call('POST', `/api/organizations/${orgId}/invites`, 'tok-owner',
    { phone: '08077777777', role: 'viewer' });
  assert.equal(phoneInv.status, 201);
  res = await call('POST', `/api/organizations/invites/${phoneInv.json.data.invite_token}/accept`, 'tok-new', {});
  assert.equal(res.status, 200);
  assert.equal(res.json.data.organisation.my_role, 'viewer');

  // Expiry + revoke.
  const expInv = await call('POST', `/api/organizations/${orgId}/invites`, 'tok-owner',
    { email: 'outsider@example.com', role: 'member' });
  const inviteId = expInv.json.data.invite.id;
  db.store.get(`orgInvites/${inviteId}`).expiresAt = new Date(Date.now() - 1000);
  res = await call('POST', `/api/organizations/invites/${expInv.json.data.invite_token}/accept`, 'tok-outsider', {});
  assert.equal(res.status, 410);
  assert.equal(db.get(`orgInvites/${inviteId}`).status, 'expired');

  const revInv = await call('POST', `/api/organizations/${orgId}/invites`, 'tok-owner',
    { email: 'outsider@example.com', role: 'member' });
  res = await call('DELETE', `/api/organizations/${orgId}/invites/${revInv.json.data.invite.id}`, 'tok-owner');
  assert.equal(res.status, 200);
  assert.equal((await call('POST', `/api/organizations/invites/${revInv.json.data.invite_token}/accept`, 'tok-outsider', {})).status, 409);
});

test('permission matrix: viewer read-only, member books, admin limits, owner-only transfer', async () => {
  seed();
  const { orgId, propertyId } = await makeOrg();

  // Viewer: can view, cannot mutate/book/export.
  assert.equal((await call('GET', `/api/organizations/${orgId}/properties`, 'tok-viewer')).status, 200);
  assert.equal((await call('GET', `/api/organizations/${orgId}/analytics`, 'tok-viewer')).status, 200);
  assert.equal((await call('GET', `/api/organizations/${orgId}/statement`, 'tok-viewer')).status, 200);
  for (const [method, path, body] of [
    ['POST', `/api/organizations/${orgId}/properties`, { name: 'X', address: 'Y', city: 'Abuja' }],
    ['POST', `/api/organizations/${orgId}/invites`, { email: 'x@example.com', role: 'member' }],
    ['POST', `/api/organizations/${orgId}/pool`, { artisan_id: 'aPool' }],
    ['PATCH', `/api/organizations/${orgId}`, { city: 'Lagos' }],
  ]) {
    assert.equal((await call(method, path, 'tok-viewer', body)).status, 403, `${method} ${path}`);
  }
  assert.equal((await call('POST', '/api/jobs', 'tok-viewer', jobBody(orgId, propertyId))).status, 403);
  assert.equal((await call('GET', `/api/organizations/${orgId}/statement.csv`, 'tok-viewer')).status, 403);
  assert.equal((await call('GET', `/api/organizations/${orgId}/audit`, 'tok-viewer')).status, 403);

  // Member: books, but cannot manage property/team/pool/limits.
  assert.equal((await call('POST', '/api/jobs', 'tok-member', jobBody(orgId, propertyId))).status, 201);
  assert.equal((await call('POST', `/api/organizations/${orgId}/properties`, 'tok-member',
    { name: 'X', address: 'Y', city: 'Abuja' })).status, 403);
  assert.equal((await call('PATCH', `/api/organizations/${orgId}/members/member1`, 'tok-member',
    { per_job_limit_kobo: 999_000_000 })).status, 403);
  assert.equal((await call('POST', `/api/organizations/${orgId}/pool`, 'tok-member',
    { artisan_id: 'aPool' })).status, 403);

  // Admin: manages member limits/properties, not admins/owner/transfer.
  let res = await call('PATCH', `/api/organizations/${orgId}/members/member1`, 'tok-admin',
    { per_job_limit_kobo: 1_000_000, monthly_limit_kobo: 5_000_000 });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.member.per_job_limit_kobo, 1_000_000);
  assert.equal((await call('POST', `/api/organizations/${orgId}/invites`, 'tok-admin',
    { email: 'x@example.com', role: 'admin' })).status, 403);
  assert.equal((await call('DELETE', `/api/organizations/${orgId}/members/owner1`, 'tok-admin')).status, 403);
  assert.equal((await call('PATCH', `/api/organizations/${orgId}/members/orgadmin1`, 'tok-admin',
    { role: 'member' })).status, 403);
  assert.equal((await call('POST', `/api/organizations/${orgId}/transfer-ownership`, 'tok-admin',
    { new_owner_uid: 'member1' })).status, 403);
  assert.equal((await call('PATCH', `/api/organizations/${orgId}/members/member1`, 'tok-admin',
    { per_job_limit_kobo: -5 })).status, 400);
  assert.equal((await call('PATCH', `/api/organizations/${orgId}/members/member1`, 'tok-admin',
    { per_job_limit_kobo: 1.5 })).status, 400);

  // Owner transfers to member; old owner becomes admin.
  res = await call('POST', `/api/organizations/${orgId}/transfer-ownership`, 'tok-owner',
    { new_owner_uid: 'member1' });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.organisation.my_role, 'admin');
  assert.equal(res.json.data.organisation.owner_id, 'member1');
  const team = await call('GET', `/api/organizations/${orgId}/team`, 'tok-member');
  assert.equal(team.json.data.members.find((m) => m.uid === 'member1').role, 'owner');

  // Remove member + audit trail.
  assert.equal((await call('DELETE', `/api/organizations/${orgId}/members/viewer1`, 'tok-member')).status, 200);
  assert.equal((await call('GET', `/api/organizations/${orgId}`, 'tok-viewer')).status, 404);
  const audit = await call('GET', `/api/organizations/${orgId}/audit`, 'tok-member');
  const actions = audit.json.data.entries.map((e) => e.action);
  for (const expected of ['org_created', 'invite_created', 'invite_accepted', 'property_created',
    'member_updated', 'ownership_transferred', 'member_removed']) {
    assert.ok(actions.includes(expected), `audit missing ${expected}`);
  }
});

test('properties CRUD + isolation between orgs + archived cannot book', async () => {
  seed();
  const { orgId, propertyId } = await makeOrg();
  const other = await call('POST', '/api/organizations', 'tok-outsider', orgBody({ name: 'Other Co', type: 'company' }));
  const otherOrgId = other.json.data.organisation.id;

  // Cross-org reads/writes are 404, indistinguishable from missing.
  assert.equal((await call('GET', `/api/organizations/${orgId}/properties/${propertyId}`, 'tok-outsider')).status, 404);
  assert.equal((await call('GET', `/api/organizations/${otherOrgId}/properties/${propertyId}`, 'tok-outsider')).status, 404);
  assert.equal((await call('GET', `/api/organizations/${orgId}/jobs`, 'tok-outsider')).status, 404);
  assert.equal((await call('GET', `/api/organizations/${orgId}/statement`, 'tok-outsider')).status, 404);
  // Booking another org's property under your org: 404.
  assert.equal((await call('POST', '/api/jobs', 'tok-outsider',
    jobBody(otherOrgId, propertyId))).status, 404);

  let res = await call('PATCH', `/api/organizations/${orgId}/properties/${propertyId}`, 'tok-admin',
    { units_count: 30, access_instructions: 'Use side gate' });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.property.units_count, 30);
  assert.equal(res.json.data.property.access_instructions, 'Use side gate');

  res = await call('DELETE', `/api/organizations/${orgId}/properties/${propertyId}`, 'tok-owner');
  assert.equal(res.json.data.property.status, 'archived');
  assert.equal((await call('POST', '/api/jobs', 'tok-member', jobBody(orgId, propertyId))).status, 409);
  const listed = await call('GET', `/api/organizations/${orgId}/properties`, 'tok-member');
  assert.equal(listed.json.count, 0);
  const withArchived = await call('GET', `/api/organizations/${orgId}/properties?include_archived=true`, 'tok-member');
  assert.equal(withArchived.json.count, 1);
});

test('booking modes stamp org/property/booker; property address is job location; personal unchanged', async () => {
  seed();
  const { orgId, propertyId } = await makeOrg();

  // Match mode.
  let res = await call('POST', '/api/jobs', 'tok-member', jobBody(orgId, propertyId));
  assert.equal(res.status, 201, JSON.stringify(res.json));
  let job = res.json.data.job;
  assert.equal(job.org_id, orgId);
  assert.equal(job.property_id, propertyId);
  assert.equal(job.booked_by, 'member1');
  assert.equal(job.budget_kobo, 2_000_000);
  assert.equal(job.location.address, '1 Sunrise Close, Life Camp');
  assert.equal(JSON.stringify(job).includes('Call estate office'), false); // access stays private
  // Org viewer can read the job; outsider cannot.
  assert.equal((await call('GET', `/api/jobs/${job.id}`, 'tok-viewer')).status, 200);
  assert.equal((await call('GET', `/api/jobs/${job.id}`, 'tok-outsider')).status, 403);

  // Quotes mode.
  res = await call('POST', '/api/jobs', 'tok-member', jobBody(orgId, propertyId, { mode: 'quotes' }));
  assert.equal(res.status, 201, JSON.stringify(res.json));
  assert.equal(res.json.data.job.org_id, orgId);
  assert.ok(res.json.data.invited_count > 0);

  // Catalogue mode (no location in body — property supplies it).
  res = await call('POST', '/api/catalogue/plumbing-fix/book', 'tok-member',
    { org_id: orgId, property_id: propertyId });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  job = res.json.data.job;
  assert.equal(job.org_id, orgId);
  assert.equal(job.property_id, propertyId);
  assert.equal(job.location.address, '1 Sunrise Close, Life Camp');
  assert.equal(job.budget_kobo, 1_500_000);

  // Direct hire.
  res = await call('POST', '/api/public/artisans/apool-plumbing/book', 'tok-member', {
    description: 'Fix tap', budget: 15000, org_id: orgId, property_id: propertyId,
  });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  assert.equal(res.json.data.job.org_id, orgId);
  assert.equal(res.json.data.job.artisan_id, 'aPool');

  // Recurring plan + occurrence stamp.
  const start = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
  const startDate = start.toISOString().slice(0, 10);
  res = await call('POST', '/api/recurring-plans', 'tok-member', {
    artisan_id: 'aPool', cadence: 'weekly', start_date: startDate, time_local: '10:00',
    trade: 'Plumbers', description: 'Weekly pump check', budget: 12000,
    org_id: orgId, property_id: propertyId,
  });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  const plan = res.json.data.plan;
  assert.equal(plan.org_id, orgId);
  assert.equal(plan.property_id, propertyId);
  const accepted = await call('POST', `/api/recurring-plans/${plan.id}/accept`, 'tok-pool');
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));
  const occurrence = jobsInDb().map(([, j]) => j).find((j) => j.recurringPlanId === plan.id);
  assert.ok(occurrence, 'occurrence generated');
  assert.equal(occurrence.orgId, orgId);
  assert.equal(occurrence.propertyId, propertyId);
  assert.equal(occurrence.bookedBy, 'member1');

  // Org jobs list + personal flow unchanged.
  const orgJobs = await call('GET', `/api/organizations/${orgId}/jobs`, 'tok-viewer');
  assert.ok(orgJobs.json.count >= 5);
  res = await call('POST', '/api/jobs', 'tok-member', {
    trade_needed: 'Plumbers', description: 'Personal job', budget: 9000, location: 'Home',
  });
  assert.equal(res.status, 201);
  assert.equal(res.json.data.job.org_id, null);
  assert.equal(res.json.data.job.property_id, null);
});

test('approval limits: over-limit creates no job, approve then complete, reject, reuse blocked', async () => {
  seed();
  const { orgId, propertyId } = await makeOrg();
  await call('PATCH', `/api/organizations/${orgId}/members/member1`, 'tok-owner',
    { per_job_limit_kobo: 1_000_000 }); // ₦10,000

  const before = jobsInDb().length;
  let res = await call('POST', '/api/jobs', 'tok-member', jobBody(orgId, propertyId, { budget: 20000 }));
  assert.equal(res.status, 202, JSON.stringify(res.json));
  assert.equal(res.json.data.approval_required, true);
  assert.equal(res.json.data.approval.reasons[0].type, 'per_job_limit');
  assert.equal(jobsInDb().length, before); // no job created
  const approvalId = res.json.data.approval.id;
  assert.ok(notificationsTo('owner1', 'org_approval_requested').length >= 1);
  assert.ok(notificationsTo('orgadmin1', 'org_approval_requested').length >= 1);

  // Member/viewer cannot decide; requester cannot self-approve (admin case below).
  assert.equal((await call('POST', `/api/organizations/${orgId}/approvals/${approvalId}/approve`, 'tok-member', {})).status, 403);
  assert.equal((await call('POST', `/api/organizations/${orgId}/approvals/${approvalId}/approve`, 'tok-viewer', {})).status, 403);

  res = await call('POST', `/api/organizations/${orgId}/approvals/${approvalId}/approve`, 'tok-admin', {});
  assert.equal(res.status, 200);
  assert.ok(notificationsTo('member1', 'org_approval_approved').length >= 1);

  // Complete the booking with the approval id.
  res = await call('POST', '/api/jobs', 'tok-member',
    jobBody(orgId, propertyId, { budget: 20000, approval_request_id: approvalId }));
  assert.equal(res.status, 201, JSON.stringify(res.json));
  assert.equal(res.json.data.job.org_approval_request_id, approvalId);
  // Single-use: reuse fails.
  res = await call('POST', '/api/jobs', 'tok-member',
    jobBody(orgId, propertyId, { budget: 20000, approval_request_id: approvalId }));
  assert.equal(res.status, 409);
  assert.equal(res.json.code, 'APPROVAL_INVALID');
  // Approval does not cover a bigger amount.
  const big = await call('POST', '/api/jobs', 'tok-member', jobBody(orgId, propertyId, { budget: 30000 }));
  const bigId = big.json.data.approval.id;
  await call('POST', `/api/organizations/${orgId}/approvals/${bigId}/approve`, 'tok-owner', {});
  res = await call('POST', '/api/jobs', 'tok-member',
    jobBody(orgId, propertyId, { budget: 40000, approval_request_id: bigId }));
  assert.equal(res.status, 409);

  // Reject path: no job, requester notified.
  const rej = await call('POST', '/api/jobs', 'tok-member', jobBody(orgId, propertyId, { budget: 25000 }));
  const rejId = rej.json.data.approval.id;
  const countBefore = jobsInDb().length;
  res = await call('POST', `/api/organizations/${orgId}/approvals/${rejId}/reject`, 'tok-owner',
    { reason: 'Too expensive this month' });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.approval.status, 'rejected');
  assert.equal(jobsInDb().length, countBefore);
  assert.ok(notificationsTo('member1', 'org_approval_rejected').length >= 1);
  // Rejected approval cannot be used or re-decided.
  assert.equal((await call('POST', '/api/jobs', 'tok-member',
    jobBody(orgId, propertyId, { budget: 25000, approval_request_id: rejId }))).status, 409);
  assert.equal((await call('POST', `/api/organizations/${orgId}/approvals/${rejId}/approve`, 'tok-owner', {})).status, 409);

  // Self-approval: admin over own limit cannot approve own request.
  await call('PATCH', `/api/organizations/${orgId}/members/orgadmin1`, 'tok-owner',
    { per_job_limit_kobo: 500_000 });
  const selfReq = await call('POST', '/api/jobs', 'tok-admin', jobBody(orgId, propertyId, { budget: 9000 }));
  assert.equal(selfReq.status, 202);
  res = await call('POST',
    `/api/organizations/${orgId}/approvals/${selfReq.json.data.approval.id}/approve`, 'tok-admin', {});
  assert.equal(res.status, 403);
  assert.equal(res.json.code, 'SELF_APPROVAL');
});

test('monthly limit counts committed jobs + pending approvals', async () => {
  seed();
  const { orgId, propertyId } = await makeOrg();
  await call('PATCH', `/api/organizations/${orgId}/members/member1`, 'tok-owner',
    { monthly_limit_kobo: 3_000_000 }); // ₦30,000/month, no per-job limit

  let res = await call('POST', '/api/jobs', 'tok-member', jobBody(orgId, propertyId, { budget: 20000 }));
  assert.equal(res.status, 201);
  // 20k committed + 20k new > 30k monthly -> approval.
  res = await call('POST', '/api/jobs', 'tok-member', jobBody(orgId, propertyId, { budget: 20000 }));
  assert.equal(res.status, 202);
  assert.equal(res.json.data.approval.reasons[0].type, 'monthly_limit');
  assert.equal(res.json.data.approval.reasons[0].committed_kobo, 2_000_000);
  // Pending request also commits: even ₦5,000 more now exceeds (20+20+5 > 30).
  res = await call('POST', '/api/jobs', 'tok-member', jobBody(orgId, propertyId, { budget: 5000 }));
  assert.equal(res.status, 202);
  // Another member's spend is separate.
  res = await call('POST', '/api/jobs', 'tok-admin', jobBody(orgId, propertyId, { budget: 20000 }));
  assert.equal(res.status, 201);
});

test('quote accept + select-artisan prices over limit need approval', async () => {
  seed();
  const { orgId, propertyId } = await makeOrg();
  await call('PATCH', `/api/organizations/${orgId}/members/member1`, 'tok-owner',
    { per_job_limit_kobo: 1_000_000 }); // ₦10,000

  // Target ₦9,000 is within limit; artisan quotes ₦18,000.
  let res = await call('POST', '/api/jobs', 'tok-member',
    jobBody(orgId, propertyId, { budget: 9000, mode: 'quotes' }));
  assert.equal(res.status, 201);
  const jobId = res.json.data.job.id;
  const quote = await call('POST', `/api/jobs/${jobId}/quotes`, 'tok-pool', { price: 18000, message: 'Full riser replacement included.' });
  assert.equal(quote.status, 201, JSON.stringify(quote.json));
  const quoteId = quote.json.data.quote.id;
  res = await call('POST', `/api/jobs/${jobId}/quotes/${quoteId}/accept`, 'tok-member', {});
  assert.equal(res.status, 202, JSON.stringify(res.json));
  assert.equal(db.get(`jobs/${jobId}`).artisanId, null); // not matched
  const approvalId = res.json.data.approval.id;
  await call('POST', `/api/organizations/${orgId}/approvals/${approvalId}/approve`, 'tok-owner', {});
  res = await call('POST', `/api/jobs/${jobId}/quotes/${quoteId}/accept`, 'tok-member',
    { approval_request_id: approvalId });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(db.get(`jobs/${jobId}`).budgetKobo, 1_800_000);

  // Select-artisan agreed price guard.
  res = await call('POST', '/api/jobs', 'tok-member', jobBody(orgId, propertyId, { budget: 8000 }));
  const job2 = res.json.data.job.id;
  res = await call('POST', `/api/jobs/${job2}/select-artisan`, 'tok-member',
    { artisan_id: 'aStar', agreed_price: 15000 });
  assert.equal(res.status, 202);
  assert.equal(db.get(`jobs/${job2}`).artisanId, null);
  const approval2 = res.json.data.approval.id;
  await call('POST', `/api/organizations/${orgId}/approvals/${approval2}/reject`, 'tok-admin', {});
  res = await call('POST', `/api/jobs/${job2}/select-artisan`, 'tok-member',
    { artisan_id: 'aStar', agreed_price: 15000, approval_request_id: approval2 });
  assert.equal(res.status, 409);
});

test('preferred pool: verified-only, matching/quotes/catalogue prioritisation', async () => {
  seed();
  const { orgId, propertyId } = await makeOrg();
  let res = await call('POST', `/api/organizations/${orgId}/pool`, 'tok-owner', { artisan_id: 'aUnverified' });
  assert.equal(res.status, 409);
  res = await call('POST', `/api/organizations/${orgId}/pool`, 'tok-admin', { artisan_id: 'aPool' });
  assert.equal(res.status, 201);
  const pool = await call('GET', `/api/organizations/${orgId}/pool`, 'tok-viewer');
  assert.equal(pool.json.count, 1);
  assert.equal(pool.json.data.artisans[0].id, 'aPool');

  // Matching: low-rated pool artisan ranks above the 5-star non-pool one.
  res = await call('POST', '/api/jobs', 'tok-member', jobBody(orgId, propertyId));
  const jobId = res.json.data.job.id;
  res = await call('POST', `/api/jobs/${jobId}/match`, 'tok-member', {});
  assert.equal(res.status, 200);
  assert.equal(res.json.data.matches[0].artisan.id, 'aPool');
  assert.equal(res.json.data.matches[0].preferred, true);

  // Quotes: pool invited with preferred_pool source; pool can be named
  // specifically without being a favorite.
  res = await call('POST', '/api/jobs', 'tok-member', jobBody(orgId, propertyId, {
    mode: 'quotes', invite_artisan_ids: ['aPool'],
  }));
  assert.equal(res.status, 201);
  assert.deepEqual(res.json.data.invite_rejected, []);
  const invite = db.get(`quoteInvites/${res.json.data.job.id}_aPool`);
  assert.ok(invite);
  assert.ok(['specific', 'preferred_pool'].includes(invite.source));

  // Catalogue with cap 1: only the pool artisan is invited.
  process.env.CATALOGUE_INVITE_LIMIT = '1';
  res = await call('POST', '/api/catalogue/plumbing-fix/book', 'tok-member',
    { org_id: orgId, property_id: propertyId });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  assert.equal(res.json.data.invited_count, 1);
  assert.ok(db.get(`catalogueInvites/${res.json.data.job.id}_aPool`));
  assert.equal(db.get(`catalogueInvites/${res.json.data.job.id}_aStar`), undefined);
  delete process.env.CATALOGUE_INVITE_LIMIT;

  // Remove from pool.
  res = await call('DELETE', `/api/organizations/${orgId}/pool/aPool`, 'tok-owner');
  assert.equal(res.json.data.removed, true);
});

test('statement math, per-property breakdown, CSV, analytics buckets', async () => {
  seed();
  const { orgId, propertyId } = await makeOrg();
  const prop2 = await call('POST', `/api/organizations/${orgId}/properties`, 'tok-owner', {
    name: 'Block B', address: '2 Sunrise Close', city: 'Abuja',
  });
  const property2Id = prop2.json.data.property.id;
  const now = new Date();
  const month = Organizations.lagosMonthKey(now);
  const seedJob = (id, property, trade, status, escrow, budgetNaira) => db.seed(`jobs/${id}`, {
    clientId: 'member1', artisanId: 'aPool', trade, title: `${trade} job`,
    status, escrowStatus: escrow, budget: budgetNaira, job_value: budgetNaira,
    locked_job_value: budgetNaira, budgetKobo: budgetNaira * 100,
    orgId, propertyId: property, propertyName: property === propertyId ? 'Block A' : 'Block B',
    bookedBy: 'member1', mode: 'match', createdAt: now, paymentReference: `pay_${id}`,
  });
  // Held: ₦20,000 + ₦500 fee, commission ₦2,000.
  seedJob('jHeld', propertyId, 'Plumbers', 'matched', 'HELD', 20000);
  db.seed('payments/pay_jHeld', {
    jobId: 'jHeld', status: 'paid', escrowStatus: 'HELD', amount: 20500,
    grossTotalKobo: 2_050_000, platformFee: 500, commission: 2000, commissionKobo: 200_000,
  });
  // Released: ₦10,000, artisan net ₦9,000, commission ₦1,000.
  seedJob('jReleased', propertyId, 'Plumbers', 'completed', 'RELEASED', 10000);
  db.seed('payments/pay_jReleased', {
    jobId: 'jReleased', status: 'paid', escrowStatus: 'RELEASED', amount: 10500,
    grossTotalKobo: 1_050_000, platformFee: 500, commission: 1000, commissionKobo: 100_000,
    artisanNetLabor: 9000,
  });
  // Refunded: ₦5,000 + fee fully refunded (cash).
  seedJob('jRefunded', property2Id, 'Electricians', 'refunded', 'REFUNDED', 5000);
  db.seed('payments/pay_jRefunded', {
    jobId: 'jRefunded', status: 'refunded', escrowStatus: 'REFUNDED', amount: 5500,
    grossTotalKobo: 550_000, platformFee: 500, commission: 500, commissionKobo: 50_000,
    refundCashKobo: 550_000, refundWalletKobo: 0,
  });
  // Unpaid: no payment record, no fees.
  seedJob('jUnpaid', property2Id, 'Electricians', 'open', 'unfunded', 8000);
  // Other month + other org: excluded.
  db.seed('jobs/jOld', {
    clientId: 'member1', trade: 'Plumbers', status: 'completed', escrowStatus: 'RELEASED',
    budget: 99999, orgId, propertyId, bookedBy: 'member1',
    createdAt: new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000),
  });

  const res = await call('GET', `/api/organizations/${orgId}/statement?month=${month}`, 'tok-member');
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const st = res.json.data.statement;
  assert.equal(st.document_type, 'statement_summary');
  assert.match(st.note, /not a tax invoice/);
  assert.equal(st.totals.jobs, 4);
  assert.equal(st.totals.job_value_kobo, 4_300_000);
  assert.equal(st.totals.paid_kobo, 3_650_000);
  assert.equal(st.totals.held_kobo, 2_050_000);
  assert.equal(st.totals.released_kobo, 900_000);
  assert.equal(st.totals.refunded_kobo, 550_000);
  assert.equal(st.totals.platform_fee_kobo, 150_000);
  assert.equal(st.totals.commission_kobo, 350_000);
  assert.equal(st.totals.fees_kobo, 500_000);
  const blockA = st.by_property.find((p) => p.property_id === propertyId);
  assert.equal(blockA.jobs, 2);
  assert.equal(blockA.paid_kobo, 3_100_000);
  const blockB = st.by_property.find((p) => p.property_id === property2Id);
  assert.equal(blockB.jobs, 2);
  assert.equal(blockB.refunded_kobo, 550_000);

  const csv = await call('GET', `/api/organizations/${orgId}/statement.csv?month=${month}`, 'tok-member');
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(csv.text, /job_id,date,property_name/);
  assert.match(csv.text, /TOTAL/);
  assert.match(csv.text, /4300000,3650000,2050000,900000,550000/);
  assert.equal((await call('GET', `/api/organizations/${orgId}/statement?month=2026-13`, 'tok-member')).status, 400);

  const analytics = await call('GET', `/api/organizations/${orgId}/analytics`, 'tok-viewer');
  const a = analytics.json.data.analytics;
  assert.equal(a.kpis.properties, 2);
  assert.equal(a.kpis.team_members, 4);
  assert.equal(a.kpis.completed_jobs, 2); // includes other-month job (all-time)
  assert.ok(a.by_trade.find((t) => t.label === 'Plumbers'));
  assert.ok(a.by_month.find((m) => m.key === month));
  assert.ok(a.by_status.find((s) => s.key === 'completed'));
  assert.equal(a.by_property.length, 2);
});
