# Admin MFA (TOTP two-factor authentication)

Admin and super-admin accounts must use an authenticator app code
(TOTP, RFC 6238: SHA-1, 6 digits, 30-second period). Scoped admins
(admin.myartiva.app) and the super admin (superadmin.myartiva.app)
enrol separately, each on their own account. The mobile app has no
admin surface and is unaffected.

## How the gate works

- Enrolment first, then mandatory. When a pepper is configured (see
  below), every admin API route checks MFA after the role check. An
  admin who has not enrolled yet can reach only `/api/admin/mfa/*`,
  so first sign-in goes straight to setup instead of a lockout.
- After enrolment, each Firebase sign-in needs one code. Verifying
  mints an MFA session token (8 hours, bound to that sign-in) that the
  frontend keeps in sessionStorage and sends as `X-Admin-Mfa`.
- Sensitive mutations need a fresh verify within 15 minutes: admin
  role assign/revoke, wallet actions, proforma approve/reject, refund
  requests and payment refunds, guarantee payouts/adjustments,
  materials order payouts.
- Recovery codes: 10 one-time codes issued at enrolment, stored only
  as HMAC hashes, shown once. Regenerating needs a current code and
  kills the old set. Every admin manages their own codes from
  Security settings (`/admin/security`, linked from the dashboard,
  never a panel on the landing page): status, enrolled date, codes
  remaining, session/step-up freshness, copy/download of the new set
  with a saved confirmation before closing, new-authenticator setup,
  and sign out everywhere (revokes only the signed-in account).
- Reset: super admin only, from Admins and roles, proving possession
  with their own current code. There is no MFA-off state: a reset
  admin must enrol again at next sign-in. Every enrol, verify,
  regenerate and reset is written to `adminAuditLog`.
- Abuse limits: 5 wrong codes lock MFA verification for 15 minutes
  (per account, claimed transactionally), TOTP steps cannot be
  replayed, and the MFA endpoints sit behind the auth rate limiter.

## Storage and secrets

- `adminMfa/{uid}` in Firestore, backend-only (rules deny clients).
- The TOTP secret is AES-256-GCM encrypted under a key derived from
  the pepper, bound to the uid, the same pattern as the phone OTP
  service. The plaintext secret is returned exactly once, in the
  enrolment-start response, and is never logged or audited.
- Pepper: `ADMIN_MFA_PEPPER` in the server `.env`, falling back to
  `OTP_PEPPER`, then `FILE_LINK_SECRET`. With no pepper at all, MFA
  is inactive and status reports `configured: false`, so deploying
  the code alone cannot lock anyone out.

## Deploy gate (order matters)

1. Set `ADMIN_MFA_PEPPER` to a long random value in the server `.env`
   only (never chat, never the repo). Note: if `OTP_PEPPER` or
   `FILE_LINK_SECRET` is already set on the server, MFA activates on
   deploy even without `ADMIN_MFA_PEPPER`, so check first.
2. Deploy backend and frontend together. Deploying the backend alone
   gates the old frontend out of admin APIs; deploying the frontend
   alone is harmless (the gate UI reads status and stays clear while
   the backend reports not configured or the session is valid).
3. Immediately after deploy, the super admin signs in at
   superadmin.myartiva.app and completes enrolment before doing any
   other admin work, saving the recovery codes offline. Setup starts
   automatically: scan the QR code (or add the manual key), then
   enter the 6-digit code. A pending setup lasts 30 minutes; if it
   expires or was not saved, the screen fetches a new QR code
   automatically, and "Get a new QR code" restarts it any time.
4. Each scoped admin enrols at their next sign-in on
   admin.myartiva.app. Until they do, they can reach only the MFA
   setup endpoints.
5. Rotating the pepper later makes stored secrets undecryptable:
   every admin would need a super-admin reset and re-enrolment, and
   the super admin would need the env `ADMIN_UID` break-glass path
   plus a reset. Treat the pepper like a signing key: set once, back
   it up offline with the other server secrets.
