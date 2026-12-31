# Artisan own services + account extras

Backend for the Batch 5 gaps. All endpoints are auth + rate-limited
(profileLimiter 30/hour, booking jobCreateLimiter, uploads 30/hour),
server-enforced and IDOR-safe. Nothing here changes the admin catalogue
(`catalogueServices`); artisan listings live in `artisanServices/{id}`.

## Moderation decision

An artisan service is **pending admin approval before it is public**:

- Create with `submit: true` (verified artisan only) -> `pending_review`.
- Create without submit, or any artisan not yet verified -> `draft`.
- DEMO artisans cannot create services as real (403).
- Admin approve -> `approved` (public + bookable). Reject needs a reason,
  shown to the artisan, who can edit and resubmit.
- Editing an approved service and submitting sends it back to
  `pending_review`; saving without submitting returns it to `draft`.
  Public terms never change silently.
- Deactivate is instant and idempotent; existing bookings keep their
  frozen snapshot.
- Max 20 services per artisan. Trade is forced to the artisan's
  registered trade (mismatch 400 `TRADE_MISMATCH`). Price ₦500 to
  ₦100,000,000, duration 15 to 1440 minutes, `cities_served` required
  (location is never assigned automatically), inclusions/exclusions/
  add-ons validated like the catalogue.

## Endpoints

| Method | Path | Who |
| --- | --- | --- |
| POST | `/api/artisan-services` | artisan, body `submit:true` to send for review |
| GET | `/api/artisan-services/mine` | artisan, own services + status + rejection reason |
| PATCH | `/api/artisan-services/:id` | owner only |
| POST | `/api/artisan-services/:id/submit` | owner, verified only |
| POST/DELETE | `/api/artisan-services/:id/deactivate` / `/:id` | owner |
| GET | `/api/artisan-services?trade=&city=&search=&limit=&offset=` | public, approved + verified + not paused only |
| GET | `/api/artisan-services/:id` | public when approved, else owner/admin only (404 otherwise) |
| POST | `/api/artisan-services/:id/book` | client, see booking below |
| GET | `/api/admin/artisan-services?status=pending_review` | admin `catalogue` role queue |
| POST | `/api/admin/artisan-services/:id/approve` / `/reject` | admin, reject needs `reason`, audit-logged, artisan notified |

## Booking

`POST /:id/book` with `location {city, area, address}`, optional
`selected_add_ons [{id, quantity}]`, schedule fields as catalogue
booking, `notes`. Creates a job directly matched to the owning artisan
at the frozen price (`mode: artisan_service`,
`artisanServiceSnapshot`), status `matched`, escrow `unfunded`. Client
then pays through normal escrow checkout: price + ₦500 platform fee +
guarantee levy when the fund is active (1% capped ₦50,000 in the owner
model; the live levy follows the guarantee config and is returned in
`price_breakdown`). Commission 10%, 7% for Pro, snapshotted by escrow
at payment time. Blocked pairs, paused/suspended/unverified/unavailable
artisans, wrong city and slot conflicts are rejected honestly. No
payment is taken at booking.

## Review response

- `POST /api/artisans/me/reviews/:reviewId/response` `{text}`: artisan
  responds once to a review of their own work, editable for 7 days,
  then locked (409). Phone/email/links are blocked (400
  `CONTACT_DETAILS_BLOCKED`). Client is notified in-app.
- `artisan_response {text, responded_at, edited_at}` is included in
  `GET /api/artisans/:uid/reviews` and public profile reviews.
- Reporting a response uses the existing `POST /api/safety/report`.

## Avatar

- `POST /api/artisans/me/avatar` and `POST /api/auth/me/avatar`
  (multipart `file`, JPG/PNG/WebP, 5MB, magic-byte checked, EXIF/GPS
  stripped, private storage `backend/uploads/avatars/`).
- Served only via `GET /api/artisans/:uid/avatar` (public by consent,
  it is a profile photo); the stored path never appears in any payload.
  `avatar_url` in profile/`/api/auth/me` points at that route.
- Replace deletes the old file. `DELETE .../me/avatar` removes it.
- Deploy: include `backend/uploads/avatars/` in migration backup with
  the rest of `backend/uploads/`; folder auto-creates, must stay
  writable and not web-accessible.

## Pause / resume

- `POST /api/artisans/me/pause|resume` and `POST /api/auth/me/pause|resume`
  (optional private `reason`, never shown publicly), `GET
  /api/artisans/me/pause`. Audit-logged in `accountAuditLog`.
- Paused artisan: hidden from public lists, excluded from matching,
  quote invites, catalogue invites, direct hire/rebook and own-service
  booking. Availability cannot be turned on while paused. Existing
  jobs, chat and wallet continue.
- Paused client: cannot post or book new jobs (409 `ACCOUNT_PAUSED`
  from the shared suspended-check used by job create, catalogue and
  artisan-service booking, recurring and direct hire).

## Verification flags + trade change

- `GET /api/auth/me` (artisan) and own `GET /api/artisans/:uid` include
  `id_uploaded`, `id_uploaded_at`, `verification_status`, `is_verified`,
  `account_paused`, `trade_change_request` (pending or null). The ID
  document path/URL is never returned to non-admins; ID upload now
  stamps `idUploadedAt` and returns only `{id_uploaded: true}`.
- `POST /api/artisans/me/trade-change-request`
  `{requested_trade, reason}`: one pending request at a time, current
  trade stays until approved. `GET /api/artisans/me/trade-change-requests`.
- Admin: `GET /api/admin/trade-change-requests`,
  `POST /api/admin/trade-change-requests/:id/approve|reject`
  (`support` role, reject needs reason, audit-logged, artisan notified).
  Approval changes the profile trade; already-approved services in the
  old trade are left for the artisan to edit/deactivate.

## Deploy needs

Backend deploy only. No new env var, service or Firestore index
(single-field `where` queries). Mobile falls back honestly on 404
until deployed.
