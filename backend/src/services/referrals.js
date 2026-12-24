const crypto = require('crypto');
const fb = require('../config/firebase');
const { Logger } = require('../utils/logger');
const { toIso } = require('../utils/helpers');

/**
 * Referrals qualify when the referred client's first job completes with
 * payment released (or split-settled). REFERRAL_REWARD_KOBO (default 0) is
 * the owner-configured reward snapshot at qualification time:
 * - > 0: the reward auto-credits the referrer's Artiva wallet (idempotent
 *   lot, status 'credited'); no manual payout.
 * - 0: tracking only — no reward promised or paid (status 'tracking_only').
 * Admins still see qualified referrals either way.
 */

const now = () => fb.FieldValue.serverTimestamp();
// Unambiguous alphabet (no 0/O/1/I/L) for codes read aloud / typed.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_RE = /^ART-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;

function normalizeCode(raw) {
  if (!raw) return null;
  const code = String(raw).trim().toUpperCase();
  return CODE_RE.test(code) ? code : null;
}

function generateCode() {
  const bytes = crypto.randomBytes(8);
  let suffix = '';
  for (const b of bytes) suffix += ALPHABET[b % ALPHABET.length];
  return `ART-${suffix}`;
}

function rewardKobo() {
  const n = Number(process.env.REFERRAL_REWARD_KOBO || 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function shareLink(code) {
  const frontend = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
  return `${frontend}/?ref=${code}`;
}

/**
 * Return the user's stable referral code, generating + claiming a unique one
 * on first use. Uniqueness is enforced by the referralCodes/{code} doc
 * claimed transactionally alongside the user record.
 */
async function ensureReferralCode(uid) {
  const userRef = fb.db.collection('users').doc(uid);
  const snap = await userRef.get();
  const existing = snap.exists ? normalizeCode(snap.data().referralCode) : null;
  if (existing) {
    // Backfill the lookup index for legacy rows.
    const indexRef = fb.db.collection('referralCodes').doc(existing);
    if (!(await indexRef.get()).exists) {
      await indexRef.set({ uid, createdAt: now() }, { merge: true });
    }
    return existing;
  }
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = generateCode();
    const indexRef = fb.db.collection('referralCodes').doc(code);
    let claimed = false;
    await fb.db.runTransaction(async (tx) => {
      const [indexSnap, userSnap] = await Promise.all([tx.get(indexRef), tx.get(userRef)]);
      const current = userSnap.exists ? normalizeCode(userSnap.data().referralCode) : null;
      if (current) { claimed = current; return; }
      if (indexSnap.exists) return; // collision: retry with a fresh code
      tx.set(indexRef, { uid, createdAt: now() });
      tx.set(userRef, { uid, referralCode: code, referralCodeCreatedAt: now(), updatedAt: now() }, { merge: true });
      claimed = code;
    });
    if (claimed) return claimed;
  }
  throw new Error('Could not generate a unique referral code; please retry.');
}

/**
 * Attribute a new account to a referrer, exactly once. Never throws and
 * never fails signup: returns { attributed, reason } where reason is one of
 * attributed | no_code | invalid_code | unknown_code | self_referral |
 * already_attributed.
 */
async function attributeReferral(uid, rawCode) {
  try {
    if (!rawCode) return { attributed: false, reason: 'no_code' };
    const code = normalizeCode(rawCode);
    if (!code) return { attributed: false, reason: 'invalid_code' };
    const indexSnap = await fb.db.collection('referralCodes').doc(code).get();
    if (!indexSnap.exists) return { attributed: false, reason: 'unknown_code' };
    const referrerUid = indexSnap.data().uid;
    if (!referrerUid || referrerUid === uid) return { attributed: false, reason: 'self_referral' };

    const userRef = fb.db.collection('users').doc(uid);
    let result = { attributed: false, reason: 'already_attributed' };
    await fb.db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      const data = snap.exists ? snap.data() : {};
      if (data.referredByUid) return; // attribution is stored once, never changed
      tx.set(userRef, {
        uid, referredByUid: referrerUid, referredByCode: code, referredAt: now(), updatedAt: now(),
      }, { merge: true });
      result = { attributed: true, reason: 'attributed', referrerUid };
    });
    if (result.attributed) Logger.info(`Referral attributed: ${uid} via code of ${referrerUid}`);
    return result;
  } catch (err) {
    Logger.warn(`Referral attribution failed for ${uid}: ${err.message}`);
    return { attributed: false, reason: 'error' };
  }
}

async function referralSummary(uid) {
  const code = await ensureReferralCode(uid);
  const snap = await fb.db.collection('users').where('referredByUid', '==', uid).limit(1000).get();
  let qualified = 0;
  snap.forEach((doc) => { if (doc.data().referralQualifiedAt) qualified++; });
  const reward = rewardKobo();
  return {
    referral_code: code,
    share_link: shareLink(code),
    counts: {
      signed_up: snap.size,
      first_job_completed: qualified,
      qualified,
    },
    reward: {
      kobo: reward,
      naira: reward / 100,
      configured: reward > 0,
      // Tracking only until the owner configures a reward; UI copy keys off this.
      note: reward > 0
        ? 'Reward is credited to your Artiva wallet when someone you invite completes their first paid job.'
        : 'Referrals are tracked; no reward amount is currently offered.',
    },
  };
}

/**
 * Qualify the referral behind a client when their first job's payment is
 * released / split-settled. Idempotent and never throws (money paths call
 * this after settlement commits).
 */
async function maybeQualifyReferral(clientUid, jobId) {
  try {
    if (!clientUid) return { qualified: false, reason: 'no_client' };
    const userRef = fb.db.collection('users').doc(clientUid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) return { qualified: false, reason: 'no_user' };
    const user = userSnap.data();
    if (!user.referredByUid) return { qualified: false, reason: 'not_referred' };
    if (user.referralQualifiedAt) {
      // Recovery: a previous qualification may have crashed before the
      // wallet credit landed. The grant is idempotent, so retry it.
      const snapshotReward = Number(user.referralRewardKobo || 0);
      if (snapshotReward > 0 && user.referralRewardStatus !== 'credited') {
        await creditReferralReward(user, clientUid, snapshotReward);
        return { qualified: false, reason: 'already_qualified', rewardCredited: true };
      }
      return { qualified: false, reason: 'already_qualified' };
    }

    // Confirm a released/split payment exists; the earliest one is the
    // qualifying job even if this hook fires late.
    const paymentsSnap = await fb.db.collection('payments').where('clientId', '==', clientUid).limit(1000).get();
    const settled = paymentsSnap.docs
      .map((d) => d.data())
      .filter((p) => ['RELEASED', 'SPLIT_SETTLED'].includes(p.escrowStatus));
    if (settled.length === 0) return { qualified: false, reason: 'no_released_job' };
    const settledAt = (p) => {
      const v = p.releasedAt || p.disputeSettlement?.decidedAt || p.updatedAt || p.paidAt;
      const d = v?.toDate ? v.toDate() : (v ? new Date(v) : null);
      return d && !Number.isNaN(d.getTime()) ? d.getTime() : Number.MAX_SAFE_INTEGER;
    };
    settled.sort((a, b) => settledAt(a) - settledAt(b));
    const qualifyingJobId = jobId && settled.some((p) => p.jobId === jobId) && settled.length === 1
      ? jobId : settled[0].jobId;

    const reward = rewardKobo();
    let qualified = false;
    await fb.db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      const current = snap.exists ? snap.data() : {};
      if (!current.referredByUid || current.referralQualifiedAt) return;
      tx.set(userRef, {
        referralQualifiedAt: now(),
        referralQualifyingJobId: qualifyingJobId,
        referralRewardKobo: reward,
        referralRewardStatus: reward > 0 ? 'pending_wallet_credit' : 'tracking_only',
        updatedAt: now(),
      }, { merge: true });
      qualified = true;
    });
    if (!qualified) return { qualified: false, reason: 'already_qualified' };

    let rewardCredited = false;
    if (reward > 0) {
      rewardCredited = await creditReferralReward(
        { ...user, referralQualifyingJobId: qualifyingJobId }, clientUid, reward,
      );
    }
    Logger.info(`Referral qualified: client ${clientUid} (job ${qualifyingJobId}), referrer ${user.referredByUid}, reward ${reward} kobo${rewardCredited ? ' credited to wallet' : ''}`);
    // In-app only (no WhatsApp template for referrals by design).
    await require('./notifications').notifyUser({
      uid: user.referredByUid,
      event: 'referral_qualified',
      jobId: qualifyingJobId,
      message: reward > 0
        ? `Someone you referred completed their first paid job. ₦${(reward / 100).toLocaleString()} has been credited to your Artiva wallet.`
        : 'Someone you referred completed their first paid job. Thanks for spreading the word!',
    }).catch(() => {});
    return { qualified: true, qualifyingJobId, rewardKobo: reward, rewardCredited };
  } catch (err) {
    Logger.warn(`Referral qualification check failed for ${clientUid}: ${err.message}`);
    return { qualified: false, reason: 'error' };
  }
}

/**
 * Credit the referrer's wallet exactly once (deterministic lot keyed by the
 * referred client) and mark the reward credited. Never throws into the
 * money path that triggered qualification; a failure leaves
 * 'pending_wallet_credit' for the recovery retry above.
 */
async function creditReferralReward(referredUser, referredUid, rewardKoboAmount) {
  try {
    const { WalletService } = require('./wallet');
    await WalletService.grantCredit({
      uid: referredUser.referredByUid,
      amountKobo: rewardKoboAmount,
      reason: 'Referral reward: invited client completed their first paid job',
      source: 'referral_reward',
      refType: 'referral',
      refId: referredUid,
      idempotencyKey: `referral_reward_${referredUid}`,
    });
    await fb.db.collection('users').doc(referredUid).set({
      referralRewardStatus: 'credited',
      referralRewardCreditedAt: now(),
      updatedAt: now(),
    }, { merge: true });
    return true;
  } catch (err) {
    Logger.warn(`Referral wallet credit failed for referrer ${referredUser.referredByUid}: ${err.message}`);
    return false;
  }
}

/** Admin: qualified referrals (wallet-credited or tracking-only), newest first. */
async function adminQualifiedReferrals() {
  const snap = await fb.db.collection('users').limit(1000).get();
  const qualified = snap.docs
    .map((d) => ({ uid: d.id, ...d.data() }))
    .filter((u) => u.referredByUid && u.referralQualifiedAt);
  const nameOf = async (uid) => {
    const s = await fb.db.collection('users').doc(uid).get();
    if (!s.exists) return null;
    const u = s.data();
    return [u.first_name || u.firstName, u.last_name || u.lastName].filter(Boolean).join(' ') || null;
  };
  const rows = await Promise.all(qualified.map(async (u) => ({
    referred_uid: u.uid,
    referred_name: [u.first_name, u.last_name].filter(Boolean).join(' ') || null,
    referrer_uid: u.referredByUid,
    referrer_name: await nameOf(u.referredByUid),
    referral_code: u.referredByCode || null,
    qualifying_job_id: u.referralQualifyingJobId || null,
    qualified_at: toIso(u.referralQualifiedAt),
    reward_kobo: Number(u.referralRewardKobo || 0),
    reward_naira: Number(u.referralRewardKobo || 0) / 100,
    reward_status: u.referralRewardStatus || 'tracking_only',
  })));
  rows.sort((a, b) => String(b.qualified_at || '').localeCompare(String(a.qualified_at || '')));
  return rows;
}

module.exports = {
  normalizeCode,
  generateCode,
  rewardKobo,
  shareLink,
  ensureReferralCode,
  attributeReferral,
  referralSummary,
  maybeQualifyReferral,
  adminQualifiedReferrals,
};
