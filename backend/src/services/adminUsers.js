'use strict';
/**
 * Multi-admin management (docs/ADMIN_ROLES.md). Super-admin only (enforced
 * by route middleware). Source of truth for listing/guards is Firestore
 * adminUsers/{uid} (backend-only; rules deny clients) + adminInvites/{email}
 * for people without an account yet; enforcement is via Firebase custom
 * claims { admin:true, adminRoles:[...] } checked on every request.
 */
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { ADMIN_ROLES, normalizeRoles } = require('../utils/adminRoles');
const { auditAdmin, maskedEmail } = require('./adminAudit');

const now = () => fb.FieldValue.serverTimestamp();
const view = (id, d = {}) => ({
  uid: id, email: d.email || null, roles: normalizeRoles(d.roles),
  status: d.status || 'active', invited_by: d.invitedBy || null,
  updated_at: d.updatedAt?.toDate ? d.updatedAt.toDate().toISOString() : (d.updatedAt || null),
});

async function listAdmins() {
  const [snap, invites] = await Promise.all([
    fb.db.collection('adminUsers').get(),
    fb.db.collection('adminInvites').get().catch(() => ({ docs: [] })),
  ]);
  const admins = snap.docs.map((d) => view(d.id, d.data()));
  if (process.env.ADMIN_UID && !admins.some((a) => a.uid === process.env.ADMIN_UID)) {
    admins.unshift({ uid: process.env.ADMIN_UID, email: null, roles: ['super_admin'], status: 'active', source: 'env' });
  }
  return {
    admins,
    invites: invites.docs.map((d) => ({ email: d.id, roles: normalizeRoles(d.data().roles), status: 'invited' })),
    roles: ADMIN_ROLES,
  };
}

async function superCount() {
  const snap = await fb.db.collection('adminUsers').get();
  const supers = snap.docs.filter((d) => d.data().status !== 'revoked'
    && normalizeRoles(d.data().roles).includes('super_admin')).length;
  return supers + (process.env.ADMIN_UID ? 1 : 0);
}

function parseRoles(input) {
  const roles = normalizeRoles(input);
  if (!roles.length) throw new ApiError(400, `roles must include at least one of: ${ADMIN_ROLES.join(', ')}`, 'INVALID_ADMIN_ROLES');
  return roles.includes('super_admin') ? ['super_admin'] : roles;
}

async function applyClaims(uid, roles) {
  const target = await fb.auth.getUser(uid).catch(() => null);
  const existing = { ...(target?.customClaims || {}) };
  delete existing.admin; delete existing.adminRoles;
  await fb.auth.setCustomUserClaims(uid, roles.length
    ? { ...existing, admin: true, adminRoles: roles }
    : existing);
  if (fb.auth.revokeRefreshTokens) await fb.auth.revokeRefreshTokens(uid).catch(() => {});
  return target;
}

async function assignRoles(actor, { uid, email, roles: input } = {}) {
  const roles = parseRoles(input);
  let targetUid = String(uid || '').trim();
  const targetEmail = String(email || '').trim().toLowerCase();
  if (!targetUid && targetEmail) {
    const found = fb.auth.getUserByEmail
      ? await fb.auth.getUserByEmail(targetEmail).catch(() => null) : null;
    if (found) {
      // An unverified account squatting the invited email must never
      // receive admin roles: the real invitee proves mailbox control
      // by verifying, then the invite applies on login.
      if (found.emailVerified !== true) {
        throw new ApiError(409,
          'That email has an account but the email is not verified yet. Ask them to verify their email first, or invite them and it applies after verification.',
          'EMAIL_NOT_VERIFIED');
      }
      targetUid = found.uid;
    }
  }
  if (!targetUid && !targetEmail) throw new ApiError(400, 'uid or email is required', 'TARGET_REQUIRED');
  if (targetUid && targetUid === actor.uid) {
    throw new ApiError(403, 'You cannot change your own admin roles.', 'SELF_ROLE_CHANGE');
  }
  if (!targetUid) { // invite: applied automatically on first login with this email
    await fb.db.collection('adminInvites').doc(targetEmail).set({
      email: targetEmail, roles, invitedBy: actor.uid, updatedAt: now(), expiresAtMs: Date.now() + 7*24*60*60*1000,
    }, { merge: true });
    await auditAdmin(actor, 'admin_invite', {
      targetEmailMasked: maskedEmail(targetEmail),
      before: null, after: { roles, status: 'invited' },
    });
    return { status: 'invited', email: targetEmail, roles };
  }
  const ref = fb.db.collection('adminUsers').doc(targetUid);
  const before = (await ref.get()).data() || {};
  const wasSuper = normalizeRoles(before.roles).includes('super_admin') && before.status !== 'revoked';
  if (wasSuper && !roles.includes('super_admin') && (await superCount()) <= 1) {
    throw new ApiError(403, 'Cannot demote the last super admin.', 'LAST_SUPER_ADMIN');
  }
  const target = await applyClaims(targetUid, roles);
  await ref.set({
    uid: targetUid, email: target?.email || targetEmail || before.email || null,
    roles, status: 'active', invitedBy: before.invitedBy || actor.uid, updatedAt: now(),
  }, { merge: true });
  await fb.db.collection('users').doc(targetUid).set(
    { role: 'admin', isAdmin: true, adminRoles: roles, updatedAt: now() }, { merge: true });
  await auditAdmin(actor, 'admin_roles_assign', {
    targetUid, roles, previousRoles: normalizeRoles(before.roles),
    before: { roles: normalizeRoles(before.roles), status: before.status || null },
    after: { roles, status: 'active' },
  });
  return { status: 'active', uid: targetUid, email: target?.email || targetEmail || null, roles };
}

async function revokeAdmin(actor, targetUid) {
  targetUid = String(targetUid || '').trim();
  if (!targetUid) throw new ApiError(400, 'uid is required', 'TARGET_REQUIRED');
  if (targetUid === actor.uid) throw new ApiError(403, 'You cannot revoke your own admin access.', 'SELF_REVOKE');
  if (process.env.ADMIN_UID && targetUid === process.env.ADMIN_UID) {
    throw new ApiError(403, 'The configured ADMIN_UID super admin cannot be revoked here.', 'ENV_SUPER_ADMIN');
  }
  const ref = fb.db.collection('adminUsers').doc(targetUid);
  const before = (await ref.get()).data() || {};
  if (normalizeRoles(before.roles).includes('super_admin') && before.status !== 'revoked'
    && (await superCount()) <= 1) {
    throw new ApiError(403, 'Cannot revoke the last super admin.', 'LAST_SUPER_ADMIN');
  }
  await ref.set({ uid: targetUid, roles: [], status: 'revoked', updatedAt: now() }, { merge: true });
  await applyClaims(targetUid, []);
  const profile = await fb.db.collection('artisanProfiles').doc(targetUid).get();
  await fb.db.collection('users').doc(targetUid).set({
    role: profile.exists ? 'artisan' : 'client', isAdmin: false, adminRoles: [], updatedAt: now(),
  }, { merge: true });
  await auditAdmin(actor, 'admin_revoke', {
    targetUid, previousRoles: normalizeRoles(before.roles),
    before: { roles: normalizeRoles(before.roles), status: before.status || null },
    after: { roles: [], status: 'revoked' },
  });
  return { status: 'revoked', uid: targetUid, roles: [] };
}

/** On login: apply a pending invite matching the verified email, if any. */
async function applyInviteOnLogin(decoded) {
  const email = String(decoded.email || '').trim().toLowerCase();
  if (!email || decoded.admin === true) return null;
  const ref = fb.db.collection('adminInvites').doc(email);
  const snap = await ref.get().catch(() => null);
  if (!snap?.exists) return null;
  // Critical guard: mailbox control must be proven. An attacker who
  // registers the invited email unverified gets nothing; the invite
  // stays pending for the real invitee. Google sign-in carries
  // email_verified true from Firebase.
  const emailVerified = decoded.email_verified === true
    || decoded.firebase?.sign_in_provider === 'google.com';
  if (!emailVerified) {
    await auditAdmin({ uid: decoded.uid, email }, 'admin_invite_denied_unverified', {
      targetEmailMasked: maskedEmail(email), roles: normalizeRoles(snap.data().roles),
    });
    return null;
  }
  if (snap.data().expiresAtMs && Number(snap.data().expiresAtMs) < Date.now()) {
    await ref.delete().catch(() => {});
    await auditAdmin({ uid: decoded.uid, email }, 'admin_invite_expired', {
      targetEmailMasked: maskedEmail(email), roles: normalizeRoles(snap.data().roles),
    });
    return null;
  }
  const roles = parseRoles(snap.data().roles);
  await applyClaims(decoded.uid, roles);
  await fb.db.collection('adminUsers').doc(decoded.uid).set({
    uid: decoded.uid, email, roles, status: 'active',
    invitedBy: snap.data().invitedBy || null, updatedAt: now(),
  }, { merge: true });
  // Keep the profile role in sync like assignRoles does; without this a
  // stale token (minted before the claim) resolves as client and the
  // admin hosts 403 even though claims + adminUsers are correct.
  await fb.db.collection('users').doc(decoded.uid).set(
    { uid: decoded.uid, email, role: 'admin', isAdmin: true, adminRoles: roles, updatedAt: now() },
    { merge: true });
  await ref.delete().catch(() => {});
  await auditAdmin({ uid: snap.data().invitedBy || 'system', email: null }, 'admin_invite_accepted', {
    targetUid: decoded.uid, roles,
    before: { roles: [], status: 'invited' }, after: { roles, status: 'active' },
  });
  return roles; // claims take effect on next token refresh; role reported now
}

/** Active stored roles for a uid (adminUsers doc), [] when none/revoked.
 * Env ADMIN_UID is the break-glass super admin. Token claims are never
 * consulted: they can be stale after a revoke/demotion. */
async function storedRoles(uid) {
  if (!uid) return [];
  if (process.env.ADMIN_UID && uid === process.env.ADMIN_UID) return ['super_admin'];
  const snap = await fb.db.collection('adminUsers').doc(uid).get().catch(() => null);
  if (!snap?.exists || snap.data().status === 'revoked') return [];
  return normalizeRoles(snap.data().roles);
}

module.exports = { listAdmins, assignRoles, revokeAdmin, applyInviteOnLogin, parseRoles, storedRoles };
