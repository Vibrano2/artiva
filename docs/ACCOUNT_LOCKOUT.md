# Account lockout + IP rate limiting (login endpoints)

Two layers, always together:

1. **IP rate limiting** (first layer, `backend/src/middleware/security.js`,
   express-rate-limit, keyed on `req.ip` under the existing `TRUST_PROXY`
   setup, one proxy hop, never blanket-trust): `authLimiter` 30/15 min on
   login, email-login, register, reset-password, bootstrap/set-admin-claim;
   `otpLimiter` 10/hour on phone send/verify; `mfaLimiter` 60/hour per
   IP+uid on admin MFA; global `apiLimiter` 300/15 min behind all of it.
2. **Account lockout** (second layer, `backend/src/services/accountLockout.js`):
   stops guessing against one account from any address.

## Lockout policy

- 5 failed credential/code attempts inside a rolling 15-minute window lock
  the account for 15 minutes. A repeat lock within 24 hours escalates to
  30, then 60 minutes (cap). A successful login clears failures and
  escalation.
- Attempts are claimed in a Firestore transaction **before** the credential
  or code is checked, so parallel guesses share one budget and cannot
  exceed the threshold. A claim is released when the attempt was not a
  credential failure (expired code, provider outage).
- While locked, the credential/code is not verified and no SMS or provider
  resource is spent. Response: `429 ACCOUNT_LOCKED` with `retry_after`.
  User-facing copy stays generic ("Too many requests. Please try again
  later."); threshold, window and unlock time are never shown in the app
  or website.
- Storage: `loginLockouts/{hmac}` in Firestore (backend-only, rules deny
  clients). The doc id is an HMAC of `kind:normalizedIdentifier` keyed by
  the existing pepper chain (`OTP_PEPPER`, then `FILE_LINK_SECRET`, then
  `ADMIN_MFA_PEPPER`). Plain phone/email/uid is never stored. Lock events
  are audited to `loginLockoutAudit` with kind and outcome only, no PII.
- Store errors fail closed: `503 LOGIN_UNAVAILABLE` on login endpoints
  rather than silently unlocking. Session restore (`GET /api/auth/me`)
  and ordinary authenticated routes never touch lockout, so a store
  outage or a 429 never logs a signed-in user out.

## Endpoints covered

| Flow | Enforcement |
| --- | --- |
| `POST /api/auth/phone/verify-otp` | Lockout claim keyed by normalized phone before Robase verify; wrong codes count across fresh codes (the per-code 5-attempt cap is unchanged). Success clears. |
| `POST /api/auth/phone/send-otp` | Locked phone cannot trigger an SMS. The strict send cap (max 3 per normalized phone per rolling 60 min across IP/account/session) is unchanged and applies on top. |
| Bank-change OTP (`bank_change` purpose) | Same phone bucket via the shared `phoneOtp` service. |
| `POST /api/auth/email-login` (admin hosts) | Backend-mediated password check: claim first, then Identity Toolkit `signInWithPassword`, then a custom token. Wrong password and unknown email are indistinguishable (`400 INVALID_CREDENTIALS`). |
| `POST /api/auth/login` (token exchange) | Locked email/phone cannot open an Artiva session even with a valid Firebase token. |
| `POST /api/auth/register/client` | Same gate on the token's email/phone. |
| Admin MFA (`/api/admin/mfa/*`) | Existing per-account lock kept as-is: 5 wrong codes = 15-minute lock, transactional, plus `mfaLimiter`. Not duplicated into `loginLockouts`. |
| `POST /api/auth/reset-password` | 501 by design (Firebase sends reset mail client-side); IP-limited. |

Public sign-in remains phone-only; email/password exists only on the
admin/superadmin hosts, and the web client now calls
`POST /api/auth/email-login` first.

## Deploy gate and residual limits

- Set `FIREBASE_WEB_API_KEY` in the server `.env` before deploying the
  frontend: it is the same public web API key already in the frontend
  bundle (project identifier, not a secret). Until it is set,
  `/api/auth/email-login` answers `503 EMAIL_LOGIN_NOT_CONFIGURED` and the
  web client falls back to legacy direct Firebase sign-in so admins are
  never locked out by a missing env value. That fallback is the one
  residual bypass: it exists only while the env is unset, and an attacker
  cannot force it once configured.
- Even with the gate on, a determined attacker can still call Firebase
  Identity Toolkit directly with the public web key and guess passwords
  there; Firebase applies its own throttling, and any token they mint
  still cannot open an Artiva session while the account is locked
  (`/api/auth/login` gate) or pass admin MFA. Fully closing direct
  Identity Toolkit guessing needs Identity Platform blocking functions
  or App Check enforcement on the Firebase project, which is a console
  change, not code.
- Google sign-in (where enabled) is provider-mediated; the
  `/api/auth/login` gate still applies to the resulting session.
- Lockout is per account identifier, not per device. IP limiting remains
  the layer that blunts distributed guessing across many accounts.

## Audit, unlock and detection

- Every confirmed credential/code failure and every lock is audited
  to `loginLockoutAudit` with kind, outcome, hashed subject,
  hashed IP, truncated user agent and request id. Released claims
  (expired code, provider outage) are not failures and are not
  audited as such. Plain identifiers are never stored.
- Super-admin unlock: Admins and roles screen or
  `POST /api/admin/security/unlock` with `{kind, identifier}`.
  Super admin only, fresh MFA step-up required, audited in
  `adminAuditLog` (`account_unlocked`) and `loginLockoutAudit`
  (`unlocked`). The identifier is hashed server-side, never stored
  or echoed plain.
- Hourly aggregate detection over this audit (failures per
  account/IP, locks, OTP abuse, probing, webhook signature
  failures) is documented in docs/INCIDENT_RESPONSE.md.
