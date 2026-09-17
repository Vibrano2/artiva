const { db, FieldValue } = require('../config/firebase');
const { Logger } = require('../utils/logger');

/**
 * PRD Section 7.2 Matching Engine & Priority Scoring
 */
const MatchingService = {
  /**
   * Calculate Priority Score per PRD Section 7.2
   */
  calculatePriorityScore({ avgRating = 0, completedJobs = 0, responseSpeedMinutes = null, isVerified = false }) {
    let responseSpeedScore = 0.0;
    if (responseSpeedMinutes !== null && responseSpeedMinutes !== undefined) {
      if (responseSpeedMinutes < 30) responseSpeedScore = 1.0;
      else if (responseSpeedMinutes < 120) responseSpeedScore = 0.5;
      else if (responseSpeedMinutes < 1440) responseSpeedScore = 0.2;
    } else {
      responseSpeedScore = 0.5; // Default median
    }

    const verificationBonus = isVerified ? 1.0 : 0.3;
    const ratingComponent = (Number(avgRating) || 0) * 0.40;
    const volumeComponent = (Math.min(Number(completedJobs) || 0, 50) / 50) * 0.30;
    const speedComponent = responseSpeedScore * 0.20;
    const bonusComponent = verificationBonus * 0.10;

    const total = ratingComponent + volumeComponent + speedComponent + bonusComponent;
    return parseFloat(total.toFixed(4));
  },

  /**
   * Match available & verified artisans for a given job
   */
  async getMatchingArtisans(jobId) {
    const jobSnap = await db.collection('jobs').doc(jobId).get();
    if (!jobSnap.exists) return [];

    const job = jobSnap.data();
    const trade = job.trade;
    const location = job.location || 'Life Camp';

    // Hard filters per PRD Section 7.2:
    // trade = job.trade AND available = true AND verified = true
    const snap = await db
      .collection('artisanProfiles')
      .where('trade', '==', trade)
      .where('available', '==', true)
      .where('isVerified', '==', true)
      .get();

    if (snap.empty) {
      Logger.info(`No matching artisans found for job ${jobId} (trade: ${trade})`);
      return [];
    }

    const artisans = snap.docs.map((doc) => {
      const d = doc.data();
      const avgRating = Number(d.reputation_score || d.avgRating || 0);
      const completedJobs = Number(d.completed_jobs || 0);
      const priorityScore = d.priority_score !== undefined
        ? Number(d.priority_score)
        : this.calculatePriorityScore({
            avgRating,
            completedJobs,
            responseSpeedMinutes: d.avgResponseMinutes,
            isVerified: true
          });

      // Simple beachhead location weighting (Life Camp baseline)
      const sameEstate = (d.location || '').toLowerCase() === location.toLowerCase();
      const distanceWeight = sameEstate ? 0 : 5;

      // Concentration fix rotation weight: randomized micro-jitter to prevent single artisan monopoly
      const rotationWeight = Math.random() * 0.05;

      return {
        id: doc.id,
        uid: doc.id,
        name: d.name || d.fullName || 'Artisan',
        trade: d.trade,
        services: d.services || [],
        location: d.location || 'Life Camp',
        avatarUrl: d.avatarUrl || null,
        workPhotos: d.workPhotos || [],
        reputationScore: avgRating,
        completedJobs,
        priorityScore,
        distanceKm: sameEstate ? 0.5 : 2.5,
        compositeRankScore: priorityScore - (distanceWeight * 0.1) + rotationWeight
      };
    });

    // Sort descending by composite ranking score
    artisans.sort((a, b) => b.compositeRankScore - a.compositeRankScore);

    return artisans;
  },

  /**
   * Recalculate reputation & priority score for an artisan
   */
  async recalcReputation(artisanId) {
    const [ratingsSnap, jobsSnap, artisanSnap] = await Promise.all([
      db.collection('ratings').where('artisanId', '==', artisanId).get(),
      db.collection('jobs').where('artisanId', '==', artisanId).where('status', '==', 'completed').get(),
      db.collection('artisanProfiles').doc(artisanId).get()
    ]);

    if (!artisanSnap.exists) return null;
    const artisan = artisanSnap.data();

    const scores = ratingsSnap.docs.map((d) => Number(d.data().score)).filter(Number.isFinite);
    const avgRating = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    const completedJobs = jobsSnap.size;

    const priorityScore = this.calculatePriorityScore({
      avgRating,
      completedJobs,
      responseSpeedMinutes: artisan.avgResponseMinutes,
      isVerified: artisan.isVerified || artisan.verified || false
    });

    const updateData = {
      reputation_score: parseFloat(avgRating.toFixed(2)),
      completed_jobs: completedJobs,
      priority_score: priorityScore,
      updatedAt: FieldValue.serverTimestamp()
    };

    await db.collection('artisanProfiles').doc(artisanId).update(updateData);
    return updateData;
  }
};

module.exports = { MatchingService };
