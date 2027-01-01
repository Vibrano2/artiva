# All-pages backend

Mounted at `/api/all-pages` (`backend/src/routes/allPages.js`,
`backend/src/services/allPages.js`, tests `backend/test/allPages.test.js`).
All authenticated routes are scoped to the token uid. Organisation routes
also enforce org membership (non-members get 404) and role permission
(viewer = read only; owner/admin manage locations, services and team
assignment; members set their own availability).

## Honesty rules

- Nothing is fabricated. Nearby uses only artisans with real stored
  coordinates and a caller-supplied position, and never returns exact
  artisan coordinates. Featured/popular/loyalty derive from real
  completed jobs, ratings and qualified referrals; demo artisans never
  count as featured, popular or loyalty-earning.
- AI endpoints fail closed with `503 AI_NOT_CONFIGURED` when no provider
  is configured (`AI_JOB_HELPER_PROVIDER/API_KEY/MODEL`, see
  `docs/AI_JOB_HELPER.md`) and no BYOK key headers are supplied
  (`x-artiva-ai-provider`, `x-artiva-ai-key`, `x-artiva-ai-model`, HTTPS
  required outside local dev/test). Rule-based output is never labelled
  AI. The recommendation explanation is deterministic and says so.
- Loyalty points have no cash value, cannot be withdrawn and cannot be
  redeemed yet (`redemption_enabled: false`). No reward is promised.
- No money moves here. Job assignment/reassignment is blocked once
  escrow is held or a quote is accepted, so the payee cannot change
  under a funded/agreed job. Subscription checkout stays on
  `POST /api/pro/checkout`; the Pro price is `null` until the owner sets
  `ARTIVA_PRO_PRICE_KOBO` (never invented).

## Endpoints

### Discovery
- `GET /discovery` (optional auth). Query: `limit`, `city`, `trade`,
  `q`, `lat` + `lng` + `radius_km` (nearby). Returns `categories`
  (with `subcategories`, service and artisan counts, from the real
  catalogue, falling back to real artisan trades/skills),
  `subcategories`, `featured`, `recommended` (preferred trades, past
  bookings, favourites/recently-viewed trades; signed-in only),
  `nearby` + `nearby_status` (`location_required` /
  `none_within_radius` / `ok`), `popular`, `recently_viewed`
  (signed-in only), `suggestions`, `services`.
- `POST /discovery/recently-viewed` `{artisan_id}` (alias
  `POST /recently-viewed`). Reuses customer-core recently-viewed;
  unlistable/self artisans are rejected.

### Loyalty
- `GET /loyalty`. Points are derived on every read: completed jobs with
  `RELEASED`/`SPLIT_SETTLED` escrow (demo excluded) x
  `LOYALTY_POINTS_PER_COMPLETED_JOB` (default 10) plus qualified
  referrals x `LOYALTY_POINTS_PER_QUALIFIED_REFERRAL` (default 25).
  Returns points, tier/next tier, counts, `rewards_history`,
  `rewards_available: []`, `redemption_enabled: false`,
  `cash_value_kobo: 0` and the no-cash-promise note.

### AI
- `POST /ai/assistant` `{message, city?, language?}`. Provider draft
  only; `never_auto_posts`, user confirms. Provider failure = 502, no
  fake fallback.
- `POST /ai/quotation-draft` `{job_id, notes?, line_items?}`.
  Assigned/invited artisan only, closed jobs rejected. Prices come only
  from artisan line items (`label`, `quantity`, `unit_price_kobo` or
  `unit_price` naira); the total is their sum or `null` when any item
  is unpriced. `status: draft_requires_artisan_review`, `sent: false`;
  sending stays on the existing quote endpoints.
- `POST /ai/recommendation-explanation` `{job_id?, artisan_id?}`.
  Deterministic factors (trade match, rating, completed jobs, verified,
  available, response speed, trust tier, Artiva Pro) and the documented
  0-1 priority score. Job access is participant/org-member only.

### Featured + subscriptions
- `GET /featured` (optional auth). Earned, not purchasable. Criteria:
  verified, available, at least `FEATURED_MIN_COMPLETED_JOBS` (default
  5) completed jobs, rating at least `FEATURED_MIN_RATING` (default
  4.0), complete profile. Signed-in artisans get their own
  `eligibility` with met/missing criteria and `currently_featured`.
- `GET /subscriptions` plans (Free + Artiva Pro from Pro config) +
  current subscription + manage info. `GET /subscriptions/plans`
  (public) plans only. `GET /subscriptions/manage` current + manage.
  `POST /subscriptions/cancel` cancels Pro at period end (existing Pro
  service; benefits continue until then).

### Business (organisation)
- `GET /business/:orgId/team-calendar?from&to` (max 92 days,
  Africa/Lagos): team, scheduled org-job events, unscheduled open jobs,
  member availability.
- `POST /business/:orgId/assign` `{job_id, artisan_id}` and
  `POST /business/:orgId/reassign` `{job_id, artisan_id, reason}`
  (owner/admin). Assignee must be an active org member with a listable
  artisan profile, available, unblocked with the client and free for
  the scheduled slot. Blocked by open dispute, held escrow or accepted
  quote. Recorded in `job.assignmentHistory`; assignee (and previous
  assignee) notified in-app.
- `GET /business/:orgId/availability` (all members; `?member_uid=` for
  one) and `PUT|PATCH /business/:orgId/availability`
  `{member_uid?, weekly, blocked_dates}`. Members set their own;
  owner/admin set anyone's. Stored in `orgMemberAvailability`; falls
  back to the artisan's public availability for display. It guides team
  scheduling and does not change public Artiva availability.
- Locations CRUD: `GET|POST /business/:orgId/locations`,
  `GET|PATCH|DELETE /business/:orgId/locations/:locationId`
  (`orgLocations`). Owner/admin write, members read. Fields: name,
  address, area, city, state, phone, email, optional validated
  `lat`/`lng`, `opening_hours`, `is_primary` (one primary at a time).
  Delete is a soft archive; `?include_archived=true` lists archived.
- Services CRUD: `GET|POST /business/:orgId/services`,
  `GET|PATCH|DELETE /business/:orgId/services/:serviceId`
  (`orgServices`). Fields: name, description, trade, category,
  `price_kobo`/`price` (nullable = price on quotation),
  `duration_minutes`, `location_ids` (must belong to the org), active.
  Delete is a soft archive.

### Personal calendar (artisan accounts)
- `GET|POST /calendar/holidays`, `PATCH|DELETE /calendar/holidays/:id`.
  Own holidays only; Artiva publishes no official public-holiday list
  here, so no dates are invented.
- `GET|POST /calendar/block-ranges`,
  `PATCH|DELETE /calendar/block-ranges/:id`.
  Body: `title`, `start_date`/`date`, `end_date`, `note` (YYYY-MM-DD,
  max 92 days, not entirely in the past). Stored in `calendarBlocks`
  and mirrored to `privateArtisans.calendarBlockDates`, which
  `Scheduling.checkArtisanSlot` honours, so blocked days stop matching.

### Wallet, payments, matching
- `GET /wallet/statement?from&to`. Wallet balances (existing wallet
  service) plus ledger entries in range with running signed totals,
  credit/debit/net totals and a `truncated` flag at 1000 entries.
- `GET /payments/history?page&limit&status&escrow_status&role`. Own
  payments as client and/or artisan, superseded checkouts excluded.
- `GET /payments/details/:reference`. Participant or org member of the
  job only; others get 404. Includes job summary and timeline; no bank
  or provider-secret fields.
- `GET /matching/explanation/:jobId`. Participant/org-member only.
  Deterministic ranking factors, eligible candidate count and top
  candidates with per-factor explanations, plus the assigned artisan's
  explanation when assigned. `ai_used: false`.

Compatibility aliases for mobile pages: `GET|POST|PATCH|DELETE
/calendar/blocks[/:id]` (= block-ranges, accepts `date` +
`start_time`/`end_time`), `GET /payments/:reference` (= details), and
query-style business routes (`/business/calendar|assignments|assign|
reassign|availability|locations|services?orgId=...`).

## Collections added

`orgMemberAvailability/{orgId}_{uid}`, `orgLocations/{id}`,
`orgServices/{id}`, `calendarBlocks/{id}`. Everything else reuses
existing collections/services (catalogue, customer core, Artiva Pro,
organisations, scheduling, wallet, matching, AI job helper).
