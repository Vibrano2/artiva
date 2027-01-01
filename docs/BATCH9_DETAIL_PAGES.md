# Batch 9 detail pages

Built local on the Batch 7+8 stack. Not deployed. No commit, push or APK
in this batch.

## Backend added

- Chat attachments: `POST /api/chat/job/:jobId/attachment` (multipart
  `file`, optional `caption`). JPG/PNG/WebP/PDF, 5MB, magic-byte checked,
  EXIF/GPS stripped for images, private `backend/uploads/chat-attachments/`.
  Served only via `GET /api/chat/job/:jobId/messages/:messageId/attachment`
  with a short-lived signed link or participant auth. Stored paths never
  appear in message views. Deleting the message deletes the file.
- Shared media: `GET /api/chat/job/:jobId/shared-media`, participant only,
  attachment and voice messages newest first.
- Notifications: `GET /api/notifications/inbox`,
  `GET /api/notifications/inbox/:id`, `POST /api/notifications/inbox/:id/read`
  (own only, another user's reads as 404), and category preferences
  `PATCH /api/notifications/preferences/categories`
  (messages, quotes, job_updates, payments, support; default on).
  Preferences response now includes `categories`.
- Reviews: `GET /api/artisans/:uid/reviews/:reviewId` public detail,
  `POST /api/artisans/:uid/reviews/:reviewId/report` queues a
  `reviewReports` record once per reporter; own review cannot be reported.
  The review stays visible while the team checks.
- Privacy/security: `GET/PATCH /api/auth/me/privacy`,
  `GET /api/auth/me/security`. Contact details are never public; that is
  stated in the response, not a toggle.
- Delete account: `GET/POST /api/auth/me/delete-request`,
  `POST /api/auth/me/delete-request/cancel`. Confirm must be `DELETE`.
  Fail-closed 409 `DELETION_BLOCKED` with `details.blockers` while active
  jobs, an open dispute, held escrow funds or a wallet balance remain.
  Otherwise a 30-day grace period is scheduled and can be cancelled.
  Final deletion after grace is a support/admin process; payment and
  dispute records are retained as required by law. Nothing is deleted
  by the request itself.

Existing backend reused: blocked users list/unblock
(`GET /api/safety/blocks`, `DELETE /api/safety/block/:userId`), dispute
detail/respond/withdraw, support ticket detail/reply/close/reopen, help
article detail, academy modules/lessons.

## Mobile added

- Chat: attach photo, attachment bubble, shared media panel, blocked
  users entry. New `blocked` screen with unblock.
- Notifications: tap opens `notification` detail (marks read, View job
  deep link), category preferences section.
- `review` detail with report form; review cards tap through from the
  artisan profile and My reviews.
- `dispute` detail: status, held-funds warning, resolution card,
  timeline from responses and audit, evidence photos, respond and
  withdraw. Raise-a-dispute now sends real backend reason categories.
- `ticket` detail with thread, reply, close, reopen. `help-article`
  FAQ detail. `academy-module` lessons with mark-complete.
- Settings: security summary, privacy toggles, delete-account panel
  with blockers, DELETE confirm, grace period and cancel.

## Deploy notes

- Backend deploy required before any Batch 9 endpoint is live; mobile
  shows honest not-live copy on 404 where a new endpoint is called.
- Include `backend/uploads/chat-attachments/` in the migration backup;
  it must stay writable and not web-accessible.
- No new env vars, services or Firestore indexes.
- i18n: about 100 new keys x5 locales, English fallback in ha/yo/ig/pcm
  pending native review.
