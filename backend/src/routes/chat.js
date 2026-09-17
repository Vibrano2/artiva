const express = require('express');
const router = express.Router();
const { db, FieldValue } = require('../config/firebase');
const { requireAuth } = require('../middleware/auth');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');

/**
 * PRD Section 7.4 & 9.5: Get In-App Messages for a Job / Match
 */
router.get('/:matchId/messages', requireAuth, asyncHandler(async (req, res) => {
  const { matchId } = req.params;
  const uid = req.user.uid;

  // Verify match or job access
  const jobDoc = await db.collection('jobs').doc(matchId).get();
  if (jobDoc.exists) {
    const job = jobDoc.data();
    if (job.clientId !== uid && job.artisanId !== uid && !req.user.admin) {
      throw new ApiError(403, 'Access denied to this message thread');
    }
  }

  const snap = await db
    .collection('jobs')
    .doc(matchId)
    .collection('messages')
    .orderBy('sentAt', 'asc')
    .get();

  const messages = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return res.json({ success: true, count: messages.length, data: messages });
}));

/**
 * PRD Section 7.4 & 9.5: Send In-App Message
 */
router.post('/:matchId/messages', requireAuth, asyncHandler(async (req, res) => {
  const { matchId } = req.params;
  const senderUid = req.user.uid;
  const { text } = req.body;

  if (!text || !text.trim()) {
    throw new ApiError(400, 'Message text is required');
  }

  const jobRef = db.collection('jobs').doc(matchId);
  const jobSnap = await jobRef.get();
  if (!jobSnap.exists) throw new ApiError(404, 'Job not found');

  const job = jobSnap.data();
  const isClient = job.clientId === senderUid;
  const isArtisan = job.artisanId === senderUid;

  if (!isClient && !isArtisan && !req.user.admin) {
    throw new ApiError(403, 'You are not a participant in this job');
  }

  const messageData = {
    jobId: matchId,
    senderUid,
    senderRole: isClient ? 'client' : 'artisan',
    text: text.trim(),
    sentAt: FieldValue.serverTimestamp(),
    read: false
  };

  const docRef = await jobRef.collection('messages').add(messageData);

  // PRD Section 7.3 & Q01:
  // If this message is sent by the artisan, this fulfills the "contact" definition!
  // Clear the 4-hour no-response deadline.
  if (isArtisan && job.noResponseDeadline) {
    await jobRef.update({
      noResponseDeadline: FieldValue.delete(),
      artisanFirstContactAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    Logger.info(`Artisan first contact recorded for job ${matchId}. No-response deadline cleared.`);
  }

  // Notify the other party
  const recipientId = isClient ? job.artisanId : job.clientId;
  if (recipientId) {
    await db.collection('notifications').add({
      userId: recipientId,
      type: 'chat_message',
      message: `New message on your job: "${text.slice(0, 50)}${text.length > 50 ? '...' : ''}"`,
      jobId: matchId,
      read: false,
      createdAt: FieldValue.serverTimestamp()
    });
  }

  return res.status(201).json({
    success: true,
    data: { id: docRef.id, ...messageData }
  });
}));

module.exports = router;
