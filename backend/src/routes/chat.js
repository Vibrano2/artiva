const express = require('express');
const router = express.Router();
const fb = require('../config/firebase');
const { requireAuth } = require('../middleware/auth');
const {
  uploadVoice, uploadDocument, removeUpload, serveUpload, baseMime, audioContainerMatches,
  VOICE_MAX_DURATION_SECONDS, UPLOAD_ROOT,
} = require('../middleware/upload');
const fs = require('fs');
const path = require('path');
const { stripImageMetadata } = require('../services/jobPhotos');
const { ApiError, asyncHandler } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { hasAdminRole, notify, toIso, publicArtisan } = require('../utils/helpers');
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
  const type = m.type === 'voice' ? 'voice' : m.type === 'attachment' ? 'attachment' : 'text';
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
    attachment: type === 'attachment' && m.attachment ? {
      kind: m.attachment.kind || 'file',
      mime_type: m.attachment.mimeType || null,
      size_bytes: m.attachment.sizeBytes ?? null,
      file_name: m.attachment.fileName || null,
      // Signed short-lived URL; route also accepts participant auth.
      // Stored path never appears in the view. Null once deleted.
      url: !deleted && m.attachment.path
        ? signFilePath(`/api/chat/job/${m.jobId}/messages/${id}/attachment`)
        : null,
    } : null,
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
    read_at: toIso(m.readAt),
    created_at: toIso(m.createdAt || m.sentAt), sentAt: toIso(m.sentAt || m.createdAt),
  };
}

/**
 * Chat summary denormalized on the job doc (chatSummary) so the
 * conversations inbox is one jobs scan, not one messages query per job:
 * last message preview/time/sender + per-role unread counters, maintained
 * on send/delete/mark-read inside a transaction. Legacy jobs without a
 * summary are computed from messages once and backfilled lazily (on first
 * send or first inbox load), so counts stay exact for old chats too.
 */
const TYPING_TTL_MS = 8000;
const CONVERSATION_SCAN_CAP = 200;

function previewOf(m) {
  if (!m) return '';
  if (isDeleted(m)) return 'Message deleted';
  if (m.type === 'attachment') return m.attachment?.kind === 'photo' ? 'Photo' : 'Attachment';
  if (m.type === 'voice') {
    const secs = Math.max(0, Math.round(Number(m.voice?.durationSeconds) || 0));
    return `Voice note · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  }
  const text = String(m.content || m.text || '').trim().replace(/\s+/g, ' ');
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

function summaryFromLast(lastId, last, unreadClient, unreadArtisan) {
  return {
    lastMessageId: lastId || null,
    lastPreview: last ? previewOf(last) : '',
    lastType: last ? (['voice', 'attachment'].includes(last.type) ? last.type : 'text') : null,
    lastSenderUid: last?.senderUid || null,
    lastSenderRole: last?.senderRole || null,
    lastDeleted: last ? isDeleted(last) : false,
    lastVoiceDurationSeconds: last?.type === 'voice'
      ? (last.voice?.durationSeconds ?? null) : null,
    lastMessageAt: last ? (last.sentAt || last.createdAt || null) : null,
    unreadClient, unreadArtisan,
    updatedAt: new Date(),
  };
}

async function unreadFor(ref, senderUid) {
  let query = ref.collection('messages')
    .where('senderUid', '==', senderUid).where('read', '==', false);
  if (typeof query.select === 'function') query = query.select('senderUid', 'deleted');
  const snap = await query.limit(1000).get();
  // Deleted-before-read messages do not count as unread.
  return snap.docs.filter((d) => !isDeleted(d.data())).length;
}

/** Compute (and persist) the summary for a legacy job from its messages. */
async function backfillSummary(ref, job) {
  const [lastSnap, unreadClient, unreadArtisan] = await Promise.all([
    ref.collection('messages').orderBy('sentAt', 'desc').limit(1).get(),
    job.artisanId ? unreadFor(ref, job.artisanId) : 0,
    job.clientId ? unreadFor(ref, job.clientId) : 0,
  ]);
  const lastDoc = lastSnap.docs[0] || null;
  const summary = summaryFromLast(
    lastDoc?.id, lastDoc?.data(), unreadClient, unreadArtisan,
  );
  await ref.update({ chatSummary: summary }).catch(() => {});
  return summary;
}

async function summaryFor(ref, job) {
  return job.chatSummary || backfillSummary(ref, job);
}

/** Maintain the summary after a send, in a transaction so two rapid
 *  sends cannot lose an unread increment. */
async function bumpSummaryOnSend(ref, job, messageId, messageData) {
  const base = job.chatSummary || await backfillSummary(ref, job);
  await fb.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const current = snap.data().chatSummary || base;
    const summary = summaryFromLast(
      messageId, messageData,
      Number(current.unreadClient) || 0, Number(current.unreadArtisan) || 0,
    );
    // The recipient's unread grows; the sender's own counter is untouched.
    if (messageData.senderRole === 'client') summary.unreadArtisan += 1;
    else summary.unreadClient += 1;
    tx.update(ref, { chatSummary: summary });
  }).catch((err) => Logger.error(`Chat summary update failed: ${err.message}`));
}

async function adjustSummaryOnDelete(ref, job, messageId, message) {
  if (!job.chatSummary) return; // legacy: backfill later reads tombstone
  await fb.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const summary = { ...(snap.data().chatSummary || {}) };
    if (summary.lastMessageId === messageId) {
      summary.lastPreview = 'Message deleted';
      summary.lastDeleted = true;
    }
    if (!message.read) {
      if (message.senderRole === 'client') {
        summary.unreadArtisan = Math.max(0, (Number(summary.unreadArtisan) || 0) - 1);
      } else {
        summary.unreadClient = Math.max(0, (Number(summary.unreadClient) || 0) - 1);
      }
    }
    summary.updatedAt = new Date();
    tx.update(ref, { chatSummary: summary });
  }).catch((err) => Logger.error(`Chat summary delete update failed: ${err.message}`));
}

/** Typing heartbeat: one small doc per participant, fresh = typing.
 *  Presence/online is deliberately not built (needs an always-on
 *  heartbeat); stale typing simply reads as not typing. */
async function counterpartTyping(jobId, counterpartUid) {
  if (!counterpartUid) return false;
  const snap = await fb.db.collection('jobs').doc(jobId)
    .collection('chatPresence').doc(counterpartUid).get().catch(() => null);
  if (!snap?.exists) return false;
  const data = snap.data();
  const at = data.typingAt?.toDate ? data.typingAt.toDate().getTime()
    : new Date(data.typingAt || 0).getTime();
  return data.typing === true && Date.now() - at < TYPING_TTL_MS;
}

async function setTyping(req, res, jobId) {
  const { job } = await loadParticipantJob(jobId, req.user);
  if (job.clientId !== req.user.uid && job.artisanId !== req.user.uid) {
    throw new ApiError(403, 'You are not a participant in this job.', 'PERMISSION_DENIED');
  }
  const typing = req.body?.typing !== false;
  await fb.db.collection('jobs').doc(jobId)
    .collection('chatPresence').doc(req.user.uid)
    .set({ typing, typingAt: new Date(), uid: req.user.uid });
  return res.json({ success: true, data: { typing, expires_in_ms: TYPING_TTL_MS } });
}

/**
 * Mark counterpart messages read. Participant only (admins excluded:
 * reading as support must not flip the participants' receipts),
 * idempotent, batched. Own messages are never touched.
 */
async function markRead(req, res, jobId) {
  const { ref, job } = await loadParticipantJob(jobId, req.user);
  const iAmClient = job.clientId === req.user.uid;
  if (!iAmClient && job.artisanId !== req.user.uid) {
    throw new ApiError(403, 'You are not a participant in this job.', 'PERMISSION_DENIED');
  }
  const counterpartUid = iAmClient ? job.artisanId : job.clientId;
  let marked = 0;
  if (counterpartUid) {
    for (let round = 0; round < 10; round += 1) {
      const snap = await ref.collection('messages')
        .where('senderUid', '==', counterpartUid).where('read', '==', false)
        .limit(500).get();
      if (snap.empty) break;
      const batch = fb.db.batch();
      const readAt = new Date();
      snap.docs.forEach((d) => batch.update(d.ref, { read: true, readAt }));
      await batch.commit();
      marked += snap.docs.length;
      if (snap.docs.length < 500) break;
    }
  }
  const base = job.chatSummary || await backfillSummary(ref, job);
  await fb.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const summary = { ...(snap.data().chatSummary || base) };
    if (iAmClient) summary.unreadClient = 0; else summary.unreadArtisan = 0;
    summary.updatedAt = new Date();
    tx.update(ref, { chatSummary: summary });
  }).catch((err) => Logger.error(`Chat summary mark-read update failed: ${err.message}`));
  return res.json({
    success: true,
    data: { job_id: jobId, marked_read: marked, unread_count: 0, read_at: new Date().toISOString() },
  });
}

/**
 * Conversations inbox: one row per matched job the user participates in,
 * recent first. Bounded scan of own jobs (client + artisan, cap
 * CONVERSATION_SCAN_CAP each side); summaries make the common case
 * query-free per row, legacy rows backfill once. Counterpart privacy:
 * artisan name/trade come from the public profile; client names are not
 * exposed anywhere in the job view, so the client side is a role label.
 * No phone/email/bank/NIN ever leaves here.
 */
async function listConversations(req, res) {
  const uid = req.user.uid;
  const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 50);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const [asClient, asArtisan] = await Promise.all([
    fb.db.collection('jobs').where('clientId', '==', uid).limit(CONVERSATION_SCAN_CAP).get(),
    fb.db.collection('jobs').where('artisanId', '==', uid).limit(CONVERSATION_SCAN_CAP).get(),
  ]);
  const truncated = asClient.docs.length >= CONVERSATION_SCAN_CAP
    || asArtisan.docs.length >= CONVERSATION_SCAN_CAP;
  const byId = new Map();
  [...asClient.docs, ...asArtisan.docs].forEach((d) => byId.set(d.id, d));
  const matched = [...byId.values()].filter((d) => {
    const j = d.data();
    return j.clientId && j.artisanId;
  });

  const rows = await Promise.all(matched.map(async (doc) => {
    const job = doc.data();
    const iAmClient = job.clientId === uid;
    const summary = await summaryFor(doc.ref, job);
    const lastMs = summary.lastMessageAt
      ? new Date(toIso(summary.lastMessageAt)).getTime() : 0;
    const jobMs = new Date(toIso(job.updatedAt || job.createdAt) || 0).getTime() || 0;
    return {
      doc, job, iAmClient, summary,
      sortMs: lastMs || jobMs,
      unread: iAmClient
        ? (Number(summary.unreadClient) || 0)
        : (Number(summary.unreadArtisan) || 0),
    };
  }));
  rows.sort((a, b) => b.sortMs - a.sortMs || b.unread - a.unread);
  const totalUnread = rows.reduce((sum, r) => sum + r.unread, 0);
  const page = rows.slice(offset, offset + limit);

  const conversations = await Promise.all(page.map(async (row) => {
    const { doc, job, iAmClient, summary } = row;
    const counterpartUid = iAmClient ? job.artisanId : job.clientId;
    let counterpart = {
      uid: counterpartUid,
      role: iAmClient ? 'artisan' : 'client',
      name: null, trade: job.trade || null, is_demo: job.demoArtisan === true,
    };
    if (iAmClient) {
      const profileSnap = await fb.db.collection('artisanProfiles')
        .doc(counterpartUid).get().catch(() => null);
      if (profileSnap?.exists) {
        const pub = publicArtisan(counterpartUid, profileSnap.data());
        counterpart = {
          ...counterpart, name: pub.name, trade: pub.trade || counterpart.trade,
          is_demo: counterpart.is_demo || pub.is_demo,
        };
      }
    }
    const isDemo = counterpart.is_demo || job.demoArtisan === true;
    return {
      job_id: doc.id,
      job: {
        id: doc.id, title: job.title || '', trade: job.trade || '',
        status: job.status || 'open',
        demo_artisan: isDemo, is_demo: isDemo,
      },
      counterpart: { ...counterpart, is_demo: isDemo },
      last_message: summary.lastMessageId ? {
        id: summary.lastMessageId,
        type: summary.lastType || 'text',
        preview: summary.lastPreview || '',
        sender_uid: summary.lastSenderUid,
        sender_role: summary.lastSenderRole,
        deleted: summary.lastDeleted === true,
        voice_duration_seconds: summary.lastVoiceDurationSeconds ?? null,
        created_at: toIso(summary.lastMessageAt),
      } : null,
      unread_count: row.unread,
      counterpart_typing: await counterpartTyping(doc.id, counterpartUid),
      updated_at: toIso(summary.lastMessageAt || job.updatedAt || job.createdAt),
    };
  }));

  return res.json({
    success: true, count: rows.length,
    data: {
      conversations, total_unread: totalUnread,
      limit, offset, has_more: offset + page.length < rows.length, truncated,
    },
  });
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

async function afterSend(ref, job, jobId, isClient, docRef, notificationText, messageData) {
  if (messageData) await bumpSummaryOnSend(ref, job, docRef.id, messageData);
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
  const { job } = await loadParticipantJob(jobId, req.user);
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
  const counterpartUid = job.clientId === req.user.uid ? job.artisanId : job.clientId;
  return res.json({
    success: true, count: messages.length,
    data: {
      messages, limit, has_more: messages.length >= limit,
      counterpart_typing: await counterpartTyping(jobId, counterpartUid),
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
    `New message on your job: "${content.slice(0, 50)}${content.length > 50 ? '...' : ''}"`, messageData);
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
      'New voice note on your job. Open Artiva to listen.', messageData);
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
  const { ref: jobRef, job } = await loadParticipantJob(jobId, req.user);
  const { ref, message } = await loadMessage(jobId, messageId);
  if (message.senderUid !== req.user.uid) {
    throw new ApiError(403, 'You can only delete your own messages.', 'PERMISSION_DENIED');
  }
  if (isDeleted(message)) {
    return res.json({ success: true, data: { message: messageView(messageId, message), already_deleted: true } });
  }
  const voicePath = message.voice?.path || null;
  const attachmentPath = message.attachment?.path || null;
  const update = {
    content: '', text: '', translations: {},
    deleted: true, deletedAt: now(), deletedBy: req.user.uid,
    ...(message.type === 'attachment' && message.attachment ? {
      attachment: {
        kind: message.attachment.kind || 'file',
        mimeType: message.attachment.mimeType || null,
        sizeBytes: message.attachment.sizeBytes ?? null,
      },
    } : {}),
    ...(message.type === 'voice' && message.voice ? {
      voice: {
        mimeType: message.voice.mimeType || null,
        sizeBytes: message.voice.sizeBytes ?? null,
        durationSeconds: message.voice.durationSeconds ?? null,
      },
    } : {}),
  };
  await ref.update(update);
  await adjustSummaryOnDelete(jobRef, job, messageId, message);
  if (voicePath) removeUpload(voicePath);
  if (attachmentPath) removeUpload(attachmentPath);
  const view = messageView(messageId, { ...message, ...update, deletedAt: new Date() });
  return res.json({ success: true, data: { message: view, already_deleted: false } });
}


/**
 * Photo/file attachment (multipart file + optional caption).
 * Images JPG/PNG/WebP and PDF only, 5MB, magic-byte checked by the
 * upload middleware, EXIF/GPS stripped for images, stored privately
 * under uploads/chat-attachments/ and served participant-only/signed.
 */
async function sendAttachment(req, res, jobId) {
  try {
    const { ref, job } = await loadParticipantJob(jobId, req.user);
    const isClient = await assertCanSend(ref, job, req.user);
    const mimeType = baseMime(req.file.mimetype);
    const kind = mimeType.startsWith('image/') ? 'photo' : 'file';
    if (kind === 'photo') {
      const abs = path.join(UPLOAD_ROOT, 'chat-attachments', req.file.filename);
      if (fs.existsSync(abs)) stripImageMetadata(abs);
    }
    const caption = String(req.body?.caption || '').trim().slice(0, 1000);
    const messageData = {
      jobId, senderUid: req.user.uid,
      senderRole: isClient ? 'client' : 'artisan',
      type: 'attachment',
      content: caption, text: caption, read: false,
      language: normalizeLanguage(req.body?.language),
      attachment: {
        path: req.uploadPath, kind, mimeType,
        sizeBytes: req.file.size,
        fileName: String(req.file.originalname || '').slice(0, 120) || null,
      },
      sentAt: now(), createdAt: now(),
    };
    const docRef = await ref.collection('messages').add(messageData);
    await afterSend(ref, job, jobId, isClient, docRef,
      kind === 'photo' ? 'New photo on your job chat.' : 'New attachment on your job chat.',
      messageData);
    const view = messageView(docRef.id, messageData);
    return res.status(201).json({ success: true, data: { message: view, ...view } });
  } catch (err) {
    if (req.uploadPath) removeUpload(req.uploadPath);
    throw err;
  }
}

async function serveAttachment(req, res, jobId, messageId) {
  const { message } = await loadMessage(jobId, messageId);
  if (message.type !== 'attachment' || isDeleted(message) || !message.attachment?.path) {
    throw new ApiError(404, 'Attachment not found', 'ATTACHMENT_NOT_FOUND');
  }
  if (!verifyFileLink(req)) {
    await new Promise((resolve, reject) => {
      requireAuth(req, res, (err) => (err ? reject(err) : resolve()));
    });
    await loadParticipantJob(jobId, req.user);
  }
  return serveUpload(res, message.attachment.path, ['chat-attachments']);
}

/** Shared media: attachment + voice messages in this chat, newest first. */
async function sharedMedia(req, res, jobId) {
  await loadParticipantJob(jobId, req.user);
  const snap = await fb.db.collection('jobs').doc(jobId).collection('messages')
    .orderBy('sentAt', 'desc').limit(500).get();
  const media = snap.docs
    .map((d) => ({ id: d.id, data: d.data() }))
    .filter(({ data }) => ['attachment', 'voice'].includes(data.type) && !isDeleted(data))
    .map(({ id, data }) => messageView(id, data));
  return res.json({ success: true, count: media.length, data: { media } });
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

/** Conversations inbox + read receipts + typing (see docs). */
router.get('/conversations', requireAuth, asyncHandler(listConversations));
router.post('/job/:jobId/read', requireAuth, require('../middleware/security').chatReadLimiter,
  asyncHandler((req, res) => markRead(req, res, req.params.jobId)));
router.post('/job/:jobId/typing', requireAuth, require('../middleware/security').chatTypingLimiter,
  asyncHandler((req, res) => setTyping(req, res, req.params.jobId)));

/** Frontend contract: /api/chat/job/:jobId with { content }. */
router.get('/job/:jobId', requireAuth, asyncHandler((req, res) => listMessages(req, res, req.params.jobId)));
router.post('/job/:jobId', requireAuth, require('../middleware/security').chatLimiter, asyncHandler((req, res) => sendMessage(req, res, req.params.jobId)));
router.post('/job/:jobId/voice', requireAuth, uploadVoice(),
  asyncHandler((req, res) => sendVoiceMessage(req, res, req.params.jobId)));
router.post('/job/:jobId/attachment', requireAuth, uploadDocument('chat-attachments'),
  asyncHandler((req, res) => sendAttachment(req, res, req.params.jobId)));
router.get('/job/:jobId/messages/:messageId/attachment',
  asyncHandler((req, res) => serveAttachment(req, res, req.params.jobId, req.params.messageId)));
router.get('/job/:jobId/shared-media', requireAuth,
  asyncHandler((req, res) => sharedMedia(req, res, req.params.jobId)));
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
