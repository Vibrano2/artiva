# Phone-OTP SMS Sign-In (Robase)

Artiva phone sign-in runs on Robase (owner-chosen provider,
2026-12-29), following https://robase.dev/agents.md. Robase
generates, texts and verifies the 6-digit code; Artiva never makes or
stores a code. Once Robase verifies, the backend mints a Firebase
custom token for the account that owns the phone number (creating
that account on first sign-in). The same flow links a phone number to
an already signed-in account, which is how artisan phone verification
works. Public sign-in on myartiva.app is phone-number only (owner
direction, 2026-12-29): no email, password, Google or Apple option.
Email/password remains only on admin.myartiva.app and
superadmin.myartiva.app. Manual pilot artisan onboarding remains a
fallback for an already signed-in account if SMS is unavailable.

**Fail closed.** Until `ROBASE_API_KEY` and an OTP pepper are
configured, `GET /api/auth/phone/status` reports `enabled: false`,
the public app shows phone sign-in as temporarily unavailable, and
send/verify answer honest 503s. There is no public email fallback.
Nothing is ever reported as sent that was not.

**No test mode.** Robase has no test key: every send is live, reaches
a real phone and spends credits. Never send in tests or CI (the SDK
client is mocked there), and ask the owner before any live send.

## Owner setup

1. Create a Robase workspace and top up credits. Nigeria OTP pricing
   is published on the Robase pricing page and `GET /v1/pricing`;
   check it before funding, prices are not quoted here so they cannot
   go stale.
2. Create an API key with scopes `otp:send` and `otp:verify`. It
   starts with `robe_`. It is a secret: server `.env` only, never
   commit it, never paste it in chat.
3. Set in the backend `.env` on cPanel (`api.myartiva.app/.env`):

   ```
   ROBASE_API_KEY=<your Robase key>
   OTP_PEPPER=<long random string>
   ```

   `OTP_PEPPER` keys the encryption of stored Robase otp_ids. If it
   is unset, `FILE_LINK_SECRET` is used as fallback. If neither is
   set, phone sign-in stays disabled, there is deliberately no
   per-boot random fallback. Rotating the pepper invalidates codes
   already sent; they expire in 10 minutes anyway.

Transactional SMS is not wired up: Artiva sends no marketing or
notification SMS (artisan job alerts are WhatsApp, clients get push,
email and in-app). Robase transactional SMS also needs an approved
sender ID requested by a human in the dashboard; OTP is not affected
by that.

## Switch-on steps

1. Set `ROBASE_API_KEY` (and `OTP_PEPPER` if not relying on
   `FILE_LINK_SECRET`) in the backend `.env` on cPanel.
2. Restart the Node app in cPanel.
3. Check `GET https://api.myartiva.app/api/auth/phone/status` returns
   `{"success":true,"data":{"enabled":true}}`.
4. **One live check, owner-approved, own number only**: request a
   code in the app, confirm the SMS arrives, sign in with it. Also
   test a wrong code and a resend. Stop there, do not send again to
   "make sure".
5. Watch the Robase credit balance. Every code costs credits,
   including resends; an empty balance answers
   `503 SMS_NOT_CONFIGURED` to users and logs
   `type=insufficient_credits` server-side.
6. To switch off again, unset `ROBASE_API_KEY` and restart; public
   sign-in becomes unavailable via the status endpoint until SMS is
   restored. Admin email sign-in is unaffected.

## API

Artiva endpoints (unchanged contract for web and mobile):

| Endpoint | Auth | Result |
| --- | --- | --- |
| `GET /api/auth/phone/status` | none | `{success, data:{enabled}}`, enabled only when a Robase key and a pepper are configured |
| `POST /api/auth/phone/send-otp` `{phone}` | none (+ Turnstile when configured) | `{success, message:"If this number can receive SMS, a code has been sent."}`, identical whether or not the number has an account |
| `POST /api/auth/phone/verify-otp` `{phone, code}` | none | `{success, data:{customToken}}`, find-or-create the Firebase account for the phone, sign in with `signInWithCustomToken` |
| `POST /api/auth/phone/verify-otp` `{phone, code}` | Bearer | `{success, data:{linked:true, phone}}`, links the phone to the signed-in account |

Error codes: `400 INVALID_PHONE` (send only), `400 OTP_INVALID`,
`410 OTP_EXPIRED`, `409 PHONE_IN_USE` (linking a number another
account owns), `429 OTP_COOLDOWN` / `OTP_PHONE_RATE_LIMIT` /
`OTP_RATE_LIMITED` (provider) / `OTP_TOO_MANY_ATTEMPTS`,
`502 SMS_SEND_FAILED` /
`OTP_VERIFY_FAILED`, `503 SMS_NOT_CONFIGURED` / `OTP_NOT_CONFIGURED`.
Nigerian numbers are accepted as `+234…`, `234…`, `0…` or bare
10-digit and normalized to E.164. An invalid Bearer token on verify
is a `401`, never a silent downgrade to sign-in.

Robase calls (server only, official `@robasedev/sdk`, `maxRetries: 0`
because the user is waiting):

- Send: `otp.send({phone_number, code_length: 6, ttl_seconds: 600})`
  with a deterministic `Idempotency-Key` per claimed send slot, so a
  retry of the same slot cannot double-send or double-charge. The
  response `id` is stored encrypted; the code is never returned.
- Verify: `otp.verify({otp_id, code})`. A wrong code with attempts
  left resolves `valid: false` and the user can try again. Terminal
  states throw `otp_expired` / `otp_already_verified` /
  `max_attempts_exceeded` (HTTP 409) and are mapped in one function
  keyed on `error.type`, never on message prose. Account blockers
  (`insufficient_credits`, `unauthorized`, `kyc_required`, suspended,
  missing scope, country not enabled) log by type server-side and
  answer generic `503 SMS_NOT_CONFIGURED`; `rate_limited` answers
  `429 OTP_RATE_LIMITED` with the Retry-After seconds in details.

## Webhooks

`POST https://api.myartiva.app/api/webhooks/robase` receives Robase
delivery-status events. Owner setup: in the Robase dashboard under
Webhooks, set that endpoint URL and copy the signing secret into
`ROBASE_WEBHOOK_SECRET` in the backend `.env` on cPanel, then restart
the Node app. The secret is server-only, never commit it or paste it
in chat. Until it is set the endpoint answers `503` and processes
nothing; a bad signature answers `401`.

Handled events: `otp.sent`, `otp.delivered`, `otp.verified`,
`otp.expired`, `otp.failed`, `sms.sent`, `sms.delivered`,
`sms.failed`, `sms.blocked`, `sms.batch.completed`, `sms.batch.held`,
`credit_balance.low`, `credit_balance.exhausted`,
`credit_balance.topped_up`. Unknown future events are acked and
recorded, never acted on.

How it works (agents.md section 8): the route is mounted before the
JSON parser with a raw body, the hex HMAC-SHA256 of those exact bytes
is compared to `X-Robase-Signature` in constant time, and only then
is the JSON parsed. There is no event id, so deliveries dedupe on
`event` + `data.id` (credit events: `event` + `workspace_id` +
timestamp); a replay acks `200 {received:true, duplicate:true}` and
processes nothing twice. Storage failures answer `500` so Robase
retries, with the dedupe claim rolled back first.

Records land in Firestore `robaseWebhookEvents/{dedupeHash}` plus an
`adminAuditLog` entry, hashes only: `data.id` and the phone number
are sha256-hashed, phone last-4 kept for support, no code exists in
the payload and none is stored. OTP events update `deliveryStatus`
on the matching `phoneOtps` send record (matched by `otpIdHash`);
they never delete the OTP or mark a phone verified, sign-in still
requires entering the code. Credit-balance events are audit-logged
so a low or exhausted balance is visible server-side.

## Security properties

- **Codes are never generated, stored or logged by Artiva.** Firestore
  `phoneOtps/{sha256(phone)}` holds the Robase otp_id AES-256-GCM
  encrypted under a pepper-derived key, bound to the phone hash and
  purpose `phone_auth`, plus expiry, attempt and send counters. The
  full phone number is not stored, and logs carry last-4 digits only.
- **Short-lived, single-use, single active OTP**: 10-minute expiry, a
  resend replaces the stored otp_id (the old code can no longer
  verify through Artiva), and the doc is deleted on success, expiry
  and lockout.
- **Brute-force bounds**: max 5 verify attempts, claimed
  transactionally before the Robase call so parallel guesses each
  burn an attempt; Robase enforces its own attempt limit too.
- **SMS-cost / spam bounds**: 60-second resend cooldown, strict max
  3 sends per normalized E.164 phone per rolling 60 minutes
  regardless of IP, account, session or device. Request timestamps
  live in `phoneOtpRateLimits/{sha256(phone)}` (last-4 only, blocked
  count and last blocked time kept for review), separate from the
  active OTP doc so verification cannot reset the counter. The slot
  is claimed in a Firestore transaction before the Robase call, so
  concurrent requests and multiple backend instances cannot exceed
  the cap and blocked requests never spend SMS credit. The 4th
  request answers `429 OTP_PHONE_RATE_LIMIT` with dynamic
  `retry_after` seconds from the oldest in-window request. The
  per-IP `otpLimiter` (10/hour) on both endpoints and Cloudflare
  Turnstile on send when `TURNSTILE_SECRET_KEY` is set remain as
  extra layers. A failed provider send still counts toward the caps.
- **Enumeration-safe**: send always answers the same message; verify
  failures are generic (`OTP_INVALID` covers wrong code, no pending
  OTP, already-verified and malformed input alike).
- **Account safety**: sign-in tokens are Firebase custom tokens
  minted server-side only after Robase verification; linking checks
  ownership before consuming the code and again at `updateUser`, so a
  number can never be attached to two accounts.

## Implementation

- `backend/src/services/robase.js`: official SDK client, fail-closed
  when unconfigured, single `error.type` mapping function.
- `backend/src/services/phoneOtp.js`: normalization, send-slot and
  attempt claims, encrypted otp_id storage, limits.
- `backend/src/routes/auth.js`: the three endpoints above.
- `backend/src/services/robaseWebhook.js` + `backend/src/routes/webhooks.js`:
  signature verification, dedupe, delivery-status linking, audit log.
- `backend/test/phoneOtp.test.js` + `backend/test/robaseWebhook.test.js`:
  mocked Robase + Firebase Admin + in-memory Firestore, no network and
  no key; run `npm test` in `backend/`.
