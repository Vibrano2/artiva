const express = require('express');
const router = express.Router();
const fb = require('../config/firebase');
const { requireAdmin, requireRole } = require('../middleware/auth');
const { hasAdminRole, isSuperAdmin } = require('../utils/adminRoles');
const AdminUsers = require('../services/adminUsers');
const { MatchingService } = require('../services/matching');
const { ProformaService } = require('../services/proforma');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { publicArtisan, proformaView, notify } = require('../utils/helpers');
const { signFilePath, verifyFileLink } = require('../utils/fileLinks');
const { AdminAnalyticsService } = require('../services/adminAnalytics');
const { PromoService } = require('../services/promos');
const { WalletService } = require('../services/wallet');
const Catalogue = require('../services/catalogue');
const ArtisanServices = require('../services/artisanServices');
const AccountExtras = require('../services/accountExtras');
const Batch8 = require('../services/batch8');
const PublicProfiles = require('../services/publicProfiles');
const { serveUpload } = require('../middleware/upload');
const { auditAdmin } = require('../services/adminAudit');
const AdminMfa = require('../services/adminMfa');
const { mfaLimiter } = require('../middleware/security');

const now = () => fb.FieldValue.serverTimestamp();

/** Private files: admin Bearer token OR short-lived signed link (browser nav). */
function adminOrSignedLink(...roles) {
  return (req, res, next) => {
    if (verifyFileLink(req)) return next();
    return requireRole(...roles)(req, res, next);
  };
}

router.get('/artisans/:uid/id-document', adminOrSignedLink('support'), asyncHandler(async (req, res) => {
  const privSnap = await fb.db.collection('privateArtisans').doc(req.params.uid).get();
  const priv = privSnap.exists ? privSnap.data() : {};
  return serveUpload(res, priv.idDocumentPath || priv.id_document_path, ['id-documents']);
}));

router.get('/qualifications/:id/document', adminOrSignedLink('support'), asyncHandler(async (req, res) => {
  const path = await Batch8.qualificationDocumentPath(req.params.id);
  return serveUpload(res, path, ['qualifications']);
}));

router.get('/proforma/:id/invoice', adminOrSignedLink('finance'), asyncHandler(async (req, res) => {
  const snap = await fb.db.collection('proformas').doc(req.params.id).get();
  if (!snap.exists) throw new ApiError(404, 'Proforma not found', 'PROFORMA_NOT_FOUND');
  return serveUpload(res, snap.data().invoice_document_path, ['proforma']);
}));

router.get('/materials/orders/:id/delivery-proof', adminOrSignedLink('catalogue'), asyncHandler(async (req, res) => {
  const snap = await fb.db.collection('materialsOrders').doc(req.params.id).get();
  if (!snap.exists) throw new ApiError(404, 'Materials order not found', 'ORDER_NOT_FOUND');
  return serveUpload(res, snap.data().deliveryProofPath, ['materials-delivery']);
}));


/**
 * Scope map (docs/ADMIN_ROLES.md): every admin endpoint requires its role;
 * super_admin passes all; analytics is read-only GET on reporting routes.
 */
function adminScope(req, res, next) {
  const path = req.path; const method = req.method;
  let roles;
  // MFA self-service is for every admin (scoped and super); the reset
  // route itself re-checks super_admin. Enrolment must stay reachable
  // before the MFA gate is satisfied.
  if (path.startsWith('/mfa')) return next();
  if (path.startsWith('/admins') || path.startsWith('/security')) roles = ['super_admin'];
  else if (/^\/(verification-queue|verify|reject|trust|flags|safety|support|help)(\/|$)/.test(path)) roles = ['support'];
  else if (path === '/analytics') roles = ['analytics', 'finance'];
  else if (path === '/analytics/export.csv') roles = ['finance'];
  else if (path === '/ops') roles = method === 'GET' ? ['analytics', 'finance'] : ['finance'];
  else if (/^\/(promos|wallet|proforma-queue|proforma|pro-subscriptions)(\/|$)/.test(path)) roles = ['finance'];
  else if (path.startsWith('/catalogue') || path.startsWith('/artisan-services')) roles = ['catalogue'];
  else if (path.startsWith('/trade-change-requests')) roles = ['support'];
  else if (path.startsWith('/refund-requests')) roles = ['finance'];
  else if (path.startsWith('/qualifications')) roles = ['support'];
  else if (path === '/materials/analytics') roles = method === 'GET' ? ['analytics', 'catalogue', 'finance'] : ['catalogue'];
  else if (/^\/materials\/orders\/[^/]+\/(payouts|cancel)$/.test(path)) roles = ['finance'];
  else if (path.startsWith('/materials')) roles = ['catalogue'];
  else if (path === '/academy/stats') roles = method === 'GET' ? ['analytics', 'academy'] : ['academy'];
  else if (path.startsWith('/academy')) roles = ['academy'];
  else roles = ['super_admin']; // unknown admin route: fail closed to super
  if (!hasAdminRole(req.user, ...(method === 'GET' ? roles : roles.filter((r) => r !== 'analytics')))) {
    const err = new ApiError(403, `Administrator role required: ${roles.join(' or ')}.`, 'ADMIN_ROLE_REQUIRED');
    err.details = { required_roles: roles };
    return next(err);
  }
  return next();
}

router.use(requireAdmin);
router.use(adminScope);

/**
 * Admin MFA (docs/ADMIN_MFA.md). Any admin manages their own enrolment;
 * reset is super-admin only and needs the actor's current code. The
 * secret and recovery codes are returned once and never logged.
 */
router.get('/mfa/status', asyncHandler(async (req, res) => {
  const data = await AdminMfa.status(req.user, req.headers['x-admin-mfa']);
  return res.json({ success: true, data: { ...data, roles: req.adminRoles } });
}));
router.post('/mfa/enrol/start', mfaLimiter, asyncHandler(async (req, res) => {
  const data = await AdminMfa.startEnrolment(req.user, req.body || {});
  return res.json({ success: true, data });
}));
router.post('/mfa/enrol/confirm', mfaLimiter, asyncHandler(async (req, res) => {
  const data = await AdminMfa.confirmEnrolment(req.user, req.body || {});
  return res.json({ success: true, message: 'Two-factor authentication is on. Save your recovery codes somewhere safe.', data });
}));
router.post('/mfa/verify', mfaLimiter, asyncHandler(async (req, res) => {
  const data = await AdminMfa.verifySession(req.user, req.body || {});
  return res.json({ success: true, data });
}));
router.post('/mfa/recovery/regenerate', mfaLimiter, asyncHandler(async (req, res) => {
  const data = await AdminMfa.regenerateRecoveryCodes(req.user, req.body || {});
  return res.json({ success: true, message: 'New recovery codes created. Your old codes no longer work.', data });
}));
router.post('/mfa/reset', mfaLimiter, asyncHandler(async (req, res) => {
  if (!isSuperAdmin(req.user)) {
    throw new ApiError(403, 'Only a super admin can reset MFA.', 'ADMIN_ROLE_REQUIRED');
  }
  const data = await AdminMfa.resetMfa(req.user, req.body || {});
  return res.json({ success: true, message: 'MFA reset. That admin must set it up again at next sign-in.', data });
}));

/** Admin management (super only): list / invite-assign / revoke. */
router.get('/admins', asyncHandler(async (req, res) => {
  const data = await AdminUsers.listAdmins();
  return res.json({ success: true, data });
}));
router.post('/admins', asyncHandler(async (req, res) => {
  const result = await AdminUsers.assignRoles(req.user, req.body || {});
  return res.json({ success: true, message: result.status === 'invited'
    ? 'Invite recorded. Roles apply automatically when this email first signs in.'
    : 'Admin roles assigned. They apply on the user\'s next sign-in/token refresh.', data: result });
}));
router.patch('/admins/:uid', asyncHandler(async (req, res) => {
  const result = await AdminUsers.assignRoles(req.user, { uid: req.params.uid, roles: req.body?.roles });
  return res.json({ success: true, message: 'Admin roles updated.', data: result });
}));
router.delete('/admins/:uid', asyncHandler(async (req, res) => {
  const result = await AdminUsers.revokeAdmin(req.user, req.params.uid);
  return res.json({ success: true, message: 'Admin access revoked and sessions invalidated.', data: result });
}));

/**
 * Security detection status + recent alerts (super admin only via
 * adminScope; MFA gate applies). Includes payout-pause state and
 * honest alert-delivery configuration. Alert subjects stay hashed.
 */
router.get('/security/detection', asyncHandler(async (req, res) => {
  const SecurityDetection = require('../services/securityDetection');
  const data = await SecurityDetection.detectionStatus();
  return res.json({ success: true, data });
}));

/**
 * Account unlock (super admin only; fresh MFA step-up via the
 * SENSITIVE list in services/adminMfa.js). Body: { kind:
 * 'phone'|'email', identifier }. The identifier is hashed
 * server-side and never stored or echoed plain; the action is
 * audited in adminAuditLog and loginLockoutAudit.
 */
router.post('/security/unlock', asyncHandler(async (req, res) => {
  if (!isSuperAdmin(req.user)) {
    throw new ApiError(403, 'Only a super admin can unlock an account.', 'ADMIN_ROLE_REQUIRED');
  }
  const kind = String(req.body?.kind || '').trim().toLowerCase();
  if (!['phone', 'email'].includes(kind)) {
    throw new ApiError(400, 'kind must be phone or email.', 'INVALID_KIND');
  }
  const identifier = String(req.body?.identifier || '').trim();
  if (!identifier) throw new ApiError(400, 'identifier is required.', 'IDENTIFIER_REQUIRED');
  const Lockout = require('../services/accountLockout');
  const { contextFromReq } = require('../utils/requestContext');
  const ctx = contextFromReq(req);
  const result = await Lockout.unlockAccount(kind, identifier, {
    actorUid: req.user.uid, ctx,
  });
  await auditAdmin(req.user, 'account_unlocked', {
    kind, was_locked: result.wasLocked, existed: result.existed,
  }, ctx);
  return res.json({
    success: true,
    message: result.wasLocked
      ? 'Account unlocked. They can sign in again now.'
      : 'No active lock was found for that account. Any recorded failures were cleared.',
    data: { unlocked: true, was_locked: result.wasLocked },
  });
}));


/** Verification queue: shape per adminService (data.artisans[].verification). */
router.get('/verification-queue', asyncHandler(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 100);
  const snap = await fb.db.collection('artisanProfiles').limit(1000).get(); // bounded scan (P2 audit)
  const pending = snap.docs
    .filter((d) => !(d.data().isVerified || d.data().verified) && (d.data().verificationStatus || 'pending') !== 'rejected')
    .slice(0, limit);
  const artisans = await Promise.all(pending.map(async (doc) => {
    const privSnap = await fb.db.collection('privateArtisans').doc(doc.id).get();
    const priv = privSnap.exists ? privSnap.data() : {};
    return {
      ...publicArtisan(doc.id, doc.data()),
      phone: priv.phone || null,
      verification: {
        nin: isSuperAdmin(req.user) ? (priv.nin || '') : (priv.nin ? `*******${String(priv.nin).slice(-4)}` : ''),
        nin_masked: !isSuperAdmin(req.user),
        // ID documents are private; admins get a short-lived signed link.
        id_document_url: (priv.idDocumentPath || priv.id_document_path)
          ? signFilePath(`/api/admin/artisans/${doc.id}/id-document`)
          : null,
        ndpr_consent: priv.ndprConsent === true,
        bank_verified: Boolean(priv.bankDetails?.bankVerified),
        registration_method: doc.data().registrationMethod || 'standard',
        phone_verification: doc.data().phoneVerification || null,
      },
    };
  }));
  return res.json({ success: true, count: artisans.length, data: { artisans } });
}));

async function setVerification(uid, approved, reason, actor = null, attestation = null) {
  const ref = fb.db.collection('artisanProfiles').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Artisan not found', 'ARTISAN_NOT_FOUND');
  if (approved && actor?.uid && actor.uid === uid) {
    throw new ApiError(403, 'You cannot approve your own artisan verification.', 'SELF_APPROVAL_BLOCKED');
  }
  const isPilot = snap.data().registrationMethod === 'manual_pilot';
  // Manual pilot approval requires explicit attestation that the owner/admin
  // checked phone and ID by call/WhatsApp. This is manual verification,
  // never claimed as SMS-verified.
  if (approved && isPilot) {
    const a = attestation || {};
    if (a.method !== 'manual_pilot' || a.phone_checked !== true || a.id_checked !== true) {
      throw new ApiError(400, 'Manual pilot approval requires attestation: method manual_pilot with phone_checked and id_checked true.', 'MANUAL_ATTESTATION_REQUIRED');
    }
  }
  await ref.update({
    isVerified: approved, verified: approved,
    verificationStatus: approved ? 'approved' : 'rejected',
    ...(approved ? { verifiedAt: now() } : { rejectionReason: reason || '' }),
    ...(approved && isPilot ? {
      verificationMethod: 'manual_pilot',
      phoneVerification: 'manual_checked',
      manualAttestation: {
        method: 'manual_pilot', phone_checked: true, id_checked: true,
        approvedBy: actor?.uid || null, approvedByEmail: actor?.email || null,
        note: String(attestation.note || '').slice(0, 500), approvedAt: now(),
      },
    } : {}),
    updatedAt: now(),
  });
  await auditAdmin(actor, approved ? 'artisan_verification_approved' : 'artisan_verification_rejected', {
    artisanUid: uid,
    before: {
      is_verified: Boolean(snap.data().isVerified || snap.data().verified),
      verification_status: snap.data().verificationStatus || 'pending',
    },
    after: {
      is_verified: approved,
      verification_status: approved ? 'approved' : 'rejected',
    },
    method: isPilot ? 'manual_pilot' : 'standard',
    ...(approved && isPilot ? { attestation: { phone_checked: true, id_checked: true } } : {}),
    reason: reason || null,
  });
  if (approved) {
    await MatchingService.recalcReputation(uid).catch(() => {});
    // Verified artisans get their public profile slug immediately
    // (public by default; they can opt out in the profile editor).
    await PublicProfiles.ensureSlug(uid).catch((err) => Logger.warn(`Slug generation failed for ${uid}: ${err.message}`));
  } else {
    // Losing verification drops the trust tier to Unverified immediately.
    await require('../services/trust').recomputeQuietly(uid, 'verification_rejected');
  }
  await notify(uid, {
    type: approved ? 'verification_approved' : 'verification_rejected',
    dedupeState: `${approved ? 'approved' : 'rejected'}_from_${snap.data().verificationStatus || 'pending'}`,
    message: approved
      ? 'Congratulations! Your profile has been verified. You can now receive job matches.'
      : `Your verification submission was not approved${reason ? `: ${reason}` : '.'}`,
  }).catch(() => {});
  Logger.info(`Artisan ${approved ? 'approved' : 'rejected'}: ${uid}`);
  return publicArtisan(uid, { ...snap.data(), isVerified: approved, verified: approved });
}

/** Approve. (Legacy body { approved: false } still rejects; {} approves.) */
router.post('/verify/:uid', asyncHandler(async (req, res) => {
  const approved = req.body?.approved !== false;
  const artisan = await setVerification(req.params.uid, approved, req.body?.reason || '', req.user, req.body?.attestation || req.body);
  return res.json({
    success: true,
    message: approved ? 'Artisan approved and verified' : 'Artisan rejected',
    data: { artisan, verified: approved },
  });
}));

router.post('/reject/:uid', asyncHandler(async (req, res) => {
  const artisan = await setVerification(req.params.uid, false, String(req.body?.reason || '').trim(), req.user);
  return res.json({ success: true, message: 'Artisan rejected', data: { artisan, verified: false } });
}));

/**
 * Analytics: KPIs/series/breakdowns for ?from=&to= (inclusive Africa/Lagos
 * dates, default last 30 days, max 366) with previous-period deltas.
 * Legacy users/jobs/revenue/total_match_fees fields are kept for the
 * existing admin dashboard (revenue = fees + commission actually kept).
 */
router.get('/analytics', asyncHandler(async (req, res) => {
  const data = await AdminAnalyticsService.getAnalytics(req.query);
  return res.json({ success: true, data });
}));

/** CSV export: type=jobs|payments|payouts, same date range as analytics. */
router.get('/analytics/export.csv', asyncHandler(async (req, res) => {
  const result = await AdminAnalyticsService.exportCsv(req.query);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
  res.setHeader('X-Export-Truncated', String(result.truncated));
  res.setHeader('X-Export-Row-Count', String(result.rowCount));
  res.setHeader('X-Export-Total-Rows', String(result.totalRows));
  return res.send(result.csv);
}));

/** Operations queues: stuck escrows, failed executions, pending work. */
router.get('/ops', asyncHandler(async (req, res) => {
  const data = await AdminAnalyticsService.getOps(req.query);
  return res.json({ success: true, data });
}));

/** Retry a failed release/refund/dispute/proforma execution. */
router.post('/ops/retry', asyncHandler(async (req, res) => {
  const result = await AdminAnalyticsService.retryOps(req.user.uid, req.body || {});
  return res.json({ success: true, data: result });
}));

/** Promo codes: list / create / update (code immutable, limits guarded). */
router.get('/promos', asyncHandler(async (req, res) => {
  const promos = await PromoService.listPromos();
  return res.json({ success: true, count: promos.length, data: { promos } });
}));

router.post('/promos', asyncHandler(async (req, res) => {
  const promo = await PromoService.createPromo(req.body || {}, req.user.uid);
  return res.json({ success: true, message: 'Promo created', data: { promo } });
}));

router.patch('/promos/:code', asyncHandler(async (req, res) => {
  const promo = await PromoService.updatePromo(req.params.code, req.body || {}, req.user.uid);
  return res.json({ success: true, message: 'Promo updated', data: { promo } });
}));

/**
 * Grant wallet credit (reason required, audit-logged in the ledger).
 * Body: { uid, amount_kobo | amount_naira, reason, expiry_days? }
 */
router.post('/wallet/grant', asyncHandler(async (req, res) => {
  const uid = String(req.body.uid || req.body.user_id || '').trim();
  if (!uid) throw new ApiError(400, 'uid is required');
  if (uid === req.user.uid) throw new ApiError(403, 'You cannot grant wallet credit to yourself.', 'SELF_GRANT_BLOCKED');
  const [userSnap, artisanSnap] = await Promise.all([
    fb.db.collection('users').doc(uid).get(),
    fb.db.collection('artisanProfiles').doc(uid).get(),
  ]);
  if (!userSnap.exists && !artisanSnap.exists) {
    throw new ApiError(404, 'User not found', 'USER_NOT_FOUND');
  }
  let amountKobo = req.body.amount_kobo ?? req.body.amountKobo;
  if (amountKobo === undefined || amountKobo === null) {
    const naira = Number(req.body.amount_naira ?? req.body.amountNaira);
    if (!Number.isFinite(naira) || naira <= 0) {
      throw new ApiError(400, 'amount_kobo (or amount_naira) must be positive');
    }
    amountKobo = Math.round(naira * 100);
  }
  const dayStart = new Date(); dayStart.setUTCHours(0, 0, 0, 0);
  const prior = await fb.db.collection('walletLedger')
    .where('actorUid', '==', req.user.uid).limit(500).get().catch(() => ({ docs: [] }));
  const grantedToday = prior.docs.map((d) => d.data())
    .filter((x) => x.source === 'admin_grant' && x.type === 'credit'
      && new Date(x.createdAt?.toDate ? x.createdAt.toDate() : x.createdAt || 0) >= dayStart)
    .reduce((sum, x) => sum + Number(x.amountKobo || x.amount_kobo || 0), 0);
  if (grantedToday + Number(amountKobo) > 200_000_000) {
    throw new ApiError(429, 'Daily admin wallet-grant limit reached. A super admin must review further grants today.', 'GRANT_DAILY_LIMIT');
  }
  const result = await WalletService.grantCredit({
    uid,
    amountKobo: Number(amountKobo),
    reason: req.body.reason,
    source: 'admin_grant',
    refType: 'admin',
    refId: req.user.uid,
    actorUid: req.user.uid,
    expiryDays: req.body.expiry_days ?? req.body.expiryDays ?? null,
    idempotencyKey: req.body.idempotency_key || req.body.idempotencyKey || null,
  });
  Logger.info(`Admin ${req.user.uid} granted ${amountKobo} kobo wallet credit to ${uid}`);
  return res.json({
    success: true,
    message: 'Wallet credit granted',
    data: {
      uid,
      amount_kobo: result.amount_kobo,
      amount_naira: result.amount_naira,
      expires_at: result.expires_at,
      already_credited: result.alreadyCredited,
    },
  });
}));


/** Wallet withdrawal queue (finance): approve or reject, audit-logged. */
router.get('/wallet/withdrawals', asyncHandler(async (req, res) => {
  const withdrawals = await WalletService.listAdminWithdrawals(req.query.status || null);
  return res.json({ success: true, count: withdrawals.length, data: { withdrawals } });
}));

router.post('/wallet/withdrawals/:id/approve', asyncHandler(async (req, res) => {
  const withdrawal = await WalletService.decideWithdrawal(req.params.id, {
    approve: true, actorUid: req.user.uid, reason: req.body.reason || null,
  });
  await auditAdmin(req.user, 'wallet_withdrawal_approved', {
    withdrawal_id: withdrawal.id, uid: withdrawal.uid,
    amount_kobo: withdrawal.amount_kobo, status: withdrawal.status,
    test_mode: withdrawal.test_mode,
  });
  return res.json({ success: true, message: 'Withdrawal approved', data: { withdrawal } });
}));

router.post('/wallet/withdrawals/:id/reject', asyncHandler(async (req, res) => {
  const withdrawal = await WalletService.decideWithdrawal(req.params.id, {
    approve: false, actorUid: req.user.uid, reason: req.body.reason || null,
  });
  await auditAdmin(req.user, 'wallet_withdrawal_rejected', {
    withdrawal_id: withdrawal.id, uid: withdrawal.uid,
    amount_kobo: withdrawal.amount_kobo, status: withdrawal.status,
  });
  return res.json({ success: true, message: 'Withdrawal rejected', data: { withdrawal } });
}));

/**
 * Fixed-price catalogue: admin CRUD (slug immutable), reorder, and seeding
 * example drafts (always inactive, owner reviews price/scope, then activates).
 */
router.get('/catalogue', asyncHandler(async (req, res) => {
  const { services, total } = await Catalogue.listServices({
    admin: true,
    trade: req.query.trade, category: req.query.category, city: req.query.city,
    search: req.query.search || req.query.q, sort: req.query.sort,
    limit: req.query.limit || 100, offset: req.query.offset,
  });
  return res.json({ success: true, count: services.length, total, data: { services } });
}));

router.post('/catalogue/seed-examples', asyncHandler(async (req, res) => {
  const result = await Catalogue.seedExamples(req.user.uid);
  return res.json({
    success: true,
    message: result.created.length
      ? `${result.created.length} example service draft(s) created inactive. Review each price and scope, then activate.`
      : 'Example drafts already exist; nothing was overwritten.',
    data: result,
  });
}));

router.post('/catalogue/reorder', asyncHandler(async (req, res) => {
  const { services, total } = await Catalogue.reorderServices(req.body?.order, req.user.uid);
  return res.json({ success: true, message: 'Catalogue order updated', count: services.length, total, data: { services } });
}));

router.post('/catalogue', asyncHandler(async (req, res) => {
  const service = await Catalogue.createService(req.body || {}, req.user.uid);
  return res.status(201).json({
    success: true,
    message: service.active ? 'Catalogue service created and live' : 'Catalogue service created as an inactive draft',
    data: { service },
  });
}));

router.patch('/catalogue/:id', asyncHandler(async (req, res) => {
  const service = await Catalogue.updateService(req.params.id, req.body || {}, req.user.uid);
  return res.json({ success: true, message: 'Catalogue service updated', data: { service } });
}));

/** Artisan own services moderation queue (pending admin approval). */
router.get('/artisan-services', asyncHandler(async (req, res) => {
  const data = await ArtisanServices.adminQueue({ status: req.query.status });
  return res.json({ success: true, count: data.services.length, total: data.total, data });
}));

router.post('/artisan-services/:id/approve', asyncHandler(async (req, res) => {
  const service = await ArtisanServices.adminReview(req.params.id, req.user.uid, { approve: true });
  return res.json({ success: true, message: 'Artisan service approved and public.', data: { service } });
}));

router.post('/artisan-services/:id/reject', asyncHandler(async (req, res) => {
  const service = await ArtisanServices.adminReview(req.params.id, req.user.uid, {
    approve: false, reason: req.body?.reason,
  });
  return res.json({ success: true, message: 'Artisan service rejected with reason sent to the artisan.', data: { service } });
}));

/** Trade change requests queue. */
router.get('/trade-change-requests', asyncHandler(async (req, res) => {
  const data = await AccountExtras.adminTradeQueue();
  return res.json({ success: true, count: data.requests.length, total: data.total, data });
}));

router.post('/trade-change-requests/:id/approve', asyncHandler(async (req, res) => {
  const request = await AccountExtras.adminReviewTradeRequest(req.params.id, req.user.uid, { approve: true });
  return res.json({ success: true, message: 'Trade change approved.', data: { request } });
}));

router.post('/trade-change-requests/:id/reject', asyncHandler(async (req, res) => {
  const request = await AccountExtras.adminReviewTradeRequest(req.params.id, req.user.uid, {
    approve: false, reason: req.body?.reason,
  });
  return res.json({ success: true, message: 'Trade change rejected with reason sent to the artisan.', data: { request } });
}));

/** Refund requests queue (finance). Approval executes the escrow
 * refund through EscrowService; rejection needs a reason. */
router.get('/refund-requests', asyncHandler(async (req, res) => {
  const data = await Batch8.adminRefundQueue({ status: req.query.status });
  return res.json({ success: true, count: data.requests.length, total: data.total, data });
}));

router.post('/refund-requests/:id/approve', asyncHandler(async (req, res) => {
  const request = await Batch8.adminReviewRefund(req.params.id, req.user.uid, {
    approve: true, reason: req.body?.reason,
  });
  return res.json({ success: true, message: 'Refund approved and executed.', data: { request } });
}));

router.post('/refund-requests/:id/reject', asyncHandler(async (req, res) => {
  const request = await Batch8.adminReviewRefund(req.params.id, req.user.uid, {
    approve: false, reason: req.body?.reason,
  });
  return res.json({ success: true, message: 'Refund request rejected with reason sent to the client.', data: { request } });
}));

/** Qualifications queue (support). Documents are private: admin Bearer
 * or signed link only, never public. */
router.get('/qualifications', asyncHandler(async (req, res) => {
  const data = await Batch8.adminQualificationQueue({ status: req.query.status });
  return res.json({ success: true, count: data.qualifications.length, total: data.total, data });
}));

router.post('/qualifications/:id/approve', asyncHandler(async (req, res) => {
  const qualification = await Batch8.adminReviewQualification(req.params.id, req.user.uid, { approve: true });
  return res.json({ success: true, message: 'Qualification approved. Title now shows on the profile; document stays private.', data: { qualification } });
}));

router.post('/qualifications/:id/reject', asyncHandler(async (req, res) => {
  const qualification = await Batch8.adminReviewQualification(req.params.id, req.user.uid, {
    approve: false, reason: req.body?.reason,
  });
  return res.json({ success: true, message: 'Qualification rejected with reason sent to the artisan.', data: { qualification } });
}));

router.delete('/catalogue/:id', asyncHandler(async (req, res) => {
  const result = await Catalogue.deleteService(req.params.id);
  return res.json({
    success: true,
    message: 'Catalogue service deleted. Existing bookings keep their frozen price snapshot.',
    data: result,
  });
}));

/**
 * Trust tiers + badges (docs/TRUST_TIERS.md): distribution, artisan list,
 * near-promotion / near-demotion lists, background-check attestation and
 * manual tier override (reason + expiry, audit-logged, internal detail).
 */
const Trust = require('../services/trust');

router.get('/trust', asyncHandler(async (req, res) => {
  const data = await Trust.adminOverview(req.query);
  return res.json({ success: true, data });
}));

router.get('/trust/:uid', asyncHandler(async (req, res) => {
  const data = await Trust.adminDetail(req.params.uid);
  return res.json({ success: true, data });
}));

router.post('/trust/:uid/recompute', asyncHandler(async (req, res) => {
  const trust = await Trust.recompute(req.params.uid, { reason: 'admin_recompute' });
  return res.json({ success: true, message: 'Trust tier recomputed', data: { trust } });
}));

router.post('/trust/:uid/background-check', asyncHandler(async (req, res) => {
  const result = await Trust.grantBackgroundCheck(req.params.uid, req.body || {}, req.user.uid);
  return res.json({
    success: true,
    message: 'Background check attestation recorded by admin',
    data: result,
  });
}));

router.post('/trust/:uid/background-check/revoke', asyncHandler(async (req, res) => {
  const result = await Trust.revokeBackgroundCheck(req.params.uid, req.body || {}, req.user.uid);
  return res.json({ success: true, message: 'Background check attestation revoked', data: result });
}));

router.post('/trust/:uid/tier-override', asyncHandler(async (req, res) => {
  const result = await Trust.setTierOverride(req.params.uid, req.body || {}, req.user.uid);
  return res.json({ success: true, message: 'Tier override set', data: result });
}));

router.delete('/trust/:uid/tier-override', asyncHandler(async (req, res) => {
  const result = await Trust.clearTierOverride(req.params.uid, req.body || {}, req.user.uid);
  return res.json({ success: true, message: 'Tier override cleared', data: result });
}));

/** No-response flags: data is the artisan array (adminService accepts that shape). */
router.get('/flags', asyncHandler(async (req, res) => {
  const snap = await fb.db.collection('artisanProfiles').where('no_response_flags', '>', 0).get();
  const flags = snap.docs.map((d) => publicArtisan(d.id, d.data()));
  return res.json({ success: true, count: flags.length, data: flags });
}));

router.get('/proforma-queue', asyncHandler(async (req, res) => {
  const snap = await fb.db.collection('proformas').where('status', 'in', ['pending', 'processing']).get();
  const queue = snap.docs.map((d) => proformaView(d.id, d.data(), { admin: true }));
  return res.json({ success: true, count: queue.length, data: { queue } });
}));

router.post('/proforma/:id/approve', asyncHandler(async (req, res) => {
  const result = await ProformaService.approve(req.params.id, {
    supplierRecipientCode: req.body.supplier_recipient_code || req.body.supplierRecipientCode || '',
    notes: req.body.notes || '',
    adminUid: req.user.uid,
  });
  return res.json({ success: true, message: 'Proforma approved and payout initiated', data: result });
}));

router.post('/proforma/:id/reject', asyncHandler(async (req, res) => {
  const result = await ProformaService.reject(req.params.id, String(req.body.reason || '').trim());
  return res.json({ success: true, message: 'Proforma rejected', data: result });
}));

/**
 * Safety queue: SOS incidents + user reports, oldest first, with
 * acknowledge/resolve (notes required to resolve) and a suspend shortcut.
 * Every action is audit-logged (safetyAuditLog). Artiva alerts admins and
 * emergency contacts only, no police/emergency-services integration.
 */
const Safety = require('../services/safety');

router.get('/safety', asyncHandler(async (req, res) => {
  const data = await Safety.adminSafetyQueue();
  return res.json({ success: true, data });
}));

router.post('/safety/incidents/:id/acknowledge', asyncHandler(async (req, res) => {
  const incident = await Safety.adminUpdateIncident(req.user.uid, req.params.id, 'acknowledge', req.body || {});
  return res.json({ success: true, message: 'Incident acknowledged', data: { incident } });
}));

router.post('/safety/incidents/:id/resolve', asyncHandler(async (req, res) => {
  const incident = await Safety.adminUpdateIncident(req.user.uid, req.params.id, 'resolve', req.body || {});
  return res.json({ success: true, message: 'Incident resolved', data: { incident } });
}));

router.post('/safety/reports/:id/acknowledge', asyncHandler(async (req, res) => {
  const report = await Safety.adminUpdateReport(req.user.uid, req.params.id, 'acknowledge', req.body || {});
  return res.json({ success: true, message: 'Report acknowledged', data: { report } });
}));

router.post('/safety/reports/:id/resolve', asyncHandler(async (req, res) => {
  const report = await Safety.adminUpdateReport(req.user.uid, req.params.id, 'resolve', req.body || {});
  return res.json({ success: true, message: 'Report resolved', data: { report } });
}));

router.post('/safety/users/:uid/suspend', asyncHandler(async (req, res) => {
  const result = await Safety.adminSuspendUser(req.user.uid, req.params.uid, req.body || {}, req.user.adminRoles || []);
  return res.json({ success: true, message: 'User suspended', data: result });
}));

router.post('/safety/users/:uid/unsuspend', asyncHandler(async (req, res) => {
  const result = await Safety.adminUnsuspendUser(req.user.uid, req.params.uid, req.body || {});
  return res.json({ success: true, message: 'User unsuspended', data: result });
}));

/**
 * Support queue + help-centre article manager (docs/SUPPORT_HELP.md).
 * Queue is oldest-first; internal notes are admin-only and never shown
 * to the requester. Every action is audit-logged (supportAuditLog).
 */
const Support = require('../services/support');

router.get('/support', asyncHandler(async (req, res) => {
  const data = await Support.adminQueue({
    status: req.query.status || null,
    priority: req.query.priority || null,
    category: req.query.category || null,
    assigned: req.query.assigned || null,
    search: req.query.search || req.query.q || null,
    limit: req.query.limit,
  });
  return res.json({ success: true, count: data.tickets.length, data });
}));

router.get('/support/:id', asyncHandler(async (req, res) => {
  const data = await Support.adminGetTicket(req.params.id);
  return res.json({ success: true, data });
}));

router.post('/support/:id/reply', asyncHandler(async (req, res) => {
  const data = await Support.adminReply(req.user.uid, req.params.id, req.body || {});
  return res.json({ success: true, message: 'Reply sent to the requester.', data });
}));

router.post('/support/:id/note', asyncHandler(async (req, res) => {
  const data = await Support.adminNote(req.user.uid, req.params.id, req.body || {});
  return res.json({ success: true, message: 'Internal note added (admins only).', data });
}));

router.patch('/support/:id', asyncHandler(async (req, res) => {
  const data = await Support.adminUpdate(req.user.uid, req.params.id, req.body || {});
  return res.json({ success: true, message: 'Ticket updated.', data });
}));

router.get('/help/articles', asyncHandler(async (req, res) => {
  const articles = await Support.listArticles({
    search: req.query.search || req.query.q || null,
    category: req.query.category || null,
    admin: true,
  });
  return res.json({ success: true, count: articles.length, data: { articles } });
}));

router.post('/help/seed', asyncHandler(async (req, res) => {
  const result = await Support.seedArticles(req.user.uid);
  return res.json({
    success: true,
    message: result.created.length
      ? `${result.created.length} help article(s) seeded and published. Existing articles were not overwritten.`
      : 'Seed articles already exist; nothing was overwritten.',
    data: result,
  });
}));

router.post('/help/articles', asyncHandler(async (req, res) => {
  const article = await Support.createArticle(req.user.uid, req.body || {});
  return res.status(201).json({
    success: true,
    message: article.published ? 'Help article created and published.' : 'Help article created as a draft.',
    data: { article },
  });
}));

router.patch('/help/articles/:slug', asyncHandler(async (req, res) => {
  const article = await Support.updateArticle(req.user.uid, req.params.slug, req.body || {});
  return res.json({ success: true, message: 'Help article updated.', data: { article } });
}));

router.delete('/help/articles/:slug', asyncHandler(async (req, res) => {
  const result = await Support.deleteArticle(req.params.slug);
  return res.json({ success: true, message: 'Help article deleted.', data: result });
}));


/**
 * Artiva Pro subscriptions (docs/ARTIVA_PRO.md): list with lifecycle
 * counts, comped grant and revoke, both require a reason and are
 * audit-logged (proAuditLog). Revoke/expiry never deletes artisan data.
 */
const ArtivaPro = require('../services/artivaPro');

router.get('/pro-subscriptions', asyncHandler(async (req, res) => {
  const data = await ArtivaPro.adminList(req.query);
  return res.json({ success: true, count: data.subscriptions.length, data });
}));

router.post('/pro-subscriptions/:uid/grant', asyncHandler(async (req, res) => {
  const result = await ArtivaPro.adminGrant(req.user.uid, req.params.uid, req.body || {});
  return res.json({ success: true, message: 'Artiva Pro granted (comped).', data: result });
}));

router.post('/pro-subscriptions/:uid/revoke', asyncHandler(async (req, res) => {
  const result = await ArtivaPro.adminRevoke(req.user.uid, req.params.uid, req.body || {});
  return res.json({ success: true, message: 'Artiva Pro revoked; artisan is back on Free.', data: result });
}));


/**
 * Materials + supplier orders (docs/MATERIALS.md): supplier/item catalogue
 * CRUD (contact details private, admin only), inactive example seed, order
 * fulfilment (admin contacts the supplier manually, no integration),
 * manual payout recording (never an automatic payment), admin-decided
 * partial refunds, and materials analytics.
 */
const Materials = require('../services/materials');

router.get('/materials/suppliers', asyncHandler(async (req, res) => {
  const { suppliers, total } = await Materials.listSuppliers({
    admin: true, city: req.query.city,
    search: req.query.search || req.query.q,
    limit: req.query.limit || 100, offset: req.query.offset,
  });
  return res.json({ success: true, count: suppliers.length, total, data: { suppliers } });
}));

router.post('/materials/suppliers', asyncHandler(async (req, res) => {
  const supplier = await Materials.createSupplier(req.body || {}, req.user.uid);
  return res.status(201).json({
    success: true,
    message: supplier.active ? 'Supplier created and live' : 'Supplier created as an inactive draft',
    data: { supplier },
  });
}));

router.patch('/materials/suppliers/:id', asyncHandler(async (req, res) => {
  const supplier = await Materials.updateSupplier(req.params.id, req.body || {}, req.user.uid);
  return res.json({ success: true, message: 'Supplier updated', data: { supplier } });
}));

router.delete('/materials/suppliers/:id', asyncHandler(async (req, res) => {
  const result = await Materials.deleteSupplier(req.params.id);
  return res.json({ success: true, message: 'Supplier deleted.', data: result });
}));

router.get('/materials/items', asyncHandler(async (req, res) => {
  const { items, total } = await Materials.listItems({
    admin: true,
    search: req.query.search || req.query.q,
    category: req.query.category, trade: req.query.trade,
    supplierId: req.query.supplier_id || req.query.supplierId,
    city: req.query.city,
    stockStatus: req.query.stock_status || req.query.stockStatus,
    sort: req.query.sort,
    limit: req.query.limit || 100, offset: req.query.offset,
  });
  return res.json({ success: true, count: items.length, total, data: { items } });
}));

router.post('/materials/items', asyncHandler(async (req, res) => {
  const item = await Materials.createItem(req.body || {}, req.user.uid);
  return res.status(201).json({
    success: true,
    message: item.active ? 'Material item created and live' : 'Material item created as an inactive draft',
    data: { item },
  });
}));

router.patch('/materials/items/:id', asyncHandler(async (req, res) => {
  const item = await Materials.updateItem(req.params.id, req.body || {}, req.user.uid);
  return res.json({ success: true, message: 'Material item updated', data: { item } });
}));

router.delete('/materials/items/:id', asyncHandler(async (req, res) => {
  const result = await Materials.deleteItem(req.params.id);
  return res.json({
    success: true,
    message: 'Material item deleted. Existing orders keep their frozen price snapshot.',
    data: result,
  });
}));

router.post('/materials/seed-examples', asyncHandler(async (req, res) => {
  const result = await Materials.seedExamples(req.user.uid);
  return res.json({
    success: true,
    message: result.created.length
      ? `${result.created.length} example draft(s) created inactive. Add real supplier contact details, review prices, then activate.`
      : 'Example drafts already exist; nothing was overwritten.',
    data: result,
  });
}));

router.get('/materials/orders', asyncHandler(async (req, res) => {
  const { orders, total } = await Materials.adminListOrders({
    status: req.query.status,
    search: req.query.search || req.query.q,
    limit: req.query.limit, offset: req.query.offset,
  });
  return res.json({ success: true, count: orders.length, total, data: { orders } });
}));

router.get('/materials/orders/:id', asyncHandler(async (req, res) => {
  const order = await Materials.adminGetOrder(req.params.id);
  return res.json({ success: true, data: { order } });
}));

router.post('/materials/orders/:id/advance', asyncHandler(async (req, res) => {
  const order = await Materials.advanceOrder(req.params.id, req.user.uid, req.body || {});
  return res.json({ success: true, message: `Materials order moved to ${order.status}.`, data: { order } });
}));

router.post('/materials/orders/:id/confirm-delivery', asyncHandler(async (req, res) => {
  const order = await Materials.confirmDelivery(req.params.id, req.user.uid, true, req.body || {});
  return res.json({ success: true, message: 'Materials delivery confirmed.', data: { order } });
}));

router.post('/materials/orders/:id/payouts', asyncHandler(async (req, res) => {
  const result = await Materials.recordPayout(req.params.id, req.user.uid, req.body || {});
  return res.json({
    success: true,
    message: result.already_recorded
      ? 'That manual payout was already recorded; nothing was recorded twice.'
      : 'Manual payout recorded. This records a transfer you made outside Artiva, no automatic payment was sent.',
    data: result,
  });
}));

router.post('/materials/orders/:id/cancel', asyncHandler(async (req, res) => {
  const order = await Materials.cancelOrder(
    req.params.id, { uid: req.user.uid, isAdmin: true }, req.body || {},
  );
  return res.json({ success: true, message: 'Materials order cancelled.', data: { order } });
}));

router.get('/materials/analytics', asyncHandler(async (req, res) => {
  const range = require('../services/adminAnalytics').parseRange(req.query);
  const data = await Materials.getAnalyticsSummary({ start: range.start, end: range.end });
  return res.json({
    success: true,
    data: {
      range: { from: range.from, to: range.to, timezone: 'Africa/Lagos' },
      ...data,
    },
  });
}));


/**
 * Artisan Academy (docs/ACADEMY.md): module/lesson/question CRUD (admin
 * views include correct answers; artisan views never do), idempotent core
 * seed, and completion stats. Publishing a new core module lapses the
 * Academy Certified badge until artisans pass it (sync in the service).
 */
const Academy = require('../services/academy');

router.get('/academy/modules', asyncHandler(async (req, res) => {
  const modules = await Academy.adminListModules();
  return res.json({ success: true, count: modules.length, data: { modules } });
}));

router.post('/academy/seed', asyncHandler(async (req, res) => {
  const result = await Academy.seedCoreModules(req.user.uid);
  return res.json({
    success: true,
    message: result.created.length
      ? `Seeded ${result.created.length} core Academy module(s).`
      : 'Core Academy modules already exist; nothing was overwritten.',
    data: result,
  });
}));

router.get('/academy/stats', asyncHandler(async (req, res) => {
  const stats = await Academy.adminStats();
  return res.json({ success: true, data: { stats } });
}));

router.post('/academy/modules', asyncHandler(async (req, res) => {
  const module_ = await Academy.adminCreateModule(req.user.uid, req.body || {});
  return res.status(201).json({ success: true, message: 'Academy module created.', data: { module: module_ } });
}));

router.patch('/academy/modules/:moduleId', asyncHandler(async (req, res) => {
  const module_ = await Academy.adminUpdateModule(req.user.uid, req.params.moduleId, req.body || {});
  return res.json({ success: true, message: 'Academy module updated.', data: { module: module_ } });
}));

router.delete('/academy/modules/:moduleId', asyncHandler(async (req, res) => {
  const result = await Academy.adminDeleteModule(req.user.uid, req.params.moduleId);
  return res.json({ success: true, message: 'Academy module deleted.', data: result });
}));

router.post('/academy/modules/:moduleId/lessons', asyncHandler(async (req, res) => {
  const module_ = await Academy.adminSaveLesson(req.user.uid, req.params.moduleId, null, req.body || {});
  return res.status(201).json({ success: true, message: 'Lesson added.', data: { module: module_ } });
}));

router.patch('/academy/modules/:moduleId/lessons/:lessonId', asyncHandler(async (req, res) => {
  const module_ = await Academy.adminSaveLesson(
    req.user.uid, req.params.moduleId, req.params.lessonId, req.body || {},
  );
  return res.json({ success: true, message: 'Lesson updated.', data: { module: module_ } });
}));

router.delete('/academy/modules/:moduleId/lessons/:lessonId', asyncHandler(async (req, res) => {
  const module_ = await Academy.adminDeleteLesson(
    req.user.uid, req.params.moduleId, req.params.lessonId,
  );
  return res.json({ success: true, message: 'Lesson deleted.', data: { module: module_ } });
}));

router.post('/academy/modules/:moduleId/questions', asyncHandler(async (req, res) => {
  const question = await Academy.adminSaveQuestion(req.user.uid, req.params.moduleId, null, req.body || {});
  return res.status(201).json({ success: true, message: 'Quiz question added.', data: { question } });
}));

router.patch('/academy/modules/:moduleId/questions/:questionId', asyncHandler(async (req, res) => {
  const question = await Academy.adminSaveQuestion(
    req.user.uid, req.params.moduleId, req.params.questionId, req.body || {},
  );
  return res.json({ success: true, message: 'Quiz question updated.', data: { question } });
}));

router.delete('/academy/modules/:moduleId/questions/:questionId', asyncHandler(async (req, res) => {
  const result = await Academy.adminDeleteQuestion(
    req.user.uid, req.params.moduleId, req.params.questionId,
  );
  return res.json({ success: true, message: 'Quiz question deleted.', data: result });
}));

module.exports = router;
