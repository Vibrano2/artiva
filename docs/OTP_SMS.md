# Phone-OTP SMS Sign-In

Artiva sends its own SMS verification codes instead of relying on Firebase
phone sign-in (which was not delivering codes). The backend generates a
6-digit code, texts it through an SMS provider, and — once the code
verifies — mints a Firebase custom token for the account that owns the
phone number (creating that account on first sign-in). The same flow
links a phone number to an already signed-in account.

**Off by default.** Until an SMS provider and an OTP pepper are configured
(see below), `GET /api/auth/phone/status` reports `enabled: false`, the
app keeps phone sign-in "coming soon", and send/verify answer honest
503s. Nothing is ever reported as sent that wasn't.

## Owner setup — pick one provider

### Option A: Termii (recommended for Nigeria)

1. Create an account at [termii.com](https://termii.com) and fund the
   wallet (codes are billed per SMS; check current Nigeria pricing in
   the Termii dashboard before funding).
2. Register a **sender ID** (e.g. `Artiva`) in the Termii dashboard.
   Nigeria requires sender ID approval before messages send under that
   name — approval can take time, so start this first. Until it is
   approved, sends will fail at the provider (the API answers
   `502 SMS_SEND_FAILED`, it does not fake success).
3. Copy the API key from the Termii dashboard. It is a secret: server
   `.env` only, never commit it, never paste it in chat.
4. Set in the backend `.env` on cPanel (`api.myartiva.app/.env`):

   ```
   SMS_PROVIDER=termii
   TERMII_API_KEY=<your Termii API key>
   TERMII_SENDER_ID=Artiva
   OTP_PEPPER=<long random string>
   ```

### Option B: KYA SMS

KYA SMS (`route.kyasms.com`) is the alternative already used for the
owner's Benin project, at roughly **8 FCFA per SMS on Benin pricing** —
confirm the current rate and Nigeria delivery/pricing with KYA before
relying on it for Nigerian numbers, and confirm the `Artiva` sender ID
is accepted.

```
SMS_PROVIDER=kyasms
KYA_SMS_API_KEY=<your KYA SMS API key>
KYA_SMS_SENDER_ID=Artiva
OTP_PEPPER=<long random string>
```

### Option C: Generic webhook relay

For any other provider, point Artiva at a small relay you control. The
backend POSTs JSON `{ "to": "+234...", "message": "..." }` to
`SMS_WEBHOOK_URL` (with `Authorization: Bearer SMS_WEBHOOK_TOKEN` when
set) and treats any 2xx as sent. The relay owns the provider call.

```
SMS_PROVIDER=generic
SMS_WEBHOOK_URL=https://your-relay.example.com/sms
SMS_WEBHOOK_TOKEN=<shared secret>
OTP_PEPPER=<long random string>
```

### The pepper

`OTP_PEPPER` keys the HMAC that hashes stored codes. If it is unset,
`FILE_LINK_SECRET` is used as fallback (same pattern as the safety and
support secrets). If **neither** is set, phone sign-in stays disabled —
there is deliberately no per-boot random fallback, so in-flight codes
never silently break on restart. Rotating the pepper invalidates codes
already sent; they expire in 10 minutes anyway, so rotate freely outside
an active incident.

## Switch-on steps

1. Set the provider env + `OTP_PEPPER` in the backend `.env` on cPanel.
2. Restart the Node app in cPanel.
3. Check `GET https://api.myartiva.app/api/auth/phone/status` returns
   `{"success":true,"data":{"enabled":true}}`.
4. **Test with your own number first**: request a code in the app (or
   `POST /api/auth/phone/send-otp` with `{"phone":"0803..."}`), confirm
   the SMS arrives from the expected sender ID, then sign in with it.
   Also test a wrong code and a resend.
5. Watch the provider balance — every code costs money, including
   resends. The per-phone caps below bound abuse, but a funded wallet
   that hits zero turns sign-in into `502 SMS_SEND_FAILED` for everyone.
6. To switch off again, unset `SMS_PROVIDER` (or the provider key) and
   restart; the app falls back to "coming soon" via the status endpoint.

## API

| Endpoint | Auth | Result |
| --- | --- | --- |
| `GET /api/auth/phone/status` | none | `{success, data:{enabled}}` — enabled only when a provider is configured **and** a pepper is available |
| `POST /api/auth/phone/send-otp` `{phone}` | none (+ Turnstile when configured) | `{success, message:"If this number can receive SMS, a code has been sent."}` — identical whether or not the number has an account |
| `POST /api/auth/phone/verify-otp` `{phone, code}` | none | `{success, data:{customToken}}` — find-or-create the Firebase account for the phone, sign in with `signInWithCustomToken` |
| `POST /api/auth/phone/verify-otp` `{phone, code}` | Bearer | `{success, data:{linked:true, phone}}` — links the phone to the signed-in account |

Error codes: `400 INVALID_PHONE` (send only), `400 OTP_INVALID`,
`410 OTP_EXPIRED`, `409 PHONE_IN_USE` (linking a number another account
owns), `429 OTP_COOLDOWN` / `OTP_RATE_LIMITED` /
`OTP_TOO_MANY_ATTEMPTS`, `503 SMS_NOT_CONFIGURED` /
`OTP_NOT_CONFIGURED`, `502 SMS_SEND_FAILED`. Nigerian numbers are
accepted as `+234…`, `234…`, `0…` or bare 10-digit and normalized to
E.164. An invalid Bearer token on verify is a `401`, never a silent
downgrade to sign-in.

## Security properties

- **Codes are never stored or logged in plaintext.** Firestore
  `phoneOtps/{sha256(phone)}` holds only
  `codeHash = HMAC-SHA256(pepper, phone + ':' + code)`, expiry, attempt
  and send counters. The full phone number is not stored either, and
  logs carry last-4 digits only.
- **Short-lived, single-use, single active code**: 10-minute expiry, a
  resend overwrites (invalidating) the previous code, and the doc is
  deleted on success, expiry and lockout.
- **Brute-force bounds**: 6-digit crypto-random code, max 5 verify
  attempts, constant-time HMAC comparison (`crypto.timingSafeEqual`).
- **SMS-cost / spam bounds**: 60-second resend cooldown, max 5 sends per
  phone per rolling hour (claimed transactionally before the provider
  call), the existing per-IP `otpLimiter` (10/hour) on both endpoints,
  and Cloudflare Turnstile on send when `TURNSTILE_SECRET_KEY` is set.
  A provider failure still counts toward the caps, so a dead provider
  cannot be hammered.
- **Enumeration-safe**: send always answers the same message; verify
  failures are generic (`OTP_INVALID` covers wrong code, no pending
  code and malformed input alike).
- **Account safety**: sign-in tokens are Firebase custom tokens minted
  server-side only after code verification; linking checks ownership
  before consuming the code and again at `updateUser`, so a number can
  never be attached to two accounts.

## Implementation

- `backend/src/services/sms.js` — provider adapters (`termii`, `kyasms`,
  `generic`), fail-closed when unconfigured.
- `backend/src/services/phoneOtp.js` — normalization, code lifecycle,
  limits, hashed storage.
- `backend/src/routes/auth.js` — the three endpoints above.
- `backend/test/phoneOtp.test.js` — mocked provider + Firebase Admin +
  in-memory Firestore; run `npm test` in `backend/`.
