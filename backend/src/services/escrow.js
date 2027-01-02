const crypto = require('crypto');
const fb = require('../config/firebase');
const { PaystackService } = require('./paystack');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { round2, analytics, isAdminUser } = require('../utils/helpers');
const NotificationService = require('./notifications');
const { WalletService, withLocks, walletLockKey } = require('./wallet');
const { PromoService, promoLockKey } = require('./promos');
const ArtivaPro = require('./artivaPro');
const { GuaranteeService } = require('./guarantee');

/**
 * Funding model (promo + wallet):
 * - Gross escrow obligation is jobValue + ₦500 fee + guarantee levy when
 *   the guarantee fund is enabled (`amount`, legacy naira field; levy is 0
 *   and no line exists while GUARANTEE_LEVY_PERCENT is unset/0). Artisan
 *   payout math is unchanged by funding source or by the levy.
 * - Client funds it with cash (Paystack) + wallet credits + a platform-funded
 *   promo discount: cashDue = gross − promoDiscount − walletApplied >= 0.
 * - Wallet funds are reserved at checkout init and debited only when payment
 *   confirms; promo holds count toward limits at init and redemption is
 *   claimed in the same transaction that marks payment HELD.
 * - Zero-cash checkouts (wallet and/or promo cover everything) fund escrow
 *   directly with no Paystack charge.
 * - Refunds return what the client actually paid: cash via Paystack, wallet
 *   portion re-credited to wallet, promo portion extinguished.
 */

const PLATFORM_MATCH_FEE = 500; // ₦500 flat platform fee (preserved)
const COMMISSION_RATE = 0.10;   // 10% of job value for Free artisans (preserved)
// Artiva Pro artisans pay a lower commission (default 7%, env
// ARTIVA_PRO_COMMISSION_PERCENT) while Pro is active/in grace. The rate
// that applies to a job is SNAPSHOTTED onto the payment at payment
// confirmation (commissionPercent/commissionPlan), so later plan changes
// never alter held or settled jobs. See docs/ARTIVA_PRO.md.
const HELD_STATES = ['HELD', 'DISBURSED_PARTIAL']; // legacy partial-disbursement marker counts as held

const now = () => fb.FieldValue.serverTimestamp();
const jobValueOf = (job) => Number(job.locked_job_value ?? job.budget ?? job.job_value ?? 0);

const EscrowService = {
  PLATFORM_MATCH_FEE,
  COMMISSION_RATE,
  HELD_STATES,

  calculateBreakdown(jobValue, { promoDiscountKobo = 0, walletAppliedKobo = 0, commissionPercent = null, guarantee = null } = {}) {
    const value = round2(jobValue);
    const percent = commissionPercent === null || commissionPercent === undefined
      ? ArtivaPro.FREE_COMMISSION_PERCENT
      : Number(commissionPercent);
    const jobValueKoboExact = Math.round(value * 100);
    const commissionKoboExact = Math.round((jobValueKoboExact * percent) / 100);
    const commission = commissionKoboExact / 100;
    // Guarantee levy snapshot (client line item; 0 while the fund is off).
    const guaranteeLevyKobo = Math.max(Math.round(Number(guarantee?.guaranteeLevyKobo) || 0), 0);
    const total = round2(value + PLATFORM_MATCH_FEE + guaranteeLevyKobo / 100);
    const grossTotalKobo = Math.round(total * 100);
    const promo = Math.min(Math.max(Math.round(promoDiscountKobo) || 0, 0), grossTotalKobo);
    const wallet = Math.min(Math.max(Math.round(walletAppliedKobo) || 0, 0), grossTotalKobo - promo);
    const cashDueKobo = grossTotalKobo - promo - wallet;
    return {
      jobValue: value,
      jobValueKobo: Math.round(value * 100),
      platformFee: PLATFORM_MATCH_FEE,
      platformFeeKobo: PLATFORM_MATCH_FEE * 100,
      guaranteeActive: guaranteeLevyKobo > 0,
      guaranteeLevy: round2(guaranteeLevyKobo / 100),
      guaranteeLevyKobo,
      guaranteeLevyPercent: guaranteeLevyKobo > 0 ? Number(guarantee?.guaranteeLevyPercent || 0) : 0,
      guaranteeCapKobo: guaranteeLevyKobo > 0 ? Math.max(Number(guarantee?.guaranteeCapKobo || 0), 0) : 0,
      guaranteeWindowDays: guaranteeLevyKobo > 0 ? Math.max(Number(guarantee?.guaranteeWindowDays || 0), 0) : 0,
      total,
      totalInKobo: grossTotalKobo,
      grossTotalKobo,
      promoDiscountKobo: promo,
      promoDiscount: round2(promo / 100),
      walletAppliedKobo: wallet,
      walletApplied: round2(wallet / 100),
      cashDueKobo,
      cashDue: round2(cashDueKobo / 100),
      commission,
      commissionKobo: commissionKoboExact,
      commissionPercent: percent,
      commissionRate: percent / 100,
      artisanLabor: (jobValueKoboExact - commissionKoboExact) / 100,
      artisanLaborKobo: jobValueKoboExact - commissionKoboExact,
    };
  },

  /**
   * Breakdown from a stored payment's commission snapshot. Held/settled
   * jobs always settle at the rate frozen at payment confirmation, even
   * if the artisan has since upgraded, downgraded or been revoked.
   * Legacy payments without a snapshot keep the stored commission, else
   * the Free 10% they were created under.
   */
  breakdownForPayment(payment) {
    const jobValue = Number(payment.jobValue || 0);
    let percent = payment.commissionPercent ?? payment.breakdown?.commissionPercent;
    if (percent === undefined || percent === null) {
      const storedCommission = payment.commission ?? payment.breakdown?.commission;
      percent = jobValue > 0 && storedCommission !== undefined && storedCommission !== null
        ? Math.round(((Number(storedCommission) / jobValue) * 100) * 10000) / 10000
        : ArtivaPro.FREE_COMMISSION_PERCENT;
    }
    const breakdown = this.calculateBreakdown(jobValue, {
      commissionPercent: percent,
      guarantee: GuaranteeService.snapshotOfPayment(payment),
    });
    return {
      ...breakdown,
      commissionPlan: payment.commissionPlan || payment.breakdown?.commissionPlan
        || (percent < ArtivaPro.FREE_COMMISSION_PERCENT ? 'pro' : 'free'),
    };
  },

  /** Funding fields of a stored payment, with legacy fallbacks (all cash). */
  fundingOf(payment) {
    const grossTotalKobo = Number(payment.grossTotalKobo)
      || Math.round(Number(payment.amount || 0) * 100);
    const promoDiscountKobo = Math.max(Number(payment.promoDiscountKobo || 0), 0);
    const walletAppliedKobo = Math.max(Number(payment.walletAppliedKobo || 0), 0);
    const cashDueKobo = payment.cashDueKobo === undefined || payment.cashDueKobo === null
      ? Math.max(grossTotalKobo - promoDiscountKobo - walletAppliedKobo, 0)
      : Number(payment.cashDueKobo);
    const guaranteeLevyKobo = Math.max(Number(payment.guaranteeLevyKobo || 0), 0);
    return { grossTotalKobo, promoDiscountKobo, walletAppliedKobo, cashDueKobo, guaranteeLevyKobo };
  },

  /**
   * How a client-bound amount splits across funding sources.
   * - refund outcome: entitlement is gross − disbursed − promo (promo
   *   extinguished first), then wallet re-credit, then cash.
   * - split outcome: client share is unchanged by promo (platform absorbs
   *   the discount); wallet portion is re-credited first, rest cash.
   */
  refundAllocation(payment, { outcome = 'refund', clientAmountKobo = null, disbursedKobo = 0, guaranteeLevyRetainedKobo = 0 } = {}) {
    const funding = this.fundingOf(payment);
    // Full refund returns the guarantee levy too, unless a claim was made
    // (caller passes the retained levy; it then stays in the fund). Split
    // keeps the levy in the fund: the job completes and stays claimable.
    const retainedKobo = Math.min(
      Math.max(Number(guaranteeLevyRetainedKobo) || 0, 0), funding.guaranteeLevyKobo,
    );
    const entitlementKobo = outcome === 'split'
      ? Math.max(Number(clientAmountKobo || 0), 0)
      : Math.max(funding.grossTotalKobo - disbursedKobo - funding.promoDiscountKobo - retainedKobo, 0);
    const walletRefundKobo = Math.min(funding.walletAppliedKobo, entitlementKobo);
    const cashRefundKobo = entitlementKobo - walletRefundKobo;
    return {
      entitlementKobo,
      walletRefundKobo,
      cashRefundKobo,
      promoExtinguishedKobo: outcome === 'split' ? 0 : funding.promoDiscountKobo,
      guaranteeLevyKobo: funding.guaranteeLevyKobo,
      guaranteeLevyRetainedKobo: outcome === 'split' ? funding.guaranteeLevyKobo : retainedKobo,
      guaranteeLevyRefundedKobo: outcome === 'split' ? 0 : funding.guaranteeLevyKobo - retainedKobo,
    };
  },

  /** Load + authorize a payable job/match for checkout (preview or init). */
  async _loadPayableJob({ matchId, jobId, clientUid }) {
    let match = null;
    if (matchId) {
      const matchSnap = await fb.db.collection('matches').doc(matchId).get();
      if (!matchSnap.exists) throw new ApiError(404, 'Match not found. Select an artisan first.', 'MATCH_NOT_FOUND');
      match = matchSnap.data();
      jobId = match.jobId;
      if (match.clientId !== clientUid) throw new ApiError(403, 'This match belongs to another client.', 'PERMISSION_DENIED');
      if (match.status !== 'accepted') throw new ApiError(409, 'Select this artisan before paying.', 'MATCH_NOT_ACCEPTED');
    }
    if (!jobId) throw new ApiError(400, 'match_id is required', 'MATCH_REQUIRED');
    const jobRef = fb.db.collection('jobs').doc(jobId);
    const jobSnap = await jobRef.get();
    if (!jobSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
    const job = jobSnap.data();
    if (job.clientId !== clientUid) throw new ApiError(403, 'Only the job owner can pay for this job.', 'PERMISSION_DENIED');
    if (!job.artisanId) throw new ApiError(409, 'Select an artisan before paying.', 'NO_ARTISAN_SELECTED');
    if (match && match.artisanId !== job.artisanId) throw new ApiError(409, 'The selected artisan has changed. Re-select before paying.', 'MATCH_STALE');
    if (['completed', 'refunded', 'cancelled'].includes(job.status)) {
      throw new ApiError(409, `Job is ${job.status} and cannot be paid.`, 'JOB_NOT_PAYABLE');
    }
    if (job.status !== 'matched') throw new ApiError(409, `Job in status '${job.status}' cannot be paid.`, 'JOB_NOT_PAYABLE');
    const escrow = job.escrowStatus || 'unfunded';
    if (!['unfunded', 'pending'].includes(escrow)) {
      throw new ApiError(409, `Escrow is ${escrow}; this job cannot be paid again.`, 'JOB_NOT_PAYABLE');
    }
    const jobValue = jobValueOf(job);
    if (!Number.isFinite(jobValue) || jobValue <= 0) throw new ApiError(400, 'A valid agreed price is required for checkout.', 'INVALID_AMOUNT');
    return { match, jobId, jobRef, job, jobValue };
  },

  /**
   * Checkout preview: promo validation + wallet balance + exact breakdown.
   * Claims nothing (no hold, no reservation).
   */
  async previewCheckout({ matchId, jobId, clientUid, promoCode, walletAmountKobo, useWallet }) {
    const { jobId: resolvedJobId, job, jobValue } = await this._loadPayableJob({ matchId, jobId, clientUid });
    // Provisional: the binding rate is snapshotted at payment confirmation.
    const terms = await ArtivaPro.commissionForArtisan(job.artisanId);
    const guarantee = GuaranteeService.snapshotFor(Math.round(jobValue * 100));
    const base = this.calculateBreakdown(jobValue, { commissionPercent: terms.commissionPercent, guarantee });
    let promo = null;
    let promoDiscountKobo = 0;
    if (promoCode) {
      const preview = await PromoService.previewPromo({
        code: promoCode, uid: clientUid, jobId: resolvedJobId,
        jobValueKobo: base.jobValueKobo, grossTotalKobo: base.grossTotalKobo,
        trade: job.trade || job.trade_needed,
      });
      promo = { code: preview.code, discount_kobo: preview.discountKobo, discount_naira: round2(preview.discountKobo / 100) };
      promoDiscountKobo = preview.discountKobo;
    }
    const wallet = await WalletService.getWallet(clientUid);
    const dueAfterPromo = base.grossTotalKobo - promoDiscountKobo;
    let walletAppliedKobo = 0;
    if (walletAmountKobo !== undefined && walletAmountKobo !== null) {
      if (!Number.isInteger(Number(walletAmountKobo)) || Number(walletAmountKobo) < 0) {
        throw new ApiError(400, 'wallet_amount_kobo must be a non-negative integer.', 'INVALID_AMOUNT');
      }
      walletAppliedKobo = Number(walletAmountKobo);
      if (walletAppliedKobo > dueAfterPromo) {
        throw new ApiError(400, 'Wallet amount exceeds the amount due after promo.', 'WALLET_EXCEEDS_DUE', {
          due_after_promo_kobo: dueAfterPromo,
        });
      }
      if (walletAppliedKobo > wallet.available_kobo) {
        throw new ApiError(409, 'Insufficient wallet balance for the requested amount.', 'WALLET_INSUFFICIENT', {
          available_kobo: wallet.available_kobo, requested_kobo: walletAppliedKobo,
        });
      }
    } else if (useWallet) {
      walletAppliedKobo = Math.min(wallet.available_kobo, dueAfterPromo);
    }
    const breakdown = { ...this.calculateBreakdown(jobValue, { promoDiscountKobo, walletAppliedKobo, commissionPercent: terms.commissionPercent, guarantee }), commissionPlan: terms.plan };
    return {
      job_id: resolvedJobId,
      guarantee: GuaranteeService.publicState(),
      breakdown,
      promo,
      wallet: {
        available_kobo: wallet.available_kobo,
        available_naira: wallet.available_naira,
        applied_kobo: walletAppliedKobo,
        applied_naira: round2(walletAppliedKobo / 100),
        reserved_kobo: wallet.reserved_kobo,
        expiring_soon_kobo: wallet.expiring_soon_kobo,
        next_expiry_at: wallet.next_expiry_at,
      },
      cash_due_kobo: breakdown.cashDueKobo,
      cash_due_naira: breakdown.cashDue,
    };
  },

  /**
   * Initialize checkout for the owning client only, for a payable job
   * (artisan selected, not paid/completed/refunded/released).
   * Accepts the frontend's match_id or a jobId, an optional promo_code and
   * wallet_amount_kobo / use_wallet. Superseded checkouts release their
   * promo hold + wallet reservation. Zero-cash checkouts fund immediately.
   */
  async initializeEscrow({ matchId, jobId, clientUid, email, promoCode, walletAmountKobo, useWallet }) {
    return withLocks([walletLockKey(clientUid), promoCode ? promoLockKey(String(promoCode).trim().toUpperCase()) : null], async () => {
      const loaded = await this._loadPayableJob({ matchId, jobId, clientUid });
      jobId = loaded.jobId;
      const { jobRef, job, jobValue } = loaded;
      if (PaystackService.isLiveMode() && (job.demoArtisan === true || job.demo_artisan === true)) {
        throw new ApiError(409, 'Demo artisans cannot take real payments. Demo checkout is available in test mode only.', 'DEMO_PAYMENT_BLOCKED_LIVE');
      }
      const terms = await ArtivaPro.commissionForArtisan(job.artisanId);
      // Levy snapshot is frozen here: it is part of the amount charged, so
      // confirmation must settle on exactly these terms even if env changes.
      const guarantee = GuaranteeService.snapshotFor(Math.round(jobValue * 100));
      const base = this.calculateBreakdown(jobValue, { commissionPercent: terms.commissionPercent, guarantee });

      // Validate promo + wallet before creating anything.
      let promoDiscountKobo = 0;
      let normalizedPromoCode = null;
      if (promoCode) {
        const preview = await PromoService.previewPromo({
          code: promoCode, uid: clientUid, jobId,
          jobValueKobo: base.jobValueKobo, grossTotalKobo: base.grossTotalKobo,
          trade: job.trade || job.trade_needed,
        });
        normalizedPromoCode = preview.code;
        promoDiscountKobo = preview.discountKobo;
      }
      const dueAfterPromo = base.grossTotalKobo - promoDiscountKobo;
      let walletAppliedKobo = 0;
      if (walletAmountKobo !== undefined && walletAmountKobo !== null) {
        if (!Number.isInteger(Number(walletAmountKobo)) || Number(walletAmountKobo) < 0) {
          throw new ApiError(400, 'wallet_amount_kobo must be a non-negative integer.', 'INVALID_AMOUNT');
        }
        walletAppliedKobo = Number(walletAmountKobo);
        if (walletAppliedKobo > dueAfterPromo) {
          throw new ApiError(400, 'Wallet amount exceeds the amount due after promo.', 'WALLET_EXCEEDS_DUE', {
            due_after_promo_kobo: dueAfterPromo,
          });
        }
      } else if (useWallet) {
        const wallet = await WalletService.getWallet(clientUid);
        walletAppliedKobo = Math.min(wallet.available_kobo, dueAfterPromo);
      }
      const breakdown = { ...this.calculateBreakdown(jobValue, { promoDiscountKobo, walletAppliedKobo, commissionPercent: terms.commissionPercent, guarantee }), commissionPlan: terms.plan };
      if (breakdown.cashDueKobo > 0
        && (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) {
        throw new ApiError(400, 'An email address is required for the payment receipt.', 'EMAIL_REQUIRED');
      }

      // Idempotent initialize: an identical, unexpired pending checkout
      // for this job is returned as-is instead of superseding it, so a
      // double-tap / retry never strands a paid checkout.
      const priorPending = await fb.db.collection('payments').where('jobId', '==', jobId).get();
      for (const doc of priorPending.docs) {
        const prior = doc.data();
        if (prior.status === 'pending' && prior.escrowStatus === 'pending'
          && prior.authorizationUrl
          && Number(prior.cashDueKobo) === breakdown.cashDueKobo
          && Number(prior.walletAppliedKobo || 0) === walletAppliedKobo
          && Number(prior.promoDiscountKobo || 0) === promoDiscountKobo
          && (prior.promoCode || null) === normalizedPromoCode
          && prior.checkoutExpiresAt && new Date(prior.checkoutExpiresAt) > new Date()) {
          return {
            authorization_url: prior.authorizationUrl,
            access_code: prior.accessCode || null,
            reference: doc.id,
            transaction_id: doc.id,
            funded: false,
            reused: true,
            breakdown,
          };
        }
      }

      const reference = `artiva_${crypto.randomBytes(16).toString('hex')}`;
      const holdMinutes = WalletService.checkoutHoldMinutes();
      const checkoutExpiresAt = new Date(Date.now() + holdMinutes * 60 * 1000).toISOString();
      const fundingSource = breakdown.cashDueKobo > 0
        ? (walletAppliedKobo > 0 ? 'mixed' : 'paystack')
        : (walletAppliedKobo > 0 && promoDiscountKobo > 0 ? 'wallet_promo'
          : walletAppliedKobo > 0 ? 'wallet' : 'promo');

      // Atomic terms claim: freeze artisan + price on the job before any
      // payment exists. A concurrent select/cancel that committed first
      // makes this 409; one that comes after sees escrow 'pending' and
      // cannot reassign/reprice (cancel remains possible and then blocks
      // confirmation into the stranded auto-refund path).
      await fb.db.runTransaction(async (tx) => {
        const freshSnap = await tx.get(jobRef);
        if (!freshSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
        const fresh = freshSnap.data();
        if (fresh.clientId !== clientUid || fresh.status !== 'matched'
          || fresh.artisanId !== job.artisanId
          || Math.round(jobValueOf(fresh) * 100) !== Math.round(jobValue * 100)
          || !['unfunded', 'pending'].includes(fresh.escrowStatus || 'unfunded')) {
          throw new ApiError(409, 'Job terms changed; re-select the artisan and start checkout again.', 'JOB_NOT_PAYABLE');
        }
        tx.update(jobRef, {
          escrowStatus: 'pending', escrow_status: 'pending',
          paymentInitializationReference: reference,
          paymentTermsFrozen: { artisanId: job.artisanId, jobValueKobo: Math.round(jobValue * 100), reference },
          updatedAt: now(),
        });
      });

      // Supersede earlier unpaid checkouts; release their holds/reservations
      // so only the newest reference can fund and funds are never trapped.
      const prior = await fb.db.collection('payments').where('jobId', '==', jobId).get();
      const supersededRefs = [];
      const batch = fb.db.batch();
      prior.forEach((doc) => {
        if (doc.data().status === 'pending') {
          supersededRefs.push(doc.id);
          batch.update(doc.ref, { status: 'superseded', escrowStatus: 'superseded', updatedAt: now() });
        }
      });
      const payRef = fb.db.collection('payments').doc(reference);
      batch.set(payRef, {
        reference, jobId, matchId: matchId || null,
        clientId: clientUid, artisanId: job.artisanId,
        jobValue: breakdown.jobValue, platformFee: breakdown.platformFee,
        commission: breakdown.commission, artisanLabor: breakdown.artisanLabor,
        // Provisional until confirmation snapshots the binding rate.
        commissionPercent: breakdown.commissionPercent,
        commissionPlan: breakdown.commissionPlan,
        commissionSnapshotAt: null,
        // `amount` stays the gross escrow obligation (jobValue + fee +
        // guarantee levy when active) for legacy readers; cash actually
        // charged is cashDueKobo.
        amount: breakdown.total, currency: 'NGN',
        guaranteeActive: breakdown.guaranteeActive,
        guaranteeLevyKobo: breakdown.guaranteeLevyKobo,
        guaranteeLevyPercent: breakdown.guaranteeLevyPercent,
        guaranteeCapKobo: breakdown.guaranteeCapKobo,
        guaranteeWindowDays: breakdown.guaranteeWindowDays,
        guaranteeSnapshotAt: breakdown.guaranteeActive ? new Date().toISOString() : null,
        grossTotalKobo: breakdown.grossTotalKobo,
        promoCode: normalizedPromoCode,
        promoDiscountKobo,
        walletAppliedKobo,
        cashDueKobo: breakdown.cashDueKobo,
        cashPaidKobo: 0,
        fundingSource,
        checkoutExpiresAt,
        status: 'pending', escrowStatus: 'pending',
        proformaDisbursedTotal: 0, breakdown,
        createdAt: now(), updatedAt: now(),
      });
      await batch.commit();
      for (const ref of supersededRefs) {
        await WalletService.releaseReservation(ref, 'superseded').catch(() => {});
        await PromoService.releaseHold(ref, 'superseded').catch(() => {});
      }

      const failCheckout = async (err) => {
        await WalletService.releaseReservation(reference, 'checkout_failed').catch(() => {});
        await PromoService.releaseHold(reference, 'checkout_failed').catch(() => {});
        await payRef.update({ status: 'failed', escrowStatus: 'failed', updatedAt: now() }).catch(() => {});
        // Unfreeze only our own claim: never stomp a newer checkout, a
        // cancellation, or funded escrow that committed meanwhile.
        await fb.db.runTransaction(async (tx) => {
          const freshSnap = await tx.get(jobRef);
          if (!freshSnap.exists) return;
          const fresh = freshSnap.data();
          if (fresh.paymentInitializationReference === reference
            && (fresh.escrowStatus || 'unfunded') === 'pending'
            && fresh.status !== 'cancelled') {
            tx.update(jobRef, {
              escrowStatus: 'unfunded', escrow_status: 'unfunded',
              paymentInitializationReference: null, paymentTermsFrozen: null, updatedAt: now(),
            });
          }
        }).catch(() => {});
        throw err;
      };

      try {
        if (normalizedPromoCode) {
          await PromoService.holdPromo({
            code: normalizedPromoCode, uid: clientUid, jobId, paymentReference: reference,
            jobValueKobo: base.jobValueKobo, grossTotalKobo: base.grossTotalKobo,
            trade: job.trade || job.trade_needed, holdMinutes,
          });
        }
        if (walletAppliedKobo > 0) {
          await WalletService.reserveForCheckout({
            uid: clientUid, amountKobo: walletAppliedKobo, paymentReference: reference, jobId,
          });
        }
      } catch (err) {
        return failCheckout(err);
      }

      if (breakdown.cashDueKobo === 0) {
        // Fully covered by wallet/promo: fund escrow now, no Paystack charge.
        try {
          const funded = await this._confirmFunded(reference, { cashPaidKobo: 0, paystackTransactionId: null });
          return {
            authorization_url: null,
            access_code: null,
            reference,
            transaction_id: reference,
            funded: true,
            escrow_status: funded.escrowStatus,
            breakdown,
          };
        } catch (err) {
          return failCheckout(err);
        }
      }

      let paystackData;
      try {
        const frontend = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
        paystackData = await PaystackService.initializePayment({
          email,
          amountInKobo: breakdown.cashDueKobo,
          reference,
          metadata: { jobId, clientId: clientUid, artisanId: job.artisanId },
          callbackUrl: frontend ? `${frontend}/?reference=${reference}` : undefined,
        });
      } catch (err) {
        return failCheckout(err);
      }

      await payRef.update({
        authorizationUrl: paystackData.authorization_url || null,
        accessCode: paystackData.access_code || null,
        updatedAt: now(),
      }).catch(() => {});
      return {
        authorization_url: paystackData.authorization_url,
        access_code: paystackData.access_code,
        reference,
        transaction_id: reference,
        funded: false,
        breakdown,
      };
    });
  },

  /**
   * Atomically fund escrow: promo redemption claim + wallet debit +
   * payment/job HELD in one transaction. Idempotent on replay.
   */
  async _confirmFunded(reference, { cashPaidKobo, paystackTransactionId = null, validateCashKobo = null }) {
    const payRef = fb.db.collection('payments').doc(reference);
    let transitioned = false;
    let result = null;

    await fb.db.runTransaction(async (tx) => {
      const paySnap = await tx.get(payRef);
      if (!paySnap.exists) throw new ApiError(404, 'Payment reference not found', 'PAYMENT_NOT_FOUND');
      const payment = { reference, ...paySnap.data() };
      const funding = this.fundingOf(payment);
      if (validateCashKobo !== null && validateCashKobo !== funding.cashDueKobo) {
        throw new ApiError(400, 'Paid amount does not match the stored amount.', 'AMOUNT_MISMATCH');
      }
      if (payment.status === 'paid' && [...HELD_STATES, 'RELEASING', 'RELEASED', 'REFUNDING'].includes(payment.escrowStatus)) {
        result = payment; return; // idempotent replay, no state change
      }
      if (payment.status !== 'pending' || payment.escrowStatus !== 'pending') {
        throw new ApiError(409, `Payment is ${payment.status}/${payment.escrowStatus} and cannot be marked paid.`, 'PAYMENT_NOT_PAYABLE');
      }
      const jobRef = fb.db.collection('jobs').doc(payment.jobId);
      const jobSnap = await tx.get(jobRef);
      if (!jobSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
      const job = jobSnap.data();
      if (['completed', 'refunded', 'cancelled'].includes(job.status) ||
          [...HELD_STATES, 'RELEASED', 'REFUNDED'].includes(job.escrowStatus)) {
        throw new ApiError(409, 'Job escrow is already settled; payment cannot be applied.', 'JOB_NOT_PAYABLE');
      }
      // Frozen terms: the payment was initialized for one artisan at one
      // price. If reassignment/repricing/cancel committed first (this
      // transaction re-reads the job, so it sees that state), confirmation
      // must not fund different terms; markPaymentPaid auto-refunds the
      // stranded cash leg instead.
      if (job.status !== 'matched'
        || job.artisanId !== payment.artisanId
        || Math.round(jobValueOf(job) * 100) !== Math.round(Number(payment.jobValue) * 100)
        || !['unfunded', 'pending'].includes(job.escrowStatus || 'unfunded')) {
        throw new ApiError(409, 'Job terms changed after checkout started; payment cannot be applied.', 'JOB_NOT_PAYABLE');
      }
      const promoClaim = await PromoService.loadClaimForTx(tx, payment);
      const walletReservation = funding.walletAppliedKobo > 0
        ? await WalletService.loadReservationForTx(tx, reference)
        : null;
      // Commission snapshot: the artisan's plan at THIS confirmation
      // moment freezes the rate for this job forever (release, dispute,
      // earnings and analytics all read the snapshot, never the live plan).
      const subSnap = payment.artisanId
        ? await tx.get(fb.db.collection('proSubscriptions').doc(payment.artisanId))
        : null;
      const terms = ArtivaPro.commissionTermsForSubscription(
        subSnap && subSnap.exists ? subSnap.data() : null,
      );
      const snapshot = {
        ...this.calculateBreakdown(payment.jobValue, {
          promoDiscountKobo: funding.promoDiscountKobo,
          walletAppliedKobo: funding.walletAppliedKobo,
          commissionPercent: terms.commissionPercent,
          guarantee: GuaranteeService.snapshotOfPayment(payment),
        }),
        commissionPlan: terms.plan,
      };
      if (funding.walletAppliedKobo > 0 && !walletReservation) {
        throw new ApiError(409, 'Wallet reservation is missing; this checkout cannot be funded from wallet.', 'WALLET_RESERVATION_MISSING');
      }
      // Claim/debit first: if either throws, nothing in this tx commits.
      PromoService.applyClaimInTx(tx, promoClaim, payment);
      WalletService.applyConfirmInTx(tx, walletReservation, reference);
      // Credit the guarantee levy to the fund ledger in the same tx
      // (deterministic entry id; replay cannot double-credit).
      GuaranteeService.applyLevyInTx(tx, { reference, ...payment });

      const noResponseDeadline = require('./scheduling').noResponseDeadlineFor(job);
      tx.update(payRef, {
        status: 'paid', escrowStatus: 'HELD',
        cashPaidKobo,
        paidAt: now(), updatedAt: now(),
        paystackTransactionId: paystackTransactionId || null,
        commission: snapshot.commission,
        commissionKobo: snapshot.commissionKobo,
        commissionPercent: snapshot.commissionPercent,
        commissionPlan: snapshot.commissionPlan,
        commissionSnapshotAt: now(),
        artisanLabor: snapshot.artisanLabor,
        breakdown: snapshot,
      });
      tx.update(jobRef, {
        escrowStatus: 'HELD', escrow_status: 'HELD', status: 'matched',
        paymentReference: reference, noResponseDeadline, updatedAt: now(),
        commissionPercent: snapshot.commissionPercent,
        commissionPlan: snapshot.commissionPlan,
        guaranteeLevyKobo: snapshot.guaranteeLevyKobo,
        guaranteeLevyPercent: snapshot.guaranteeLevyPercent,
        guaranteeCapKobo: snapshot.guaranteeCapKobo,
        guaranteeWindowDays: snapshot.guaranteeWindowDays,
      });
      transitioned = true;
      result = {
        ...payment, status: 'paid', escrowStatus: 'HELD', cashPaidKobo,
        commission: snapshot.commission, commissionPercent: snapshot.commissionPercent,
        commissionPlan: snapshot.commissionPlan, artisanLabor: snapshot.artisanLabor,
        breakdown: snapshot,
      };
    });

    if (transitioned) {
      const funding = this.fundingOf(result);
      await Promise.all([
        NotificationService.notifyUser({
          uid: result.clientId, event: 'payment_held_client', jobId: result.jobId,
          amount: result.amount, dedupeState: reference,
          message: `Payment of ₦${result.amount} is held in escrow for your job.`,
        }),
        NotificationService.notifyUser({
          uid: result.artisanId, event: 'payment_held_artisan', jobId: result.jobId,
          amount: result.amount, dedupeState: reference,
          message: `Payment of ₦${result.amount} is held in escrow. Please message the client to confirm the job.`,
        }),
      ]);
      await analytics('payment_success', result.clientId, {
        jobId: result.jobId, reference, amount: result.amount,
        cashPaidKobo: funding.cashDueKobo,
        walletAppliedKobo: funding.walletAppliedKobo,
        promoDiscountKobo: funding.promoDiscountKobo,
      });
      Logger.info(`Escrow HELD for job ${result.jobId}, ref ${reference} (cash ${funding.cashDueKobo}k, wallet ${funding.walletAppliedKobo}k, promo ${funding.promoDiscountKobo}k)`);
    }
    return result;
  },

  /** Confirm a zero-cash (wallet/promo-funded) checkout. Idempotent. */
  async confirmZeroCashCheckout(reference) {
    const paySnap = await fb.db.collection('payments').doc(reference).get();
    if (!paySnap.exists) throw new ApiError(404, 'Payment reference not found', 'PAYMENT_NOT_FOUND');
    const payment = paySnap.data();
    const funding = this.fundingOf(payment);
    if (funding.cashDueKobo > 0) {
      throw new ApiError(409, 'This checkout still requires a card payment.', 'CASH_DUE');
    }
    return withLocks(
      [walletLockKey(payment.clientId), payment.promoCode ? promoLockKey(payment.promoCode) : null],
      () => this._confirmFunded(reference, { cashPaidKobo: 0, validateCashKobo: 0 }),
    );
  },

  /**
   * Transactional, idempotent mark-paid. Validates cash amount (kobo
   * gross minus promo minus wallet), currency and payable state; claims the
   * promo redemption and debits the wallet reservation in the same
   * transaction. A replay after refund/release can never resurrect payment.
   */
  async markPaymentPaid(reference, paystackTx) {
    if (!paystackTx || paystackTx.status !== 'success') {
      throw new ApiError(400, 'Paystack transaction is not successful.', 'PAYMENT_NOT_SUCCESSFUL');
    }
    if (paystackTx.currency !== 'NGN') throw new ApiError(400, `Unexpected currency ${paystackTx.currency}`, 'CURRENCY_MISMATCH');
    if (paystackTx.reference && paystackTx.reference !== reference) {
      throw new ApiError(400, 'Paystack reference does not match this checkout.', 'REFERENCE_MISMATCH');
    }
    const paySnap = await fb.db.collection('payments').doc(reference).get();
    if (!paySnap.exists) throw new ApiError(404, 'Payment reference not found', 'PAYMENT_NOT_FOUND');
    const payment = paySnap.data();
    const paidKobo = Math.round(Number(paystackTx.amount));
    try {
      return await withLocks(
        [walletLockKey(payment.clientId), payment.promoCode ? promoLockKey(payment.promoCode) : null],
        () => this._confirmFunded(reference, {
          cashPaidKobo: paidKobo,
          paystackTransactionId: paystackTx.id || null,
          validateCashKobo: paidKobo,
        }),
      );
    } catch (err) {
      // Paid but no longer payable (superseded checkout, or the job was
      // funded by a newer reference): the client's money must never sit
      // stranded. Auto-refund the cash leg and record a reconciliation.
      // Already-refunded/released payments rethrow (replay protection).
      const fresh = (await fb.db.collection('payments').doc(reference).get()).data() || payment;
      const stranded = ['PAYMENT_NOT_PAYABLE', 'JOB_NOT_PAYABLE'].includes(err.code)
        && paidKobo > 0
        && !['paid', 'refunded'].includes(fresh.status)
        && !['HELD', 'DISBURSED_PARTIAL', 'RELEASING', 'RELEASE_PENDING', 'RELEASED', 'REFUNDED', 'SPLIT_SETTLED'].includes(fresh.escrowStatus);
      if (!stranded) throw err;
      return this._reconcileStrandedPaidCheckout(reference, fresh, paidKobo, paystackTx);
    }
  },

  /** Auto-refund a paid superseded/duplicate checkout; audit + notify. */
  async _reconcileStrandedPaidCheckout(reference, payment, paidKobo, paystackTx) {
    const payRef = fb.db.collection('payments').doc(reference);
    const reconRef = fb.db.collection('paymentReconciliations').doc(reference);
    await reconRef.set({
      reference, jobId: payment.jobId || null, clientId: payment.clientId || null,
      kind: 'stranded_paid_checkout', amountKobo: paidKobo,
      paystackTransactionId: paystackTx?.id || null,
      status: 'refund_pending', createdAt: now(), updatedAt: now(),
    }, { merge: true });
    let refundResult;
    try {
      refundResult = await PaystackService.refundOnce({
        claimKey: `stranded_refund_${reference}`,
        reference,
        amountInKobo: paidKobo,
        merchantNote: `Artiva auto-refund of superseded checkout ${reference}`,
      });
    } catch (refundErr) {
      await reconRef.update({
        status: refundErr.code === 'REFUND_AMBIGUOUS' ? 'refund_ambiguous' : 'refund_failed',
        error: refundErr.message, updatedAt: now(),
      }).catch(() => {});
      Logger.error(`Stranded checkout ${reference} refund not confirmed: ${refundErr.message}`);
      // Ack the webhook with the reconciliation recorded; retrying the
      // webhook/verify reconciles via the refund claim, never double-pays.
      return {
        reference, status: payment.status, escrowStatus: payment.escrowStatus,
        reconciled: false, reconciliationPending: true, jobId: payment.jobId,
      };
    }
    await Promise.all([
      payRef.update({
        status: 'refunded', escrowStatus: 'REFUNDED',
        refundReason: 'superseded_checkout_auto_refund',
        refundCashKobo: paidKobo, cashPaidKobo: paidKobo,
        paystackTransactionId: paystackTx?.id || null,
        refundedAt: now(), updatedAt: now(),
      }),
      reconRef.update({
        status: 'refunded', refundId: refundResult.refundId || null, updatedAt: now(),
      }),
    ]);
    if (payment.clientId) {
      await NotificationService.notifyUser({
        uid: payment.clientId, event: 'refund_issued', jobId: payment.jobId,
        amount: paidKobo / 100, dedupeState: reference,
        message: 'A duplicate/superseded checkout payment was automatically refunded to your card.',
      }).catch(() => {});
    }
    Logger.info(`Stranded paid checkout ${reference} auto-refunded ${paidKobo}k`);
    return {
      reference, status: 'refunded', escrowStatus: 'REFUNDED',
      reconciled: true, jobId: payment.jobId,
    };
  },

  /** Sum of proforma amounts already disbursed for a job (legacy fallback). */
  async proformaDisbursed(jobId, payment) {
    if (typeof payment.proformaDisbursedTotal === 'number') return round2(payment.proformaDisbursedTotal);
    const snap = await fb.db.collection('proformas').where('jobId', '==', jobId).get();
    let total = 0;
    snap.forEach((doc) => {
      const p = doc.data();
      if (p.payoutStatus === 'disbursed' || p.payoutStatus === 'confirmed') total += Number(p.total_amount || 0);
    });
    return round2(total);
  },

  /** Resolve (creating if needed) the artisan's Paystack recipient code. Honest errors only. */
  async artisanRecipientCode(artisanId) {
    const [privSnap, profSnap] = await Promise.all([
      fb.db.collection('privateArtisans').doc(artisanId).get(),
      fb.db.collection('artisanProfiles').doc(artisanId).get(),
    ]);
    const priv = privSnap.exists ? privSnap.data() : {};
    const prof = profSnap.exists ? profSnap.data() : {};
    const bank = priv.bankDetails || prof.bankDetails || {};
    if (bank.recipientCode) return bank.recipientCode;
    if (!bank.accountNumber || !bank.bankCode) {
      throw new ApiError(400, 'The artisan has no payout bank account registered.', 'NO_PAYOUT_ACCOUNT');
    }
    const resolved = await PaystackService.resolveAccount({ accountNumber: bank.accountNumber, bankCode: bank.bankCode });
    const recipient = await PaystackService.createTransferRecipient({
      name: resolved.account_name, accountNumber: bank.accountNumber, bankCode: bank.bankCode,
    });
    const updated = { ...bank, accountName: resolved.account_name, recipientCode: recipient.recipient_code, bankVerified: true };
    await fb.db.collection('privateArtisans').doc(artisanId).set({ bankDetails: updated, updatedAt: now() }, { merge: true });
    return recipient.recipient_code;
  },

  /**
   * Release escrow to the artisan: held − proforma disbursed − ₦500 fee − snapshotted commission (10% Free / Pro rate)
   * (= jobValue − commission − disbursed, existing logic). Transactional claim
   * HELD→RELEASING→RELEASED with a deterministic transfer reference: pays exactly once.
   * actor: { uid, isAdmin }, client owner or admin. Job must be completed, unless
   * opts.completeTransition (the /complete endpoint completing + releasing in one step).
   */
  async releaseEscrowPayout(jobId, actor, opts = {}) {
    const jobRef = fb.db.collection('jobs').doc(jobId);
    const jobSnap = await jobRef.get();
    if (!jobSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
    const job = jobSnap.data();
    // Completion PIN: the assigned artisan may trigger release only with a
    // fresh client PIN confirmation recorded on the job (the PIN itself is
    // verified and consumed in services/customerCore.js before this call).
    const pinConfirmedAt = job.completionPinConfirmedAt?.toDate
      ? job.completionPinConfirmedAt.toDate().getTime()
      : new Date(job.completionPinConfirmedAt || 0).getTime();
    const viaPin = opts.viaCompletionPin === true
      && job.artisanId === actor.uid
      && job.completionPinConfirmedBy === actor.uid
      && Date.now() - pinConfirmedAt < 10 * 60 * 1000;
    if (job.clientId !== actor.uid && !actor.isAdmin && !viaPin) {
      throw new ApiError(403, 'Only the client who booked the job (or an admin) can release escrow.', 'PERMISSION_DENIED');
    }
    if (actor.isAdmin && actor.uid && job.artisanId === actor.uid) {
      throw new ApiError(403, 'You cannot release escrow for your own job as an admin.', 'SELF_APPROVAL_BLOCKED');
    }
    if (!job.paymentReference) throw new ApiError(400, 'No payment found for this job.', 'NO_PAYMENT');
    const payRef = fb.db.collection('payments').doc(job.paymentReference);
    const paySnap0 = await payRef.get();
    if (!paySnap0.exists) throw new ApiError(404, 'Payment document not found', 'PAYMENT_NOT_FOUND');
    const disbursed = await this.proformaDisbursed(jobId, paySnap0.data());

    let claim = null;
    await fb.db.runTransaction(async (tx) => {
      const [jSnap, pSnap] = await Promise.all([tx.get(jobRef), tx.get(payRef)]);
      const j = jSnap.data(); const p = pSnap.data();
      if (j.openDisputeId || j.chargebackFrozen === true) {
        throw new ApiError(409, 'Funds are frozen by an open dispute; only an admin dispute decision can move them.', 'DISPUTE_FROZEN');
      }
      if (p.escrowStatus === 'RELEASED') { claim = { alreadyReleased: true, payment: p }; return; }
      if (p.escrowStatus === 'RELEASE_PENDING') {
        claim = { releasePending: true, payment: p }; return;
      }
      if (p.disbursementInFlight) {
        throw new ApiError(409, 'A supplier disbursement is in flight for this job; release is blocked until it settles.', 'DISBURSEMENT_IN_FLIGHT');
      }
      // Incident payout pause: escrow stays HELD, no claim is taken.
      // Already-released / release-pending reconciliation above is
      // unaffected (no new money moves there).
      require('./payoutPause').assertPayoutsNotPaused();
      if (p.status !== 'paid' || !HELD_STATES.includes(p.escrowStatus)) {
        throw new ApiError(409, `Escrow is ${p.escrowStatus}; it cannot be released.`, 'ESCROW_NOT_HELD');
      }
      const completable = opts.completeTransition && ['matched', 'in_progress'].includes(j.status);
      if (j.status !== 'completed' && !completable) {
        throw new ApiError(409, `Job is ${j.status}; complete it before releasing escrow.`, 'JOB_NOT_COMPLETED');
      }
      const breakdown = this.breakdownForPayment(p);
      // Disbursed total read inside the claim transaction: a proforma
      // that settled after our pre-read can never be double-counted.
      const disbursedInTx = typeof p.proformaDisbursedTotal === 'number'
        ? round2(p.proformaDisbursedTotal) : disbursed;
      const artisanNetLabor = round2(breakdown.artisanLabor - disbursedInTx);
      if (artisanNetLabor < 0) throw new ApiError(409, 'Proforma disbursements exceed the artisan payout.', 'DISBURSEMENT_EXCEEDS_ESCROW');
      const attempt = Number(p.releaseTransferAttempts || 0) + 1;
      // One deterministic reference for every attempt: a retry after an
      // ambiguous provider outcome must collide with the first transfer
      // at Paystack, never create a second payout.
      const seq = Number(p.releaseReferenceSeq || 1);
      const transferReference = seq === 1
        ? `escrow_release_${jobId}` : `escrow_release_${jobId}_${seq}`;
      tx.update(payRef, {
        escrowStatus: 'RELEASING', releaseTransferReference: transferReference,
        releaseTransferAttempts: attempt,
        commission: breakdown.commission, artisanNetLabor, supplierDisbursements: disbursedInTx,
        proformaDisbursedTotal: disbursedInTx, updatedAt: now(),
      });
      claim = {
        payment: p, artisanNetLabor, commission: breakdown.commission, transferReference,
        disbursed: disbursedInTx,
        commissionPercent: breakdown.commissionPercent, commissionPlan: breakdown.commissionPlan,
      };
    });

    if (claim.alreadyReleased) {
      return { success: true, alreadyReleased: true, escrowStatus: 'RELEASED', artisanNetLabor: claim.payment.artisanNetLabor ?? null, commission: claim.payment.commission ?? null };
    }
    if (claim.releasePending) {
      // Reconcile with Paystack instead of paying again.
      const settled = await this._reconcileReleaseTransfer(jobId, claim.payment);
      return settled;
    }

    let transferAttempted = false;
    try {
      let transfer = null;
      if (claim.artisanNetLabor > 0) {
        const recipientCode = await this.artisanRecipientCode(job.artisanId);
        transferAttempted = true;
        transfer = await PaystackService.initiateTransfer({
          amountInKobo: Math.round(claim.artisanNetLabor * 100),
          recipientCode,
          reason: `Artiva escrow release for job ${jobId}`,
          reference: claim.transferReference,
        });
      }
      const transferStatus = transfer ? String(transfer.status || '').toLowerCase() : 'success';
      if (transfer && !['success'].includes(transferStatus)) {
        // Pending/processing at Paystack is NOT settled: escrow stays
        // RELEASE_PENDING until transfer.success webhook or verify.
        await fb.db.runTransaction(async (tx) => {
          const pSnap = await tx.get(payRef);
          if (pSnap.data().escrowStatus !== 'RELEASING') return;
          tx.update(payRef, {
            escrowStatus: 'RELEASE_PENDING',
            releaseTransfer: { status: transfer.status, transfer_code: transfer.transfer_code || null },
            updatedAt: now(),
          });
          tx.update(jobRef, { escrowStatus: 'RELEASE_PENDING', escrow_status: 'RELEASE_PENDING', updatedAt: now() });
        });
        await NotificationService.notifyUser({
          uid: job.artisanId, event: 'payout_pending', jobId,
          amount: claim.artisanNetLabor,
          message: `Escrow release of ₦${claim.artisanNetLabor} is processing at the bank and will confirm shortly.`,
        }).catch(() => {});
        return {
          success: true, escrowStatus: 'RELEASE_PENDING', transferPending: true,
          artisanNetLabor: claim.artisanNetLabor, commission: claim.commission,
          commissionPercent: claim.commissionPercent, commissionPlan: claim.commissionPlan,
          supplierDisbursements: claim.disbursed, transferReference: claim.transferReference,
        };
      }
      await fb.db.runTransaction(async (tx) => {
        const pSnap = await tx.get(payRef);
        if (pSnap.data().escrowStatus !== 'RELEASING') return;
        tx.update(payRef, { escrowStatus: 'RELEASED', releaseTransfer: transfer ? { status: transfer.status, transfer_code: transfer.transfer_code || null } : null, releasedAt: now(), updatedAt: now() });
        tx.update(jobRef, { escrowStatus: 'RELEASED', escrow_status: 'RELEASED', status: 'completed', completedAt: now(), updatedAt: now() });
      });
    } catch (err) {
      // Ambiguous provider outcome (timeout/5xx after the transfer call):
      // Paystack may have paid. Park in RELEASE_PENDING for reconciliation
      // by reference; never reset to HELD where a retry could pay again.
      // Definitive rejection (or failure before the call) returns to HELD.
      // PAYOUTS_PAUSED definitively sent nothing: reset to HELD.
      const ambiguous = transferAttempted && !err.paystackDefinitive
        && err.code !== 'PAYOUTS_PAUSED';
      await fb.db.runTransaction(async (tx) => {
        const pSnap = await tx.get(payRef);
        if (pSnap.data().escrowStatus === 'RELEASING') {
          tx.update(payRef, {
            escrowStatus: ambiguous ? 'RELEASE_PENDING' : 'HELD',
            releaseError: err.message, updatedAt: now(),
            ...(transferAttempted && !ambiguous
              ? { releaseReferenceSeq: Number(pSnap.data().releaseReferenceSeq || 1) + 1 } : {}),
          });
          if (ambiguous) {
            tx.update(jobRef, { escrowStatus: 'RELEASE_PENDING', escrow_status: 'RELEASE_PENDING', updatedAt: now() });
          }
        }
      }).catch(() => {});
      if (ambiguous) {
        return {
          success: true, escrowStatus: 'RELEASE_PENDING', transferPending: true,
          artisanNetLabor: claim.artisanNetLabor, commission: claim.commission,
          supplierDisbursements: claim.disbursed, transferReference: claim.transferReference,
        };
      }
      throw err instanceof ApiError ? err : new ApiError(502, `Escrow release failed: ${err.message}`, 'RELEASE_FAILED');
    }

    // Referral tracking: first released job qualifies the client's referral.
    await require('./referrals').maybeQualifyReferral(job.clientId, jobId).catch(() => {});
    // Job completion can promote the artisan's trust tier/badges.
    await require('./trust').recomputeQuietly(job.artisanId, 'job_completed');
    await NotificationService.notifyUser({
      uid: job.artisanId, event: 'payout_released', jobId,
      amount: claim.artisanNetLabor,
      message: `Escrow released: ₦${claim.artisanNetLabor} payout sent to your bank account.`,
    });
    Logger.info(`Escrow RELEASED for job ${jobId}: artisan ₦${claim.artisanNetLabor}, commission ₦${claim.commission}, disbursed ₦${claim.disbursed}`);
    return { success: true, escrowStatus: 'RELEASED', artisanNetLabor: claim.artisanNetLabor, commission: claim.commission, commissionPercent: claim.commissionPercent, commissionPlan: claim.commissionPlan, supplierDisbursements: claim.disbursed, transferReference: claim.transferReference };
  },

  /**
   * Full refund, only pre-disbursement and pre-release. Transactional claim
   * HELD→REFUNDING→REFUNDED closes the double-refund race. Returns what the
   * client actually paid: cash via Paystack, wallet portion re-credited to
   * the wallet (idempotent, done first so a cash failure can retry safely),
   * promo portion extinguished.
   */
  async refundPayment(jobId, reason = 'client_request', actorUid = null) {
    const jobRef = fb.db.collection('jobs').doc(jobId);
    const jobSnap = await jobRef.get();
    if (!jobSnap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
    const job = jobSnap.data();
    if (actorUid && (job.clientId === actorUid || job.artisanId === actorUid)) {
      throw new ApiError(403, 'You cannot refund your own job as an admin.', 'SELF_APPROVAL_BLOCKED');
    }
    if (!job.paymentReference) throw new ApiError(400, 'No payment reference associated with this job.', 'NO_PAYMENT');
    const payRef = fb.db.collection('payments').doc(job.paymentReference);
    const paySnap0 = await payRef.get();
    if (!paySnap0.exists) throw new ApiError(404, 'Payment document not found', 'PAYMENT_NOT_FOUND');
    const disbursed = await this.proformaDisbursed(jobId, paySnap0.data());
    // Levy is refunded with the job only when no guarantee claim was made.
    const claimMade = await GuaranteeService.hasClaimForJob(jobId);
    const allocation = this.refundAllocation(
      { reference: job.paymentReference, ...paySnap0.data() },
      {
        outcome: 'refund', disbursedKobo: Math.round(disbursed * 100),
        guaranteeLevyRetainedKobo: claimMade
          ? Math.max(Number(paySnap0.data().guaranteeLevyKobo || 0), 0) : 0,
      },
    );

    let claim = null;
    await fb.db.runTransaction(async (tx) => {
      const [pSnap, jSnap] = await Promise.all([tx.get(payRef), tx.get(jobRef)]);
      const p = pSnap.data();
      if (jSnap.data()?.openDisputeId || jSnap.data()?.chargebackFrozen === true) {
        throw new ApiError(409, 'Funds are frozen by an open dispute; only an admin dispute decision can move them.', 'DISPUTE_FROZEN');
      }
      if (p.escrowStatus === 'REFUNDED' || p.status === 'refunded') { claim = { alreadyRefunded: true }; return; }
      if (p.escrowStatus === 'RELEASED' || p.escrowStatus === 'RELEASING') {
        throw new ApiError(409, 'Escrow has been released to the artisan; a full refund is no longer possible.', 'ALREADY_RELEASED');
      }
      if (p.disbursementInFlight) {
        throw new ApiError(409, 'A supplier disbursement is in flight for this job; refund is blocked until it settles.', 'DISBURSEMENT_IN_FLIGHT');
      }
      const freshDisbursedKobo = typeof p.proformaDisbursedTotal === 'number'
        ? Math.round(p.proformaDisbursedTotal * 100) : Math.round(disbursed * 100);
      if (freshDisbursedKobo !== Math.round(disbursed * 100)) {
        throw new ApiError(409, 'Disbursement state changed during refund; please retry.', 'REFUND_STATE_CHANGED');
      }
      if (disbursed > 0) {
        throw new ApiError(409, 'Supplier proforma funds have already been disbursed; a full refund is no longer possible.', 'ALREADY_DISBURSED');
      }
      if (p.status !== 'paid' || ![...HELD_STATES, 'REFUNDING'].includes(p.escrowStatus)) {
        throw new ApiError(409, `Payment is ${p.status}/${p.escrowStatus}; it cannot be refunded.`, 'NOT_REFUNDABLE');
      }
      tx.update(payRef, {
        escrowStatus: 'REFUNDING', refundReason: reason,
        refundAllocation: allocation, updatedAt: now(),
      });
      claim = { payment: { reference: job.paymentReference, ...p } };
    });

    if (claim.alreadyRefunded) return { success: true, alreadyRefunded: true, escrowStatus: 'REFUNDED' };

    try {
      if (allocation.walletRefundKobo > 0) {
        await WalletService.grantCredit({
          uid: claim.payment.clientId,
          amountKobo: allocation.walletRefundKobo,
          reason: `Refund to wallet for job ${jobId}`,
          source: 'refund',
          refType: 'payment',
          refId: claim.payment.reference,
          idempotencyKey: `refund_${claim.payment.reference}`,
        });
      }
      if (allocation.cashRefundKobo > 0) {
        const funding = this.fundingOf(claim.payment);
        await PaystackService.refundOnce({
          claimKey: `escrow_refund_${claim.payment.reference}`,
          reference: claim.payment.reference,
          // Legacy all-cash payments omit amount (full-transaction refund);
          // mixed funding refunds the exact cash portion.
          amountInKobo: funding.promoDiscountKobo > 0 || funding.walletAppliedKobo > 0
            || allocation.guaranteeLevyRetainedKobo > 0
            ? allocation.cashRefundKobo : undefined,
          merchantNote: `Artiva refund: ${reason} for job ${jobId}`,
        });
      }
    } catch (err) {
      if (err.code === 'REFUND_AMBIGUOUS' || err.code === 'REFUND_IN_PROGRESS') {
        // Outcome unknown: stay REFUNDING. Retry reconciles via the
        // refund claim; resetting to HELD here caused double refunds.
        await payRef.update({ refundError: err.message, updatedAt: now() }).catch(() => {});
        throw err;
      }
      await fb.db.runTransaction(async (tx) => {
        const pSnap = await tx.get(payRef);
        if (pSnap.data().escrowStatus === 'REFUNDING') tx.update(payRef, { escrowStatus: 'HELD', refundError: err.message, updatedAt: now() });
      }).catch(() => {});
      throw err;
    }

    await fb.db.runTransaction(async (tx) => {
      GuaranteeService.applyLevyRefundInTx(
        tx, { reference: job.paymentReference, jobId }, allocation.guaranteeLevyRefundedKobo,
      );
      tx.update(payRef, {
        status: 'refunded', escrowStatus: 'REFUNDED', refundReason: reason,
        refundCashKobo: allocation.cashRefundKobo,
        refundWalletKobo: allocation.walletRefundKobo,
        promoExtinguishedKobo: allocation.promoExtinguishedKobo,
        guaranteeLevyRefundedKobo: allocation.guaranteeLevyRefundedKobo,
        guaranteeLevyRetainedKobo: allocation.guaranteeLevyRetainedKobo,
        refundedAt: now(), updatedAt: now(),
      });
      tx.update(jobRef, { status: 'refunded', escrowStatus: 'REFUNDED', escrow_status: 'REFUNDED', refundReason: reason, noResponseDeadline: fb.FieldValue.delete(), updatedAt: now() });
    });
    const refundNaira = round2(allocation.entitlementKobo / 100);
    await NotificationService.notifyUser({
      uid: claim.payment.clientId, event: 'refund_issued', jobId,
      amount: refundNaira,
      message: allocation.walletRefundKobo > 0
        ? `Your payment has been refunded: ₦${round2(allocation.cashRefundKobo / 100)} to your card and ₦${round2(allocation.walletRefundKobo / 100)} back to your Artiva wallet.`
        : `Your payment of ₦${refundNaira} has been refunded.`,
    });
    Logger.info(`Refund processed for job ${jobId} (ref ${claim.payment.reference}): cash ${allocation.cashRefundKobo}k, wallet ${allocation.walletRefundKobo}k, promo extinguished ${allocation.promoExtinguishedKobo}k, reason: ${reason}`);
    return {
      success: true, escrowStatus: 'REFUNDED', message: 'Refund processed successfully',
      refund_cash_kobo: allocation.cashRefundKobo,
      refund_wallet_kobo: allocation.walletRefundKobo,
      promo_extinguished_kobo: allocation.promoExtinguishedKobo,
      guarantee_levy_refunded_kobo: allocation.guaranteeLevyRefundedKobo,
      guarantee_levy_retained_kobo: allocation.guaranteeLevyRetainedKobo,
    };
  },

  /** Verify a RELEASE_PENDING transfer with Paystack; finalize or revert. */
  async _reconcileReleaseTransfer(jobId, payment) {
    const reference = payment.releaseTransferReference;
    let transfer = null;
    try {
      transfer = reference ? await PaystackService.verifyTransfer(reference) : null;
    } catch { transfer = null; }
    const status = String(transfer?.status || '').toLowerCase();
    if (status === 'success') {
      await this._finalizeReleaseTransfer(jobId, payment, transfer);
      return { success: true, escrowStatus: 'RELEASED', artisanNetLabor: payment.artisanNetLabor ?? null, commission: payment.commission ?? null, transferReference: reference };
    }
    if (['failed', 'reversed'].includes(status)) {
      await this._failReleaseTransfer(jobId, payment, transfer);
      throw new ApiError(502, 'The payout transfer failed at the bank; escrow is held again and release can be retried.', 'TRANSFER_FAILED');
    }
    return {
      success: true, escrowStatus: 'RELEASE_PENDING', transferPending: true,
      artisanNetLabor: payment.artisanNetLabor ?? null,
      commission: payment.commission ?? null, transferReference: reference,
    };
  },

  async _finalizeReleaseTransfer(jobId, payment, transfer) {
    const payRef = fb.db.collection('payments').doc(payment.reference || payment.paymentReference);
    const jobRef = fb.db.collection('jobs').doc(jobId);
    let transitioned = false;
    await fb.db.runTransaction(async (tx) => {
      const pSnap = await tx.get(payRef);
      if (!pSnap.exists) return;
      if (!['RELEASE_PENDING', 'RELEASING'].includes(pSnap.data().escrowStatus)) return;
      transitioned = true;
      tx.update(payRef, {
        escrowStatus: 'RELEASED',
        releaseTransfer: { status: transfer?.status || 'success', transfer_code: transfer?.transfer_code || null },
        releasedAt: now(), updatedAt: now(),
      });
      tx.update(jobRef, {
        escrowStatus: 'RELEASED', escrow_status: 'RELEASED',
        status: 'completed', completedAt: now(), updatedAt: now(),
      });
    });
    if (transitioned) {
      const job = (await jobRef.get()).data() || {};
      await require('./referrals').maybeQualifyReferral(job.clientId, jobId).catch(() => {});
      await require('./trust').recomputeQuietly(job.artisanId, 'job_completed').catch(() => {});
      await NotificationService.notifyUser({
        uid: job.artisanId, event: 'payout_released', jobId,
        amount: payment.artisanNetLabor,
        message: `Escrow released: ₦${payment.artisanNetLabor} payout sent to your bank account.`,
      }).catch(() => {});
    }
    return transitioned;
  },

  async _failReleaseTransfer(jobId, payment, transfer) {
    const payRef = fb.db.collection('payments').doc(payment.reference || payment.paymentReference);
    const jobRef = fb.db.collection('jobs').doc(jobId);
    await fb.db.runTransaction(async (tx) => {
      const pSnap = await tx.get(payRef);
      if (!pSnap.exists) return;
      if (!['RELEASE_PENDING', 'RELEASING'].includes(pSnap.data().escrowStatus)) return;
      tx.update(payRef, {
        escrowStatus: 'HELD',
        releaseTransfer: { status: transfer?.status || 'failed', transfer_code: transfer?.transfer_code || null },
        releaseError: `Transfer ${transfer?.status || 'failed'} at Paystack`,
        // Definitive failure: next retry may use a fresh reference.
        releaseReferenceSeq: Number(pSnap.data().releaseReferenceSeq || 1) + 1,
        updatedAt: now(),
      });
      tx.update(jobRef, { escrowStatus: 'HELD', escrow_status: 'HELD', updatedAt: now() });
    });
    const job = (await jobRef.get()).data() || {};
    await NotificationService.notifyUser({
      uid: job.artisanId, event: 'payout_failed', jobId,
      amount: payment.artisanNetLabor,
      message: 'Your escrow payout transfer failed at the bank. Funds remain held and release will be retried.',
    }).catch(() => {});
    if (process.env.ADMIN_UID) {
      await NotificationService.notifyUser({
        uid: process.env.ADMIN_UID, event: 'payout_failed_admin', jobId,
        amount: payment.artisanNetLabor,
        message: `Escrow release transfer failed for job ${jobId}; escrow reverted to HELD for retry.`,
      }).catch(() => {});
    }
  },

  /**
   * Paystack transfer webhook (signature already verified by route):
   * transfer.success / transfer.failed / transfer.reversed for escrow
   * release, proforma and dispute references. Idempotent.
   */
  async handleTransferEvent(event) {
    const type = event?.event;
    const data = event?.data || {};
    const reference = data.reference;
    if (!['transfer.success', 'transfer.failed', 'transfer.reversed'].includes(type) || !reference) {
      return { handled: false };
    }
    const success = type === 'transfer.success';
    if (String(reference).startsWith('escrow_release_')) {
      const snap = await fb.db.collection('payments')
        .where('releaseTransferReference', '==', reference).limit(1).get();
      if (snap.empty) return { handled: true, processed: false, error: 'PAYMENT_NOT_FOUND' };
      const payment = { reference: snap.docs[0].id, ...snap.docs[0].data() };
      if (success) await this._finalizeReleaseTransfer(payment.jobId, payment, data);
      else await this._failReleaseTransfer(payment.jobId, payment, data);
      return { handled: true, processed: true, escrow_status: success ? 'RELEASED' : 'HELD' };
    }
    if (String(reference).startsWith('proforma_')) {
      const proformaId = String(reference).slice('proforma_'.length);
      const result = await require('./proforma').ProformaService
        .applyTransferOutcome(proformaId, success, data);
      return { handled: true, processed: true, ...result };
    }
    if (String(reference).startsWith('dispute_')) {
      const disputeId = String(reference).slice('dispute_'.length).replace(/_release$/, '');
      const result = await require('./disputes').DisputeService
        .applyTransferOutcome(disputeId, success, data);
      return { handled: true, processed: true, ...result };
    }
    return { handled: true, processed: false, error: 'UNKNOWN_TRANSFER_REFERENCE' };
  },
};

module.exports = { EscrowService, PLATFORM_MATCH_FEE, COMMISSION_RATE };
