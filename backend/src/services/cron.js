const cron = require('node-cron');
const fb = require('../config/firebase');
const { EscrowService } = require('./escrow');
const { Logger } = require('../utils/logger');
const { notify, analytics } = require('../utils/helpers');
const Scheduling = require('./scheduling');
const Quotes = require('./quotes');
const { WalletService } = require('./wallet');
const { PromoService } = require('./promos');
const Catalogue = require('./catalogue');

let cronStarted = false;
const now = () => fb.FieldValue.serverTimestamp();

const CronService = {
  /**
   * 4-hour no-response auto-refund. Per-job isolation: one failure never aborts
   * the scan. Refund goes through EscrowService.refundPayment, which re-checks
   * HELD state and claims atomically, so overlapping runs cannot double-refund.
   */
  async checkNoResponseTimers() {
    const warnings = await this.checkNoResponseWarnings().catch((err) => {
      Logger.error(`No-response warnings failed: ${err.message}`);
      return { warned: 0, errors: [{ error: err.message }] };
    });
    const snap = await fb.db.collection('jobs')
      .where('escrowStatus', 'in', EscrowService.HELD_STATES)
      .where('noResponseDeadline', '<=', new Date())
      .get();

    let processed = 0;
    const errors = [];
    for (const jobDoc of snap.docs) {
      const job = jobDoc.data();
      try {
        if (job.openDisputeId) continue; // frozen: no auto-refund while disputed
        // Future scheduled job: artisan silence before the slot is not a
        // no-response. The deadline is set from the slot; this guard also
        // covers legacy deadlines computed from payment time.
        const scheduledFor = Scheduling.toDate(job.scheduledFor || job.scheduled_for);
        if (scheduledFor && scheduledFor > new Date()) continue;
        if (!job.paymentReference || !job.artisanId) continue;

        const messagesSnap = await jobDoc.ref.collection('messages')
          .where('senderUid', '==', job.artisanId).limit(1).get();
        if (!messagesSnap.empty) {
          await jobDoc.ref.update({ noResponseDeadline: fb.FieldValue.delete(), updatedAt: now() });
          continue;
        }

        const result = await EscrowService.refundPayment(jobDoc.id, 'no_response');
        if (result.alreadyRefunded) continue;

        await fb.db.collection('artisanProfiles').doc(job.artisanId).update({
          no_response_flags: fb.FieldValue.increment(1), updatedAt: now(),
        }).catch(() => {});
        await Promise.all([
          notify(job.clientId, { type: 'refund_issued', message: 'Your payment has been auto-refunded. The artisan did not respond within the 4-hour window.', jobId: jobDoc.id }),
          notify(job.artisanId, { type: 'no_response_flag', message: 'A job lead was refunded because you did not send a message within 4 hours. A non-response flag was added to your profile.', jobId: jobDoc.id }),
        ]).catch(() => {});
        await analytics('no_response_refund_triggered', job.clientId, { jobId: jobDoc.id, artisanId: job.artisanId });
        processed++;
      } catch (err) {
        Logger.error(`No-response check failed for job ${jobDoc.id}: ${err.message}`);
        errors.push({ jobId: jobDoc.id, error: err.message });
      }
    }
    return { processed, warned: warnings.warned, errors: [...warnings.errors, ...errors] };
  },

  /**
   * Warn the artisan ~1 hour before the 4-hour no-response auto-refund, while
   * there is still time to message the client. Deduped per deadline; the
   * noResponseWarningSentAt flag stops re-scans re-warning.
   */
  async checkNoResponseWarnings() {
    const nowDate = new Date();
    const warnBy = new Date(nowDate.getTime() + 60 * 60 * 1000);
    const snap = await fb.db.collection('jobs')
      .where('escrowStatus', 'in', EscrowService.HELD_STATES)
      .where('noResponseDeadline', '>', nowDate)
      .where('noResponseDeadline', '<=', warnBy)
      .get();
    let warned = 0;
    const errors = [];
    for (const jobDoc of snap.docs) {
      const job = jobDoc.data();
      try {
        if (job.openDisputeId) continue; // frozen: no no-response actions while disputed
        const scheduledFor = Scheduling.toDate(job.scheduledFor || job.scheduled_for);
        if (scheduledFor && scheduledFor > nowDate) continue; // slot not reached yet
        if (!job.artisanId || job.noResponseWarningSentAt) continue;
        const messagesSnap = await jobDoc.ref.collection('messages')
          .where('senderUid', '==', job.artisanId).limit(1).get();
        if (!messagesSnap.empty) continue;
        const deadline = job.noResponseDeadline?.toDate
          ? job.noResponseDeadline.toDate() : new Date(job.noResponseDeadline);
        await notify(job.artisanId, {
          type: 'no_response_warning',
          message: 'Reminder: payment is held for your job. Message the client within the hour or the job will be auto-refunded.',
          jobId: jobDoc.id, trade: job.trade,
          dedupeState: deadline.toISOString(),
        });
        await jobDoc.ref.update({ noResponseWarningSentAt: now(), updatedAt: now() });
        warned++;
      } catch (err) {
        Logger.error(`No-response warning failed for job ${jobDoc.id}: ${err.message}`);
        errors.push({ jobId: jobDoc.id, error: err.message });
      }
    }
    return { warned, errors };
  },

  /** Reminders + recurring generation/expiry. Each part isolated. */
  async runSchedulingTasks(nowDate = new Date()) {
    const out = {};
    out.reminders = await Scheduling.sendJobReminders(nowDate)
      .catch((err) => ({ sent: 0, errors: [{ error: err.message }] }));
    out.recurring = await Scheduling.generateOccurrences(nowDate)
      .catch((err) => ({ generated: 0, skipped: 0, errors: [{ error: err.message }] }));
    out.expired = await Scheduling.expireUnpaidOccurrences(nowDate)
      .catch((err) => ({ expired: 0, errors: [{ error: err.message }] }));
    return out;
  },

  /** Quote rounds: expire past deadline, remind clients in last 2h. Idempotent. */
  async runQuoteTasks(nowDate = new Date()) {
    return Quotes.runQuoteTasks(nowDate);
  },

  /** Catalogue bookings nobody accepted in time: expire + notify. Idempotent. */
  async runCatalogueTasks(nowDate = new Date()) {
    return Catalogue.runCatalogueTasks(nowDate);
  },

  /**
   * Wallet/promo maintenance: expire due credit lots, and release expired
   * checkout holds/reservations so abandoned checkouts never trap funds or
   * promo slots. The pending payment is marked expired and the job returns
   * to unfunded (only if this checkout is still the job's current one).
   */
  async runWalletPromoTasks(nowDate = new Date()) {
    const wallet = await WalletService.runWalletMaintenance(nowDate)
      .catch((err) => ({ expiredKobo: 0, usersExpired: 0, expiredReservationReferences: [], error: err.message }));
    const expiredHoldRefs = await PromoService.expiredHoldReferences(nowDate).catch(() => []);
    const references = [...new Set([...(wallet.expiredReservationReferences || []), ...expiredHoldRefs])];
    let released = 0;
    const errors = [];
    for (const reference of references) {
      try {
        const payRef = fb.db.collection('payments').doc(reference);
        const paySnap = await payRef.get();
        if (!paySnap.exists) continue;
        const payment = paySnap.data();
        if (payment.status !== 'pending' || payment.escrowStatus !== 'pending') continue;
        await WalletService.releaseReservation(reference, 'expired');
        await PromoService.releaseHold(reference, 'expired');
        await payRef.update({ status: 'expired', escrowStatus: 'expired', updatedAt: now() });
        const jobRef = fb.db.collection('jobs').doc(payment.jobId);
        const jobSnap = await jobRef.get();
        if (jobSnap.exists && jobSnap.data().paymentInitializationReference === reference
          && jobSnap.data().escrowStatus === 'pending') {
          await jobRef.update({ escrowStatus: 'unfunded', escrow_status: 'unfunded', updatedAt: now() });
        }
        released++;
      } catch (err) {
        errors.push({ reference, error: err.message });
      }
    }
    return {
      expired_credit_kobo: wallet.expiredKobo || 0,
      users_expired: wallet.usersExpired || 0,
      checkouts_released: released,
      errors,
    };
  },

  /**
   * Daily trust recompute for every artisan: promotions, demotions,
   * background-check expiry and tier-override expiry all apply here even
   * when no job/rating/dispute event fired.
   */
  async runTrustTasks(nowDate = new Date()) {
    return require('./trust').recomputeAll({ nowDate });
  },

  /** Artiva Pro lifecycle: past-due grace + expiry transitions. Idempotent. */
  async runProTasks(nowDate = new Date()) {
    return require('./artivaPro').runProTasks(nowDate);
  },

  /** Materials orders: expire unapproved/unpaid orders. Idempotent. */
  async runMaterialsTasks(nowDate = new Date()) {
    return require('./materials').runMaterialsTasks(nowDate);
  },

  /**
   * Hourly aggregate security detection: threshold scan over
   * lockout/admin audit, OTP counters and security events, deduped
   * alerts (owner email when SMTP + SECURITY_ALERT_EMAIL set,
   * recorded undelivered otherwise), 30-day retention prune.
   */
  async runSecurityDetection(nowDate = new Date()) {
    return require('./securityDetection').runDetection({ now: nowDate.getTime() });
  },

  /** Safety maintenance: delete expired job-scoped live locations. */
  async runSafetyTasks(nowDate = new Date()) {
    return require('./safety').runSafetyTasks(nowDate);
  },

  async runDailyMaintenance() {
    const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const snap = await fb.db.collection('analyticsEvents').where('timestamp', '<', cutoff).limit(200).get();
    if (!snap.empty) {
      const batch = fb.db.batch();
      snap.docs.forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
      Logger.info(`Pruned ${snap.size} legacy analytics records.`);
    }
    return { pruned: snap.size };
  },

  scheduledTasks: [],

  startSchedulers() {
    if (cronStarted || process.env.NODE_ENV === 'test' || process.env.ENABLE_CRON === 'false') return;
    cronStarted = true;
    this.scheduledTasks = [
      cron.schedule('*/5 * * * *', () => { this.checkNoResponseTimers().catch((e) => Logger.error(e.message)); }),
      cron.schedule('*/5 * * * *', () => { this.runSchedulingTasks().catch((e) => Logger.error(e.message)); }),
      cron.schedule('*/5 * * * *', () => { this.runQuoteTasks().catch((e) => Logger.error(e.message)); }),
      cron.schedule('*/5 * * * *', () => { this.runWalletPromoTasks().catch((e) => Logger.error(e.message)); }),
      cron.schedule('*/5 * * * *', () => { this.runCatalogueTasks().catch((e) => Logger.error(e.message)); }),
      cron.schedule('0 2 * * *', () => { this.runDailyMaintenance().catch((e) => Logger.error(e.message)); }),
      cron.schedule('15 3 * * *', () => { this.runTrustTasks().catch((e) => Logger.error(e.message)); }),
      cron.schedule('*/15 * * * *', () => { this.runSafetyTasks().catch((e) => Logger.error(e.message)); }),
      cron.schedule('20 * * * *', () => { this.runProTasks().catch((e) => Logger.error(e.message)); }),
      cron.schedule('35 * * * *', () => { this.runSecurityDetection().catch((e) => Logger.error(`Security detection: ${e.message}`)); }),
      cron.schedule('*/15 * * * *', () => { this.runMaterialsTasks().catch((e) => Logger.error(e.message)); }),
      // Email campaigns: one rate-limited batch per minute; no-op (honest
      // skipped-unconfigured) until SMTP env is set. Consent/suppression
      // re-checked per recipient at send time inside processQueue.
      cron.schedule('* * * * *', () => {
        require('./emailCampaigns').processQueue()
          .catch((e) => Logger.error(`Email campaign queue: ${e.message}`));
      }),
    ];
    Logger.info('In-process background schedulers initialized.');
  },

  stopSchedulers() {
    this.scheduledTasks.forEach((t) => t.stop());
    this.scheduledTasks = [];
    cronStarted = false;
  },
};

module.exports = { CronService };
