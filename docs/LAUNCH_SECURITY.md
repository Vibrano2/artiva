# Launch security — backend (checklist items 1–10, 21–23, 28–30)

Backend slice of the 30-point launch checklist. Everything here is
local/uncommitted until the owner approves commit + deploy. Nothing in
this slice sends live traffic, requires a paid service, or adds a
dependency. Env vars are documented in `backend/.env.example`.

## 1. Firestore / Storage rules — audited, already deny-by-default

- `firestore.rules`: the only client access is a signed-in user reading
  **their own** `notifications` (`recipient_uid == request.auth.uid`) and
  marking them read (`diff().affectedKeys().hasOnly(['read'])`,
  `read == true`). Everything else — users, artisanProfiles,
  privateArtisans, jobs, payments, messages, adminUsers/adminInvites/
  adminAuditLog, and the new marketingSuppressions/consentRecords — hits
  `match /{document=**} { allow read, write: if false; }`. The backend
  uses the Admin SDK, which bypasses rules; participant/role checks for
  jobs, tickets, chat etc. are enforced in backend route/service code.
- `storage.rules`: deny-all (Firebase Storage is unused; uploads live on
  cPanel behind signed links).
- Tests: rules-text assertions (deny-by-default present, no
  `if true` grants) + backend cross-user tests (another user's support
  ticket and consent record are not readable) in
  `backend/test/launchSecurity.test.js`. Real rules-unit-testing would
  need `@firebase/rules-unit-testing` + emulator — not added (minimal
  deps); the rules are small enough to audit by reading.
- **Owner action:** deploy rules (`npx firebase deploy --only
  firestore:rules,storage`) — still pending from before; code changes
  here are comments only, behaviour unchanged.

## 2. Secrets server-side — scan clean, env inventory complete

- Scan of the tracked backend tree for live/test secret-key patterns,
  private keys, API-key shapes and hardcoded `process.env.X || '...'`
  secret fallbacks: **no values found** (filenames/patterns only were
  inspected; nothing printed). Only `backend/.env.example` is tracked;
  `.env`, `serviceAccountKey.json`, `uploads/*` are gitignored.
- All secrets are read from server env only (Paystack, Firebase service
  account, WhatsApp token/app secret, translation/AI keys, HMAC link
  secrets, cron secret). Production boot fails closed without Paystack
  + Firebase config (`src/config/env.js`).
- `backend/.env.example` now documents every env var the backend reads,
  including the new launch-security ones.
- **Owner action (pre-existing):** rotate/scrub the Paystack test secret
  and admin UID committed in git history; rotate any key ever pasted in
  chat. Set the HMAC secrets (`FILE_LINK_SECRET`, `SUPPORT_LINK_SECRET`,
  `SAFETY_*`, `MATERIALS_CODE_SECRET`) in production so signed links
  survive restarts.

## 3. Admin RBAC — verified, test gaps closed

Scoped roles (super_admin + support/disputes/finance/catalogue/academy/
analytics) were already built (`docs/ADMIN_ROLES.md`): `requireRole`
per route, super_admin passes all, **analytics is read-only** (never
satisfies a non-GET requirement), successful admin writes/sensitive
exports are audit-logged. New tests: analytics POST → 403, plain client
GET admin → 403, anonymous → 401 (plus the existing role-matrix suite).

## 4. Rate limiting — audited, gaps closed

Auth itself is Firebase client-side (password/OTP throttling is
Firebase's); every backend auth-adjacent endpoint is limited:

| Endpoint | Limit |
| --- | --- |
| Global `/api/*` | 300 / 15 min / IP |
| `POST /api/auth/login`, `register/client`, `reset-password`, `bootstrap-admin`, `set-admin-claim` | 30 / 15 min / IP |
| `POST /api/auth/phone/send-otp`, `verify-otp` | 10 / hour / IP |
| Guest support ticket creation | 30 / hour / IP+uid, plus service-level per-contact/IP-hash throttle |
| Artisan registration (`POST /api/artisans`) | 30 / hour / IP+uid (new `profileLimiter`) |
| Quotes, SOS, share/guest links, unsubscribe | existing per-route limiters |

Tests prove the limiter trips (429 + code) and the OTP cap trips at 11.
**Owner action:** set `TRUST_PROXY=1` on cPanel so limits key on the
real client IP, not the LiteSpeed proxy IP (see item 8).

## 5. Turnstile — env-gated, fail-closed when configured

`src/middleware/turnstile.js` verifies tokens server-side against
Cloudflare siteverify (5s timeout). Applied to guest support-ticket
creation (signed-in users skip) and client registration.

- `TURNSTILE_SECRET_KEY` **unset** → no-op, zero friction (current state).
- **Set** → missing/invalid token, siteverify rejection, or network
  error all reject with 403 (`TURNSTILE_REQUIRED/FAILED/UNAVAILABLE`).
  Fail-closed by design.
- Token accepted as `turnstile_token`, `cf-turnstile-response`, or
  `x-turnstile-token` header.
- **Owner action:** add the frontend widget first, confirm tokens are
  being sent, *then* set the secret — setting it early locks those
  forms. Login is deliberately not Turnstile-gated backend-side (it is a
  Firebase token exchange; gate it in the frontend/Firebase flow if
  wanted).

## 6. CSP / HSTS / security headers — explicit helmet config

`helmetMiddleware` is now configured, not defaulted: CSP
`default-src 'none'` (+ `style-src 'unsafe-inline'`, `img-src https:
data:` for the backend's SEO HTML pages), `frame-ancestors 'none'`,
`base-uri/form-action 'none'`, HSTS `max-age=15552000;
includeSubDomains` (no preload — preload is hard to undo, owner
decision), `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`,
`nosniff`, CORP `same-site` (lets myartiva.app load api.myartiva.app
images), COOP `same-origin`, powered-by hidden. Header test included.
Frontend HTML headers are the frontend slice's job.

## 7. Dependency audit — current within ranges; audit endpoint blocked

9 direct deps, lockfile v3, Node ≥20. `npm outdated`: everything is at
the latest version allowed by its semver range except two **major**
bumps — `firebase-admin` 13.10.0 → 14.7.0 and `helmet` 8.3.1 → 9.0.0 —
deliberately not blind-applied (breaking-change review + full test run
needed; do them as their own change). `npm audit` is registry-blocked
in this environment (403 policy_denied on the audit endpoint), so no
vulnerability verdict is claimed. No new dependencies were added by
this slice. Fixed the `express-rate-limit` deprecated default-export
import while here.

## 8. HTTPS redirect / trust proxy / cookies

- `httpsRedirect`: in production with `TRUST_PROXY` set, a proxied
  plain-HTTP request 301s to https. Health checks and webhook paths are
  exempt (provider callbacks must not bounce). Without `TRUST_PROXY`
  the header is not trusted, so clients cannot spoof it.
- `trustProxySetting()`: `TRUST_PROXY=1` (one cPanel/LiteSpeed hop) or
  an explicit IP/subnet list; unset = no proxy trust. `true` is
  deliberately mapped to `1`, never blanket trust.
- Cookies: the backend sets **no cookies at all** (Bearer-token auth),
  so there are no `Secure/HttpOnly/SameSite` flags to harden — verified
  by grep.
- **Owner action:** set `TRUST_PROXY=1` in the cPanel backend env and
  confirm the site forces HTTPS at the edge too.

## 9. Error tracking — no SDK, PII-scrubbed, env-gated

`src/utils/errorTracking.js`: every 5xx gets one structured JSON log
line (event id, route, status, request id, scrubbed message). When
`SENTRY_DSN` is set, a minimal Sentry envelope is POSTed via `fetch`
(no `@sentry/*` dependency). Emails, phone numbers, bearer tokens,
`sk_live/test_*` keys and long token-like strings are redacted before
logging or sending; capture never blocks or alters the response.
**Owner action:** create a Sentry project (free tier) and set
`SENTRY_DSN` if wanted; unset = logs only.

## 10. Backups — encrypted export script + restore procedure

`backend/scripts/backup-firestore.mjs`:

```bash
# Preview (safe anywhere, writes nothing):
node scripts/backup-firestore.mjs --dry-run
# Real export (refuses without the key — no plaintext dumps):
BACKUP_ENCRYPTION_KEY=<base64-32-bytes> node scripts/backup-firestore.mjs --out backup.enc
# Restore check, then real restore:
BACKUP_ENCRYPTION_KEY=... node scripts/backup-firestore.mjs --restore backup.enc
BACKUP_ENCRYPTION_KEY=... node scripts/backup-firestore.mjs --restore backup.enc --confirm
```

AES-256-GCM, random IV, auth-tag verified (tamper/wrong key rejected —
tested). `--subcollections` includes subcollections. Restore is
merge-set per document in batches of 400.

**Scheduled live since 2026-12-28:** server crontab runs
`scripts/backup-cron.sh` daily 03:23 server time. Output
`~/backups/artiva/artiva-backup-YYYY-MM-DD.enc` (outside docroots,
mode 600, 14 daily retention, subcollections included). The encryption
key was generated server-side at
`~/backups/artiva/.backup-encryption-key` (mode 600).
**Owner action still required:** copy that key into a password manager
*off-server* and periodically move `.enc` files off-server; until then
backups protect against data corruption/deletion, not server loss.
Not covered: `backend/uploads/` files (use cPanel file backup/rsync)
and Firebase Auth users (export separately if needed).

## Security leftovers (2026-12-28)

- **Committed Paystack test pair:** a real test secret/public pair was
  committed in early history (`CPANEL_DEPLOYMENT_GUIDE.md`,
  `backend/.env.example`); current tree has placeholders only. The same
  test pair was restored to the server on 2026-12-28 for demo testing,
  so it is active again. **Owner action:** regenerate test keys in the
  Paystack dashboard (Settings, API Keys, Test mode) and put the new
  pair in the server `.env` only; that makes the committed value
  useless. History scrub (git filter-repo + force-push of a public
  repo) is optional after rotation and needs explicit owner approval.
- **Exposed Firebase service-account key (2026-12-24 chat paste):**
  the live server key ends `...b1d9`. The service account cannot list
  its own IAM keys (403), so **owner action:** Google Cloud Console,
  IAM, Service Accounts,
  `firebase-adminsdk-fbsvc@thematic-grin-482015-a3.iam.gserviceaccount.com`,
  Keys: delete every key that does not end `b1d9`. If only `b1d9`
  exists, the exposed key is the live one and must be rotated: create
  a new key, upload it to the server as `serviceAccountKey.json`,
  restart the API, verify health, then delete `b1d9`.

## 21–23. Email/phone consent, unsubscribe, suppression

Audit finding: the backend has **no email sender and no marketing
sender** — transactional WhatsApp (job/payment/support updates) is the
only outbound channel, with STOP/START opt-out already honoured.
Transactional ≠ marketing, so this slice adds the record any future
marketing sender must use, without touching transactional flow:

- `src/services/consent.js`: per-channel marketing consent
  (`email`/`whatsapp`/`sms`), **default off**, stored on
  `users.marketingConsent` with an immutable `consentRecords` audit
  entry per change. Captured at signup when the client sends
  `marketing_consent: {email: true, ...}`, and via
  `GET/PATCH /api/notifications/consent` (own record only).
- Suppression list (`marketingSuppressions`): addresses stored only as
  SHA-256 hashes. Revoking consent suppresses; a fresh explicit opt-in
  lifts it. `canSendMarketing(uid, channel, address)` is the gate a
  future sender must call — consent **and** not suppressed.
- Unsubscribe: signed non-expiring tokens (channel + address hash only,
  no raw PII in the link; `UNSUBSCRIBE_SECRET` or `FILE_LINK_SECRET`
  fallback, fail-closed when neither is set) applied via public
  rate-limited `POST /api/notifications/unsubscribe`. Every future
  marketing email must include one; a sender must refuse to send if it
  cannot mint a token.
- Phone consent is channel-specific: marketing WhatsApp/SMS consent is
  separate from the transactional WhatsApp opt-in, so opting out of
  marketing never silences job/payment alerts and vice versa.
- **Owner action:** none until a marketing/email sender exists; then
  wire it through `canSendMarketing` + unsubscribe links, and set
  `UNSUBSCRIBE_SECRET`.

## 28. Meta Conversions API — implemented, env+consent gated

`src/services/conversionEvents.js#sendMetaConversion`: SHA-256 hashed
email/phone (NG numbers normalized), `event_id` dedupe against the
browser pixel, value in NGN from kobo, optional fbp/fbc/IP/UA. Sends
**only** when `META_PIXEL_ID` + `META_CAPI_ACCESS_TOKEN` are set **and**
the caller passes `consent: true`; otherwise returns
`{sent:false, reason}` with no network call. Not auto-wired into
booking/signup — the frontend must supply the shared `event_id` and the
user's ads consent first, or dedupe/consent would be fake.
**Owner action:** create pixel + CAPI token, send `event_id` + consent
from the frontend, then wire the call sites.

## 29. Google Enhanced Conversions — payload ready, upload blocked

`buildGoogleConversion` produces the hashed-identifier payload
(`orderId` = dedupe id). The upload itself needs a Google Ads developer
token, OAuth2 refresh-token handling, customer/conversion-action IDs,
and testing against a test customer — owner provisioning that cannot be
faked. `sendGoogleEnhancedConversion` therefore honestly returns
`not_configured` / `blocked_oauth_provisioning` and sends nothing.
**Owner action:** provision Google Ads API access; then implement the
upload (raw REST + OAuth refresh, still no dependency needed).

## 30. UTM attribution — accepted, sanitized, first-touch immutable

`src/utils/attribution.js`: flat (`utm_source`, …) or nested
(`attribution`/`utm`) payloads; values restricted to campaign-tag
characters, ≤100 chars, junk/URLs/markup dropped silently (attribution
never breaks a request); landing page stored as path only.

- Signup (client register, artisan register, first login):
  `users.attribution` stored **once** — later calls cannot overwrite it.
- Booking (open job, catalogue booking, public-profile booking):
  sanitized `jobs.attribution` per booking.
- **Owner/frontend action:** capture UTMs on landing and forward them
  on signup/booking payloads; backend storage is ready.

## 31. Dependency overrides (Dependabot, 2026-12-29)

37 alerts (20 high, 15 medium, 2 low) cleared by overrides, no product
code change: root `tar ^8.0.2`, `minimatch ^11.0.8`, `uuid ^11.1.1`;
backend `uuid ^11.1.1` (production, Node 20 safe); mobile
`node-forge ^1.5.0`, `minimatch ^11.0.8`, and unused `react-native-svg`
removed (it pulled vulnerable `domutils`/`css-what`; nothing in
`mobile/src` imported it). Note: `tar@8` declares Node >=22 and is a
root devDependency only (firebase-tools); production cPanel Node 20
never runs it, and CI only installs it. Remove overrides when
firebase-tools/expo ship fixed transitive versions.
