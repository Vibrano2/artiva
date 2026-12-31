process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'super1';
process.env.FRONTEND_URL = 'https://artiva.example';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');

const roleUser = (uid, roles) => ({ uid, email: `${uid}@example.com`, admin: true, adminRoles: roles });
const USERS = {
  'tok-super': roleUser('super1', ['super_admin']),
  'tok-legacy': { uid: 'legacy1', email: 'legacy@example.com', admin: true }, // no adminRoles = no admin access (audit Medium fix)
  'tok-support': roleUser('sup1', ['support']),
  'tok-disputes': roleUser('dis1', ['disputes']),
  'tok-finance': roleUser('fin1', ['finance']),
  'tok-catalogue': roleUser('cat1', ['catalogue']),
  'tok-academy': roleUser('aca1', ['academy']),
  'tok-analytics': roleUser('ana1', ['analytics']),
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-newbie': { uid: 'new1', email: 'newbie@example.com', email_verified: true },
};
let db; let auth; let server; let base;
function seed() {
  db = new FakeDb(); auth = makeFakeAuth(USERS);
  fb._setForTests({ db, auth, FieldValue: FakeFieldValue });
  db.seed('users/client1', { uid: 'client1', role: 'client' });
  db.seed('users/new1', { uid: 'new1', role: 'client', email: 'newbie@example.com' });
  // adminUsers is the authority record; claims alone grant nothing.
  for (const [uid, roles] of [['sup1', ['support']], ['dis1', ['disputes']], ['fin1', ['finance']],
    ['cat1', ['catalogue']], ['aca1', ['academy']], ['ana1', ['analytics']]]) {
    db.seed(`adminUsers/${uid}`, { uid, roles, status: 'active' });
  }
}
before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/admin', require('../src/routes/admin'));
  app.use('/api/disputes', require('../src/routes/disputes'));
  app.use('/api/guarantee', require('../src/routes/guarantee'));
  app.use('/api/referrals', require('../src/routes/referrals'));
  app.use('/api/auth', require('../src/routes/auth'));
  app.use((err, req, res, _n) => res.status(err.status || 500).json({ success: false, error: err.message, code: err.code, details: err.details }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
async function call(method, path, token, body) {
  const res = await fetch(`${base}${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

test('role matrix: each scope reaches only its sections', async () => {
  seed();
  const cases = [
    // [path, allowedToken, deniedToken]
    ['/api/admin/support', 'tok-support', 'tok-finance'],
    ['/api/admin/verification-queue', 'tok-support', 'tok-catalogue'],
    ['/api/admin/trust', 'tok-support', 'tok-academy'],
    ['/api/admin/safety', 'tok-support', 'tok-analytics'],
    ['/api/admin/analytics', 'tok-analytics', 'tok-support'],
    ['/api/admin/ops', 'tok-analytics', 'tok-disputes'],
    ['/api/admin/promos', 'tok-finance', 'tok-analytics'],
    ['/api/admin/proforma-queue', 'tok-finance', 'tok-support'],
    ['/api/admin/pro-subscriptions', 'tok-finance', 'tok-catalogue'],
    ['/api/admin/catalogue', 'tok-catalogue', 'tok-finance'],
    ['/api/admin/materials/suppliers', 'tok-catalogue', 'tok-support'],
    ['/api/admin/materials/analytics', 'tok-analytics', 'tok-support'],
    ['/api/admin/academy/modules', 'tok-academy', 'tok-catalogue'],
    ['/api/admin/academy/stats', 'tok-analytics', 'tok-finance'],
    ['/api/disputes/admin/queue', 'tok-disputes', 'tok-support'],
    ['/api/guarantee/admin/dashboard', 'tok-finance', 'tok-support'],
    ['/api/referrals/admin/qualified', 'tok-analytics', 'tok-support'],
    ['/api/admin/admins', 'tok-super', 'tok-support'],
  ];
  for (const [path, ok, denied] of cases) {
    assert.equal((await call('GET', path, ok)).status, 200, `${ok} -> ${path}`);
    const no = await call('GET', path, denied);
    assert.equal(no.status, 403, `${denied} -> ${path}`);
    assert.equal(no.json.code, 'ADMIN_ROLE_REQUIRED');
    assert.ok(no.json.details.required_roles.length, path);
  }
  assert.equal((await call('GET', '/api/admin/support', 'tok-client')).status, 403);
  assert.equal((await call('GET', '/api/admin/support', null)).status, 401);
});

test('super passes all; legacy admin:true alone grants nothing; analytics is read-only', async () => {
  seed();
  assert.equal((await call('GET', '/api/admin/admins', 'tok-legacy')).status, 403);
  for (const tok of ['tok-super']) {
    assert.equal((await call('GET', '/api/admin/support', tok)).status, 200);
    assert.equal((await call('GET', '/api/admin/promos', tok)).status, 200);
    assert.equal((await call('GET', '/api/admin/admins', tok)).status, 200);
  }
  // analytics cannot write even where listed, nor export payments CSV
  assert.equal((await call('POST', '/api/admin/ops/retry', 'tok-analytics', {})).status, 403);
  assert.equal((await call('GET', '/api/admin/analytics/export.csv', 'tok-analytics')).status, 403);
  assert.equal((await call('POST', '/api/admin/promos', 'tok-analytics', {})).status, 403);
  // finance passes scope on wallet grant (400 validation, not 403); support does not
  assert.equal((await call('POST', '/api/admin/wallet/grant', 'tok-finance', {})).status, 400);
  assert.equal((await call('POST', '/api/admin/wallet/grant', 'tok-support', {})).status, 403);
  // guarantee payout is finance, decide is disputes
  assert.equal((await call('POST', '/api/guarantee/admin/claims/x/payout', 'tok-disputes', {})).status, 403);
  assert.equal((await call('POST', '/api/guarantee/admin/claims/x/decide', 'tok-finance', {})).status, 403);
  assert.equal((await call('POST', '/api/admin/materials/orders/x/payouts', 'tok-catalogue', {})).status, 403);
});

test('assign by uid/email, invite applies on login, revoke clears claims + sessions', async () => {
  seed();
  let r = await call('POST', '/api/admin/admins', 'tok-super', { uid: 'client1', roles: ['support'] });
  assert.equal(r.status, 200); assert.equal(r.json.data.status, 'active');
  assert.deepEqual(auth._claims.client1, { admin: true, adminRoles: ['support'] });
  assert.ok(auth._revoked.includes('client1'));
  assert.equal(db.store.get('adminUsers/client1').roles[0], 'support');
  // invite unknown email, then login applies it
  r = await call('POST', '/api/admin/admins', 'tok-super', { email: 'newbie@example.com', roles: ['finance'] });
  // newbie exists in auth, so this assigns directly; use a truly unknown email for invite
  assert.equal(r.json.data.status, 'active');
  r = await call('POST', '/api/admin/admins', 'tok-super', { email: 'ghost@example.com', roles: ['academy'] });
  assert.equal(r.json.data.status, 'invited');
  db.seed('adminInvites/newbie@example.com', { email: 'newbie@example.com', roles: ['catalogue'], invitedBy: 'super1' });
  // simulate first login of an invited account without admin claim
  USERS['tok-newbie2'] = { uid: 'new2', email: 'invited@example.com', email_verified: true };
  db.seed('adminInvites/invited@example.com', { email: 'invited@example.com', roles: ['disputes'], invitedBy: 'super1' });
  r = await call('POST', '/api/auth/login', 'tok-newbie2', {});
  assert.equal(r.json.user.role, 'admin');
  assert.deepEqual(r.json.user.admin_roles, ['disputes']);
  assert.deepEqual(auth._claims.new2, { admin: true, adminRoles: ['disputes'] });
  assert.equal(db.store.has('adminInvites/invited@example.com'), false);
  // revoke
  r = await call('DELETE', '/api/admin/admins/client1', 'tok-super');
  assert.equal(r.status, 200);
  assert.deepEqual(auth._claims.client1, {});
  assert.equal(db.store.get('adminUsers/client1').status, 'revoked');
  assert.equal(db.store.get('users/client1').role, 'client');
  // audit entries exist with actor + roles
  const audits = [...db.store.entries()].filter(([p]) => p.startsWith('adminAuditLog/')).map(([, v]) => v);
  assert.ok(audits.some((a) => a.action === 'admin_roles_assign' && a.actorUid === 'super1' && a.actorRoles.includes('super_admin')));
  assert.ok(audits.some((a) => a.action === 'admin_revoke'));
  assert.ok(audits.some((a) => a.action === 'admin_invite'));
});

test('guards: self, env super, last super, invalid roles, non-super manager', async () => {
  seed();
  assert.equal((await call('POST', '/api/admin/admins', 'tok-support', { uid: 'client1', roles: ['support'] })).status, 403);
  assert.equal((await call('PATCH', '/api/admin/admins/super1', 'tok-super', { roles: ['support'] })).status, 403);
  assert.equal((await call('DELETE', '/api/admin/admins/super1', 'tok-legacy')).status, 403); // env super
  assert.equal((await call('POST', '/api/admin/admins', 'tok-super', { uid: 'client1', roles: ['root'] })).status, 400);
  assert.equal((await call('POST', '/api/admin/admins', 'tok-super', { roles: ['support'] })).status, 400);
  // Last super: authority is record-based, so a route actor who is super
  // via record always leaves one super behind. Exercise the guard at the
  // service layer with legacy1 as the sole super record and no env super.
  const saved = process.env.ADMIN_UID; delete process.env.ADMIN_UID;
  try {
    const AdminUsers = require('../src/services/adminUsers');
    db.seed('adminUsers/legacy1', { uid: 'legacy1', roles: ['super_admin'], status: 'active' });
    await assert.rejects(
      AdminUsers.revokeAdmin({ uid: 'actor1' }, 'legacy1'),
      (err) => err.code === 'LAST_SUPER_ADMIN',
    );
    await assert.rejects(
      AdminUsers.assignRoles({ uid: 'actor1' }, { uid: 'legacy1', roles: ['support'] }),
      (err) => err.code === 'LAST_SUPER_ADMIN',
    );
    // Claim-only actor (no record, no env) cannot reach admin routes at all.
    const r = await call('DELETE', '/api/admin/admins/legacy1', 'tok-super');
    assert.equal(r.status, 403); assert.equal(r.json.code, 'ADMIN_ROLE_REQUIRED');
  } finally { process.env.ADMIN_UID = saved; }
});

test('me exposes admin_roles; scoped admin role is admin', async () => {
  seed();
  const r = await call('GET', '/api/auth/me', 'tok-support');
  assert.equal(r.json.user.role, 'admin');
  assert.deepEqual(r.json.user.admin_roles, ['support']);
});

test('stale claim-less token resolves admin from adminUsers doc (superadmin 403 regression)', async () => {
  seed();
  // Account granted super_admin via invite; profile still says client and
  // the restored session token was minted before the claim existed.
  db.seed('adminUsers/client1', { uid: 'client1', email: 'client@example.com', roles: ['super_admin'], status: 'active' });
  const r = await call('GET', '/api/auth/me', 'tok-client');
  assert.equal(r.status, 200);
  assert.equal(r.json.user.role, 'admin');
  assert.deepEqual(r.json.user.admin_roles, ['super_admin']);
  // Revoked stored admin does not resolve.
  db.seed('adminUsers/client1', { uid: 'client1', roles: [], status: 'revoked' });
  const r2 = await call('GET', '/api/auth/me', 'tok-client');
  assert.equal(r2.json.user.role, 'client');
  assert.deepEqual(r2.json.user.admin_roles, []);
});

test('invite acceptance syncs users profile role to admin', async () => {
  seed();
  USERS['tok-invited2'] = { uid: 'inv2', email: 'invited2@example.com', email_verified: true };
  db.seed('users/inv2', { uid: 'inv2', role: 'client', email: 'invited2@example.com' });
  db.seed('adminInvites/invited2@example.com', { email: 'invited2@example.com', roles: ['super_admin'], invitedBy: 'super1' });
  const r = await call('POST', '/api/auth/login', 'tok-invited2', {});
  assert.equal(r.json.user.role, 'admin');
  assert.equal(db.store.get('users/inv2').role, 'admin');
  assert.deepEqual(db.store.get('users/inv2').adminRoles, ['super_admin']);
});
