const express = require('express');
const router = express.Router();
const fb = require('../config/firebase');
const { requireAdmin } = require('../middleware/auth');
const { MatchingService } = require('../services/matching');
const { ProformaService } = require('../services/proforma');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { publicArtisan, proformaView, notify } = require('../utils/helpers');
const { signFilePath, verifyFileLink } = require('../utils/fileLinks');
const { serveUpload } = require('../middleware/upload');

const now = () => fb.FieldValue.serverTimestamp();

/** Private files: admin Bearer token OR short-lived signed link (browser nav). */
function adminOrSignedLink(req, res, next) {
  if (verifyFileLink(req)) return next();
  return requireAdmin(req, res, next);
}

router.get('/artisans/:uid/id-document', adminOrSignedLink, asyncHandler(async (req, res) => {
  const privSnap = await fb.db.collection('privateArtisans').doc(req.params.uid).get();
  const priv = privSnap.exists ? privSnap.data() : {};
  return serveUpload(res, priv.idDocumentPath || priv.id_document_path, ['id-documents']);
}));

router.get('/proforma/:id/invoice', adminOrSignedLink, asyncHandler(async (req, res) => {
  const snap = await fb.db.collection('proformas').doc(req.params.id).get();
  if (!snap.exists) throw new ApiError(404, 'Proforma not found', 'PROFORMA_NOT_FOUND');
  return serveUpload(res, snap.data().invoice_document_path, ['proforma']);
}));

router.use(requireAdmin);

/** Verification queue: shape per adminService (data.artisans[].verification). */
router.get('/verification-queue', asyncHandler(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 100);
  const snap = await fb.db.collection('artisanProfiles').get();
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
        nin: priv.nin || '',
        // ID documents are private; admins get a short-lived signed link.
        id_document_url: (priv.idDocumentPath || priv.id_document_path)
          ? signFilePath(`/api/admin/artisans/${doc.id}/id-document`)
          : null,
        ndpr_consent: priv.ndprConsent === true,
        bank_verified: Boolean(priv.bankDetails?.bankVerified),
      },
    };
  }));
  return res.json({ success: true, count: artisans.length, data: { artisans } });
}));

async function setVerification(uid, approved, reason) {
  const ref = fb.db.collection('artisanProfiles').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Artisan not found', 'ARTISAN_NOT_FOUND');
  await ref.update({
    isVerified: approved, verified: approved,
    verificationStatus: approved ? 'approved' : 'rejected',
    ...(approved ? { verifiedAt: now() } : { rejectionReason: reason || '' }),
    updatedAt: now(),
  });
  if (approved) await MatchingService.recalcReputation(uid).catch(() => {});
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
  const artisan = await setVerification(req.params.uid, approved, req.body?.reason || '');
  return res.json({
    success: true,
    message: approved ? 'Artisan approved and verified' : 'Artisan rejected',
    data: { artisan, verified: approved },
  });
}));

router.post('/reject/:uid', asyncHandler(async (req, res) => {
  const artisan = await setVerification(req.params.uid, false, String(req.body?.reason || '').trim());
  return res.json({ success: true, message: 'Artisan rejected', data: { artisan, verified: false } });
}));

/** Analytics: shape per adminService.getAdminStats. */
router.get('/analytics', asyncHandler(async (req, res) => {
  const [usersSnap, jobsSnap, paymentsSnap, artisansSnap] = await Promise.all([
    fb.db.collection('users').get(),
    fb.db.collection('jobs').get(),
    fb.db.collection('payments').get(),
    fb.db.collection('artisanProfiles').get(),
  ]);
  const jobs = { open: 0, matched: 0, in_progress: 0, completed: 0, refunded: 0, total: jobsSnap.size };
  jobsSnap.forEach((d) => { const s = d.data().status; if (s in jobs) jobs[s]++; });
  let clients = 0; let admins = 0;
  usersSnap.forEach((d) => {
    if (d.data().role === 'client') clients++;
    if (d.data().role === 'admin') admins++;
  });
  let verifiedArtisans = 0;
  artisansSnap.forEach((d) => { if (d.data().isVerified || d.data().verified) verifiedArtisans++; });

  let totalHeld = 0; let totalMatchFees = 0; let totalCommission = 0; let totalVolume = 0;
  paymentsSnap.forEach((doc) => {
    const p = doc.data();
    if (['HELD', 'DISBURSED_PARTIAL', 'RELEASING'].includes(p.escrowStatus)) totalHeld += Number(p.amount || 0);
    if (p.status === 'paid') {
      totalMatchFees += Number(p.platformFee || 500);
      totalVolume += Number(p.amount || 0);
    }
    if (p.escrowStatus === 'RELEASED') totalCommission += Number(p.commission || 0);
  });

  return res.json({
    success: true,
    data: {
      users: { total: usersSnap.size, clients, artisans: artisansSnap.size, admins, verified_artisans: verifiedArtisans },
      jobs,
      revenue: { total_held: totalHeld, total_commission: totalCommission, gross_volume: totalVolume },
      total_match_fees: totalMatchFees,
    },
  });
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

module.exports = router;
