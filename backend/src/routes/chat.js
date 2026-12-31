const express = require('express');
const router = express.Router();
const fb = require('../config/firebase');
const { requireAuth } = require('../middleware/auth');
const {
  uploadVoice, removeUpload, serveUpload, baseMime, audioContainerMatches,
  VOICE_MAX_DURATION_SECONDS,
} = require('../middleware/upload');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { hasAdminRole, notify, toIso } = require('../utils/helpers');
const isAdminUser = (u) => hasAdminRole(u, 'support', 'disputes');
const { signFilePath, verifyFileLink } = require('../utils/fileLinks');
const { normalizeLanguage } = require('../services/language');
const Safety = require('../services/safety');
const Translation = require('../services/translation');

/**
 * Job chat: text + voice notes, optional provider-backed text translation.
 * Participants only (client/artisan on the job; admins may read/send as
 * before). Contact-detail rules are unchanged: quotes block contact
 * details, chat after matching does not, voice notes add no new rule and
 * are never transcribed. See docs/CHAT_VOICE_TRANSLATION.md.
 */

const now = () => fb.FieldValue.serverTimestamp();

async function loadParticipantJob(jobId, user) {
  const ref = fb.db.collection('jobs').doc(jobId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
  const job = snap.data();
  if (job.clientId !== user.uid && job.artisanId !== user.uid && !isAdminUser(user)) {
    throw new ApiError(403, 'You are not a participant in this job.', 'PERMISSION_DENIED');
  }
  return { ref, job };
}

async function loadMessage(jobId, messageId) {
  const ref = fb.db.collection('jobs').doc(jobId).collection('messages').doc(messageId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Message not found', 'MESSAGE_NOT_FOUND');
  return { ref, message: snap.data() };
}

const isDeleted = (m) => Boolean(m.deletedAt || m.deleted);

function translationsView(m) {
  const out = {};
  for (const [target, entry] of Object.entries(m.translations || {})) {
    if (!entry?.text) continue;
    out[target] = {
      text: entry.text,
      provider: entry.provider || null,
      source_language: entry.sourceLanguage || null,
      detected_source_language: entry.detectedSourceLanguage || null,
      translated_at: toIso(entry.translatedAt),
    };
  }
  return out;
}

function messageView(id, m) {
  const deleted = isDeleted(m);
  const type = m.type === 'voice' ? 'voice' : 'text';
  return {
    id, job_id: m.jobId,
    type,
    sender_uid: m.senderUid, senderUid: m.senderUid,
    sender_role: m.senderRole,
    // Original text is always returned verbatim; translations sit beside
    // it, never replace it. Deleted messages show neither text nor audio.
    content: deleted ? '' : (m.content || m.text || ''),
    text: deleted ? '' : (m.text || m.content || ''),
    language: normalizeLanguage(m.language),
    translations: deleted ? {} : translationsView(m),
    voice: type === 'voice' && m.voice ? {
      duration_seconds: m.voice.durationSeconds ?? null,
      mime_type: m.voice.mimeType || null,
      size_bytes: m.voice.sizeBytes ?? null,
      // Short-lived signed URL for the <audio> element (no auth header);
      // the route also accepts participant auth. Null once deleted.
      url: !deleted && m.voice.path
        ? signFilePath(`/api/chat/job/${m.jobId}/messages/${id}/voice`)
        : null,
    } : null,
    deleted,
    deleted_at: toIso(m.deletedAt),
    read: Boolean(m.read),
    created_at: toIso(m.createdAt || m.sentAt), sentAt: toIso(m.sentAt || m.createdAt),
  };
}

/** Blocking prevents starting a NEW conversation; existing chat unaffected. */
async function assertCanSend(ref, job, user) {
  const isClient = job.clientId === user.uid;
  const counterpartyId = isClient ? job.artisanId : job.clientId;
  if (counterpartyId && await Safety.isBlockedPair(user.uid, counterpartyId)) {
    const existingSnap = await ref.collection('messages').limit(1).get();
    if (existingSnap.empty) {
      throw new ApiError(403, 'You cannot start a chat with this user because one of you has blocked the other.', 'BLOCKED');
    }
  }
  return isClient;
}

async function afterSend(ref, job, jobId, isClient, docRef, notificationText) {
  // Artisan's first message fulfils "contact" and clears the 4-hour deadline.
  if (!isClient && job.noResponseDeadline) {
    await ref.update({ noResponseDeadline: fb.FieldValue.delete(), artisanFirstContactAt: now(), updatedAt: now() });
    Logger.info(`Artisan first contact on job ${jobId}; no-response deadline cleared.`);
  }
  const recipientId = isClient ? job.artisanId : job.clientId;
  if (recipientId) {
    await notify(recipientId, {
      type: 'chat_message',
      message: notificationText,
      jobId, dedupeState: docRef.id,
    }).catch(() => {});
  }
}

async function listMessages(req, res, jobId) {
  await loadParticipantJob(jobId, req.user);
  // Bounded history (P2 audit): newest page first from Firestore,
  // returned oldest-first; ?before=<ISO> pages further back.
  const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 500);
  let query = fb.db.collection('jobs').doc(jobId).collection('messages');
  const before = req.query.before ? new Date(String(req.query.before)) : null;
  if (before && !Number.isNaN(before.getTime())) query = query.where('sentAt', '<', before);
  const snap = await query.orderBy('sentAt', 'desc').limit(limit).get();
  const rows = snap.docs.map((d) => ({ id: d.id, data: d.data() })).reverse();
  // Best-effort auto-translation into the viewer's preferred language when
  // enabled + a provider is configured (cached per message; capped).
  const preference = await Translation.autoTranslateMessages({
    jobId, uid: req.user.uid, messages: rows,
  }).catch(() => null);
  const messages = rows.map((row) => messageView(row.id, row.data));
  return res.json({
    success: true, count: messages.length,
    data: {
      messages, limit, has_more: messages.length >= limit,
      ...(preference ? { preference } : {}),
    },
  });
}

async function sendMessage(req, res, jobId) {
  const { ref, job } = await loadParticipantJob(jobId, req.user);
  const content = String(req.body.content || req.body.text || '').trim();
  if (!content) throw new ApiError(400, 'Message content is required');
  if (content.length > 4000) throw new ApiError(400, 'Message is too long');
  const isClient = await assertCanSend(ref, job, req.user);
  const messageData = {
    jobId, senderUid: req.user.uid,
    senderRole: isClient ? 'client' : 'artisan',
    type: 'text',
    content, text: content, read: false,
    // Sender-declared language (client sends its UI language); absent =
    // unknown, translation then relies on provider detection.
    language: normalizeLanguage(req.body.language),
    sentAt: now(), createdAt: now(),
  };
  const docRef = await ref.collection('messages').add(messageData);
  await afterSend(ref, job, jobId, isClient, docRef,
    `New message on your job: "${content.slice(0, 50)}${content.length > 50 ? '...' : ''}"`);
  const view = messageView(docRef.id, messageData);
  return res.status(201).json({ success: true, data: { message: view, ...view } });
}

/**
 * Voice note upload (multipart: file + duration_seconds + language?).
 * Private upload validation: audio MIME allowlist (webm/ogg/mp4/m4a),
 * 5MB cap, container sniff, declared duration 1..120s. The file is stored
 * under uploads/chat-voice/ and only ever served participant-only/signed.
 */
async function sendVoiceMessage(req, res, jobId) {
  try {
    const { ref, job } = await loadParticipantJob(jobId, req.user);
    const duration = Number(req.body?.duration_seconds ?? req.body?.durationSeconds);
    if (!Number.isFinite(duration) || duration <= 0 || duration > VOICE_MAX_DURATION_SECONDS) {
      throw new ApiError(
        400,
        `duration_seconds must be between 1 and ${VOICE_MAX_DURATION_SECONDS}.`,
        'INVALID_DURATION',
      );
    }
    const mimeType = baseMime(req.file.mimetype);
    if (!audioContainerMatches(req.file.path, mimeType)) {
      throw new ApiError(400, 'The uploaded file is not a valid audio recording of the declared type.', 'INVALID_AUDIO');
    }
    const isClient = await assertCanSend(ref, job, req.user);
    const messageData = {
      jobId, senderUid: req.user.uid,
      senderRole: isClient ? 'client' : 'artisan',
      type: 'voice',
      content: '', text: '', read: false,
      language: normalizeLanguage(req.body?.language),
      voice: {
        path: req.uploadPath,
        mimeType,
        sizeBytes: req.file.size,
        durationSeconds: Math.round(duration * 10) / 10,
      },
      sentAt: now(), createdAt: now(),
    };
    const docRef = await ref.collection('messages').add(messageData);
    await afterSend(ref, job, jobId, isClient, docRef,
      'New voice note on your job. Open Artiva to listen.');
    const view = messageView(docRef.id, messageData);
    return res.status(201).json({ success: true, data: { message: view, ...view } });
  } catch (err) {
    // Never leave an orphaned private file behind a rejected message.
    if (req.uploadPath) removeUpload(req.uploadPath);
    throw err;
  }
}

/** Serve a voice note: signed link (audio element) or participant auth. */
async function serveVoice(req, res, jobId, messageId) {
  const { message } = await loadMessage(jobId, messageId);
  if (message.type !== 'voice' || isDeleted(message) || !message.voice?.path) {
    throw new ApiError(404, 'Voice note not found', 'VOICE_NOT_FOUND');
  }
  if (!verifyFileLink(req)) {
    // No/invalid signature: fall back to participant authentication.
    await new Promise((resolve, reject) => {
      requireAuth(req, res, (err) => (err ? reject(err) : resolve()));
    });
    await loadParticipantJob(jobId, req.user); // stranger -> 403
  }
  return serveUpload(res, message.voice.path, ['chat-voice']);
}

/**
 * Delete own message (text or voice). Tombstone: content/translations are
 * cleared and the audio file is removed; type/sender/time + voice metadata
 * (duration/mime/size, no path) remain so report evidence stays meaningful.
 * Only the sender may delete; idempotent for the sender.
 */
async function deleteMessage(req, res, jobId, messageId) {
  await loadParticipantJob(jobId, req.user);
  const { ref, message } = await loadMessage(jobId, messageId);
  if (message.senderUid !== req.user.uid) {
    throw new ApiError(403, 'You can only delete your own messages.', 'PERMISSION_DENIED');
  }
  if (isDeleted(message)) {
    return res.json({ success: true, data: { message: messageView(messageId, message), already_deleted: true } });
  }
  const voicePath = message.voice?.path || null;
  const update = {
    content: '', text: '', translations: {},
    deleted: true, deletedAt: now(), deletedBy: req.user.uid,
    ...(message.type === 'voice' && message.voice ? {
      voice: {
        mimeType: message.voice.mimeType || null,
        sizeBytes: message.voice.sizeBytes ?? null,
        durationSeconds: message.voice.durationSeconds ?? null,
      },
    } : {}),
  };
  await ref.update(update);
  if (voicePath) removeUpload(voicePath);
  const view = messageView(messageId, { ...message, ...update, deletedAt: new Date() });
  return res.json({ success: true, data: { message: view, already_deleted: false } });
}

async function translateMessage(req, res, jobId, messageId) {
  await loadParticipantJob(jobId, req.user);
  const { message } = await loadMessage(jobId, messageId);
  const result = await Translation.translateMessage({
    jobId, messageId, message, uid: req.user.uid,
    targetLanguage: req.body?.target_language ?? req.body?.targetLanguage,
  });
  return res.json({ success: true, data: { translation: result, message_id: messageId } });
}

/** Frontend contract: /api/chat/job/:jobId with { content }. */
router.get('/job/:jobId', requireAuth, asyncHandler((req, res) => listMessages(req, res, req.params.jobId)));
router.post('/job/:jobId', requireAuth, require('../middleware/security').chatLimiter, asyncHandler((req, res) => sendMessage(req, res, req.params.jobId)));
router.post('/job/:jobId/voice', requireAuth, uploadVoice(),
  asyncHandler((req, res) => sendVoiceMessage(req, res, req.params.jobId)));
router.get('/job/:jobId/messages/:messageId/voice',
  asyncHandler((req, res) => serveVoice(req, res, req.params.jobId, req.params.messageId)));
router.delete('/job/:jobId/messages/:messageId', requireAuth,
  asyncHandler((req, res) => deleteMessage(req, res, req.params.jobId, req.params.messageId)));
router.post('/job/:jobId/messages/:messageId/translate', requireAuth,
  asyncHandler((req, res) => translateMessage(req, res, req.params.jobId, req.params.messageId)));
router.get('/job/:jobId/preferences', requireAuth, asyncHandler(async (req, res) => {
  await loadParticipantJob(req.params.jobId, req.user);
  const preference = await Translation.getChatPreference(req.params.jobId, req.user.uid);
  return res.json({ success: true, data: { preference } });
}));
router.put('/job/:jobId/preferences', requireAuth, asyncHandler(async (req, res) => {
  await loadParticipantJob(req.params.jobId, req.user);
  const preference = await Translation.setChatPreference(
    req.params.jobId, req.user.uid, req.body || {},
  );
  return res.json({ success: true, data: { preference } });
}));
router.get('/translation/status', requireAuth, asyncHandler(async (req, res) => res.json({
  success: true, data: { translation: Translation.translationStatus() },
})));

/** Legacy paths kept, same participant checks. */
router.get('/:jobId/messages', requireAuth, asyncHandler((req, res) => listMessages(req, res, req.params.jobId)));
router.post('/:jobId/messages', requireAuth, require('../middleware/security').chatLimiter, asyncHandler((req, res) => sendMessage(req, res, req.params.jobId)));

module.exports = router;
