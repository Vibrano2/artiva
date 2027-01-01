# Batch 8: refund requests, receipt, progress evidence, quote line items, service media, portfolio projects, qualifications

Local build on Batch 7. Not deployed until backend deploy approval.
Deploy note: new private upload folders auto-create on first upload:
`backend/uploads/progress-evidence/`, `backend/uploads/service-media/`,
`backend/uploads/qualifications/`. Include `backend/uploads/` in the
migration backup, writable and never web-accessible. No new env vars,
services or Firestore indexes (queries are single-field equality).

## Refund request + receipt
- Receipt already existed: `GET /api/clients/me/payments/:jobId/receipt`
  (own job only). Mobile `/receipt` screen renders the server record and
  shares a text summary. Amounts are backend-frozen, never recomputed.
- `POST /api/clients/me/payments/:jobId/refund-request` {reason, detail}:
  client owner only, held paid payment required, open dispute blocks
  (use the dispute flow), one pending request per job. **No money moves.**
- `GET .../refund-requests`: own requests with review state/reason.
- Admin finance: `GET /api/admin/refund-requests`,
  `POST /api/admin/refund-requests/:id/approve|reject`. Approval executes
  the existing `EscrowService.refundPayment` (held-state, dispute freeze,
  idempotent claim, self-approval blocked). Rejection requires a reason.
  A failed execution leaves the request pending. Full held amount only;
  partial settlement stays with disputes. Payouts-paused warning is shown
  in the app; card/wallet refund legs follow the existing escrow rules.

## Progress evidence
- `POST /api/jobs/:id/progress-evidence` (multipart `file`, stage, caption),
  `GET /api/jobs/:id/progress-evidence`, `GET .../:index`.
- Participants only (client + assigned artisan, admin read). Active jobs
  only, max 20. Magic-byte checked, EXIF/GPS stripped, private storage,
  5-minute signed links for image tags, stored paths never returned.

## Quote line items
- Optional `line_items[]` on quote submit/edit:
  {label, quantity, unit_price (naira) or unit_price_kobo}.
- Lines must sum to the quote price exactly in kobo
  (`LINE_ITEMS_SUM_MISMATCH`). Editing the price without updating the
  breakdown is rejected. Contact details in labels are blocked.
- Stored on the quote, appended to revision history, and copied into
  `acceptedQuoteSnapshot.line_items` on acceptance. Later variations
  never overwrite it.

## Service media
- `POST /api/artisan-services/media` uploads one photo (private, EXIF
  stripped) and returns `media_id` (24h pending). Create/edit accept
  `media_ids[]` (max 6); omitted on edit keeps existing media, a new list
  replaces it and removed files are deleted.
- `GET /api/artisan-services/:id/media/:index`: public only while the
  service is approved and bookable; owner/admin signed links otherwise.
  Editing an approved service still returns it to review, media included.
- Booking snapshot carries media ids/urls, never stored paths.

## Portfolio projects
- `POST/PATCH/DELETE /api/public/me/portfolio-projects[/:id]`
  {title, description, photo_indexes[]} over existing portfolio photos,
  max 20 projects. DEMO blocked.
- Own profile and public profile expose `portfolio_projects` with
  controlled photo URLs. Deleting a portfolio photo removes it from
  every project. Contact details in title/description are scrubbed in
  public views.

## Qualifications
- `POST /api/artisans/me/qualifications` (multipart `file` JPG/PNG/WebP/PDF,
  title, issuer, year), `GET /api/artisans/me/qualifications`,
  `DELETE /api/artisans/me/qualifications/:id`. Max 10, DEMO blocked,
  image EXIF stripped.
- Admin support: `GET /api/admin/qualifications`,
  `POST /api/admin/qualifications/:id/approve|reject` (reason required),
  `GET /api/admin/qualifications/:id/document` (admin or signed link only).
- Only approved title/issuer/year show on the artisan/public profile.
  The document is never public and its path is never returned.

## Saved-address picker
- Post a Job step 2 lists saved addresses from
  `GET /api/clients/me/addresses`; tapping fills city/area/address,
  still editable. Location is never assigned automatically.
