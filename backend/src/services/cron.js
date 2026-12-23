const cron = require('node-cron');
const fb = require('../config/firebase');
const { EscrowService } = require('./escrow');
const { Logger } = require('../utils/logger');
const { notify, analytics } = require('../utils/helpers');

let cronStarted = false;
const now = () => fb.FieldValue.serverTimestamp();

const CronService = {
  /**
   * 4-hour no-response auto-refund. Per-job isolation: one failure never aborts
   * the scan. Refund goes through EscrowService.refundPayment, which re-checks
   * HELD state and claims atomically, so overlapping runs cannot double-refund.
   */
  async checkNoResponseTimers() {
    const snap = await fb.db.collection('jobs')
      .where('escrowStatus', 'in', EscrowService.HELD_STATES)
      .where('noResponseDeadline', '<=', new Date())
      .get();

    let processed = 0;
    const errors = [];
    for (const jobDoc of snap.docs) {
      const job = jobDoc.data();
      try {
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
    return { processed, errors };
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
      cron.schedule('0 2 * * *', () => { this.runDailyMaintenance().catch((e) => Logger.error(e.message)); }),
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
