# Batch 10: artisan detail

Local, uncommitted on the Batch 7-9 stack. No deploy yet; the new
endpoints below go live only with the next backend deploy (backup first).

## New backend endpoints (own-only, signed-in uid)

- `GET /api/artisans/me/performance`: real counts from jobs, quotes,
  ratings, artisan services and payments. Rates are `null` with no
  denominator; the app shows a dash, never an invented percentage.
  DEMO flag included; held/released money in kobo; payouts paused.
- `GET /api/artisans/me/onboarding`: verification status plus a
  getting-started checklist (phone, profile, ID on file, bank,
  portfolio, approved qualification, approved). Document paths never
  leave the server.
- `GET /api/artisans/me/calendar-conflicts`: overlapping scheduled
  jobs and jobs falling on blocked dates, from real job windows.
- `GET /api/wallet/me/transactions/:id` and
  `GET /api/wallet/me/withdrawals/:id`: own-only detail (404 for
  another user). Withdrawal detail carries the payouts-paused note and
  only the bank account last 4.
- `DELETE /api/jobs/:id/progress-evidence/:evidenceId`: uploader only,
  participants only, blocked while a dispute is open on the job.
  Deletes the private file.

## Mobile

- Performance screen (dashboard menu): performance counts, onboarding
  checklist, calendar conflicts, links to reviews, services, profile
  edit, settings and support.
- Calendar shows the conflicts section; verification screen shows the
  onboarding checklist.
- Wallet transactions and withdrawals tap through to detail screens.
- `expo-document-picker` (SDK 58): PDF upload for qualifications and
  PDF attachment in chat, 5MB guard, backend magic-byte check stays.
- Portfolio project edit (PATCH) in artisan edit; editing title or
  description without tapping photos keeps existing project photos.
- Progress evidence delete for own uploads, with confirm.
- Dispute evidence upload inside raise and respond (max 5 photos,
  private storage, participant only).
- Academy quiz UI: questions from the server (no correct answers in
  the payload), all-answered guard, server-graded result, cooldown
  and pass state shown.

## Notes

- No new upload folders, env vars or indexes. Deploy backup already
  covers `backend/uploads/`.
- i18n: 53 new keys x5 locales, English fallback pending native review.
- Unverified on device: document picker, quiz flow, evidence delete,
  dispute evidence upload, performance numbers against live data.
