const cron = require('node-cron');
const { db, FieldValue } = require('../config/firebase');
const { PaystackService } = require('./paystack');
const { Logger } = require('../utils/logger');

let cronStarted = false;

const CronService = {
  /**
   * PRD Section 7.3: Check 4-Hour No-Response Deadlines
   */
  async checkNoResponseTimers() {
    try {
      const now = new Date();
      Logger.debug('Running 4-hour no-response timer scan...');

      // Find jobs where escrow is HELD and noResponseDeadline has passed
      const snap = await db
        .collection('jobs')
        .where('escrowStatus', 'in', ['HELD', 'funded'])
        .where('noResponseDeadline', '<=', now)
        .get();

      if (snap.empty) return { processed: 0 };

      let processed = 0;
      for (const jobDoc of snap.docs) {
        const job = jobDoc.data();
        if (!job.paymentReference || !job.artisanId) continue;

        // Verify if artisan sent any in-app message
        const messagesSnap = await db
          .collection('messages')
          .where('jobId', '==', jobDoc.id)
          .where('senderUid', '==', job.artisanId)
          .limit(1)
          .get();

        // Also check messages subcollection if used
        const subMessagesSnap = await jobDoc.ref
          .collection('messages')
          .where('senderUid', '==', job.artisanId)
          .limit(1)
          .get();

        const hasResponded = !messagesSnap.empty || !subMessagesSnap.empty;
        if (hasResponded) {
          // Artisan did respond - clear deadline
          await jobDoc.ref.update({
            noResponseDeadline: FieldValue.delete(),
            updatedAt: FieldValue.serverTimestamp()
          });
          continue;
        }

        Logger.info(`Triggering 4-hour no-response auto-refund for job ${jobDoc.id}...`);

        const paySnap = await db.collection('payments').doc(job.paymentReference).get();
        if (!paySnap.exists) continue;
        const payment = paySnap.data();

        // Issue Paystack refund
        try {
          await PaystackService.refundTransaction({
            reference: payment.reference,
            merchantNote: `Artiva auto-refund: no_response on job ${jobDoc.id}`
          });
        } catch (err) {
          Logger.error(`Paystack refund failed for job ${jobDoc.id}:`, err);
          continue;
        }

        // Update database records
        await db.runTransaction(async (tx) => {
          tx.update(paySnap.ref, {
            status: 'refunded',
            escrowStatus: 'REFUNDED',
            refundReason: 'no_response',
            refundedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
          });

          tx.update(jobDoc.ref, {
            status: 'refunded',
            escrowStatus: 'REFUNDED',
            refundReason: 'no_response',
            noResponseDeadline: FieldValue.delete(),
            updatedAt: FieldValue.serverTimestamp()
          });
        });

        // Flag artisan profile per PRD Section 7.3 & AD-004
        await db.collection('artisanProfiles').doc(job.artisanId).update({
          no_response_flags: FieldValue.increment(1),
          updatedAt: FieldValue.serverTimestamp()
        });

        // Notifications
        await Promise.all([
          db.collection('notifications').add({
            userId: job.clientId,
            type: 'refund_issued',
            message: 'Your payment has been auto-refunded. The artisan did not respond within the 4-hour window.',
            jobId: jobDoc.id,
            read: false,
            createdAt: FieldValue.serverTimestamp()
          }),
          db.collection('notifications').add({
            userId: job.artisanId,
            type: 'no_response_flag',
            message: 'A job lead was refunded because you did not send a message within 4 hours. A non-response flag was added to your profile.',
            jobId: jobDoc.id,
            read: false,
            createdAt: FieldValue.serverTimestamp()
          }),
          db.collection('analyticsEvents').add({
            eventType: 'no_response_refund_triggered',
            userId: job.clientId,
            metadata: { jobId: jobDoc.id, artisanId: job.artisanId },
            timestamp: FieldValue.serverTimestamp()
          })
        ]);

        processed++;
      }

      return { processed };
    } catch (err) {
      Logger.error('Error during checkNoResponseTimers:', err);
      return { error: err.message };
    }
  },

  /**
   * Daily Maintenance: clean events > 90 days
   */
  async runDailyMaintenance() {
    try {
      const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
      const snap = await db
        .collection('analyticsEvents')
        .where('timestamp', '<', cutoff)
        .limit(200)
        .get();

      if (!snap.empty) {
        const batch = db.batch();
        snap.docs.forEach((doc) => batch.delete(doc.ref));
        await batch.commit();
        Logger.info(`Pruned ${snap.size} legacy analytics records.`);
      }
    } catch (err) {
      Logger.error('Daily maintenance error:', err);
    }
  },

  /**
   * Start in-process cron jobs
   */
  scheduledTasks: [],

  startSchedulers() {
    if (cronStarted) return;
    cronStarted = true;

    // Run no-response check every 5 minutes (PRD §7.3)
    const task1 = cron.schedule('*/5 * * * *', () => {
      this.checkNoResponseTimers();
    });

    // Run daily maintenance every 24 hours at 02:00 Africa/Lagos
    const task2 = cron.schedule('0 2 * * *', () => {
      this.runDailyMaintenance();
    });

    this.scheduledTasks = [task1, task2];
    Logger.info('In-process background schedulers initialized (5-min no-response & daily maintenance).');
  },

  stopSchedulers() {
    this.scheduledTasks.forEach(t => t.stop());
    this.scheduledTasks = [];
    cronStarted = false;
  }
};

module.exports = { CronService };
