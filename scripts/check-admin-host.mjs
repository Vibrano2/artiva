// Role/host gate checks for admin subdomains (no test runner on web).
import assert from 'node:assert/strict';
import { adminHostKind, canUseAdminHost } from '../src/utils/adminHost.js';
assert.equal(adminHostKind('admin.myartiva.app'), 'admin');
assert.equal(adminHostKind('superadmin.myartiva.app'), 'superadmin');
assert.equal(adminHostKind('myartiva.app'), null);
assert.equal(adminHostKind('evil-admin.myartiva.app'), null);
const scoped = { role: 'admin', admin_roles: ['support'] };
const superAdmin = { role: 'admin', admin_roles: ['super_admin'] };
const client = { role: 'client', admin_roles: [] };
assert.equal(canUseAdminHost(scoped, 'admin'), true);
assert.equal(canUseAdminHost(scoped, 'superadmin'), false);
assert.equal(canUseAdminHost(superAdmin, 'admin'), true);
assert.equal(canUseAdminHost(superAdmin, 'superadmin'), true);
assert.equal(canUseAdminHost(client, 'admin'), false);
assert.equal(canUseAdminHost(client, 'superadmin'), false);
assert.equal(canUseAdminHost(null, 'admin'), false);
assert.equal(canUseAdminHost(client, null), true);
console.log('admin-host checks passed');
