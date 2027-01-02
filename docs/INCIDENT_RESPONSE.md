# Incident response runbook (Artiva)

For suspected account takeover, payout diversion, credential
guessing, webhook forgery, data exposure or a leaked secret.
Owner first, in this order. Times: note both WAT and UTC for every
step. Do not paste secrets, OTPs or tokens into chat, tickets or
screenshots at any point; rotate anything that was pasted.

Detection that feeds this runbook: hourly aggregate scan
(`backend/src/services/securityDetection.js`, cron minute 35, or
`POST /api/cron/security-detection` with the cron secret) over
`loginLockoutAudit`, `adminAuditLog`, `phoneOtpRateLimits` and
`securityEvents`. Breaches land in `securityAlerts` (deduped per
rule+subject for 6 hours) and are emailed to `SECURITY_ALERT_EMAIL`
via the existing SMTP service when SMTP is configured. When SMTP
or the alert address is unset, alerts are recorded with delivery
`undelivered_unconfigured` and nothing is sent: check the
super-admin Admins and roles screen (detection status) or
`GET /api/admin/security/detection` (super admin only). WhatsApp
is never used for security alerts.

## 1. Preserve (before changing anything)

1. Screenshot or export the detection status and recent alerts
   (`GET /api/admin/security/detection`), and note the rule, count
   and first/last times.
2. Snapshot evidence: run the encrypted backup now, do not wait
   for the nightly cron:
   `BACKUP_ENCRYPTION_KEY=... node backend/scripts/backup-firestore.mjs --out incident-YYYY-MM-DD.enc`
   (docs/LAUNCH_SECURITY.md section 10). Keep the file off-server.
3. Save server logs for the window (cPanel Node app log + access
   log) before they rotate. Audit collections to preserve:
   `adminAuditLog`, `loginLockoutAudit`, `securityEvents`,
   `securityAlerts`, `walletLedger`, `walletWithdrawals`,
   `payments`. They hold hashed IPs/identifiers, masked bank
   before/after and request ids; correlate by request id.
4. Write down what you know, what you suspect, and what is
   unknown. Do not guess scope from one alert.

## 2. Contain

Pick what matches the incident; containment before root cause.

- **Money at risk: pause payouts.** Set `PAYOUTS_PAUSED=true` in
  the backend `.env` on the server and restart the Node app.
  Effect: wallet withdrawal requests take no reservation,
  withdrawal approvals debit nothing (withdrawals stay
  `pending_approval`, rejection still returns credit), escrow
  release and proforma supplier disbursement refuse with
  `503 PAYOUTS_PAUSED`, and every new Paystack transfer is blocked
  centrally. Refunds to clients and reconciliation of transfers
  already pending still work. Manual transfers outside the system
  (guarantee/materials payout records) are NOT blocked by the
  flag: stop making them until cleared. Confirm the pause on the
  detection status (`payouts_paused: true`), then tell support
  payouts are paused, money has not moved.
- **Compromised or suspect admin:** super admin revokes them in
  Admins and roles (`DELETE /api/admin/admins/:uid`): roles are
  removed server-side and refresh tokens revoked, so live tokens
  die on admin routes immediately. Reset their MFA
  (`POST /api/admin/mfa/reset`, super admin code required) so a
  stolen authenticator cannot be reused. Never test or sign in as
  another admin's account.
- **Compromised user account:** suspend via
  `POST /api/admin/safety/users/:uid/suspend` (mutations blocked,
  reads and dispute defence still allowed). For session kill,
  revoke refresh tokens in Firebase Console (Authentication, user,
  revoke sessions) or via Admin SDK `revokeRefreshTokens(uid)`;
  admin routes verify revocation on every request, ordinary
  routes within the token lifetime (about 1 hour).
- **Locked-out legitimate user:** super admin unlocks in Admins
  and roles (phone or email, fresh MFA step-up required). The
  identifier is hashed server-side and never stored plain.
- **Active probing/abuse from one source:** block at the edge
  (Cloudflare/cPanel IP block) using the hashed-IP correlation
  plus access-log IPs; do not block shared NAT ranges blindly.
- **Leaked secret:** treat as compromised even if unused. Rotate
  in section 4 order; a secret pasted in chat is rotated, not
  debated.

## 3. Scope

Answer with audit data, not guesswork:

- Which accounts: `loginLockoutAudit` failures/locks/unlocks by
  subject hash and IP hash; `adminAuditLog` by actor, action,
  before/after (roles, verification, bank destination).
- Which money moved: `walletLedger`, `walletWithdrawals`,
  `payments` escrow states, Paystack dashboard transfers by
  reference (`escrow_release_*`, `wallet_wd_*`, `proforma_*`).
  A bank-destination change shortly before a withdrawal or
  release is the payout-diversion pattern: check
  `bank_destination_changed` rows (masked last4) against the
  payout destination.
- Which data was read: admin audit sensitive exports
  (`export.csv`, ID documents), verification queue access, any
  401/403/404 enumeration pattern in `securityEvents`.
- Start and end times, and whether it is still happening
  (detection status events in the last hour).

## 4. Eradicate and recover

1. Fix root cause locally, test, deploy only on owner approval
   (commit, push and deploy are separate approvals).
2. Rotate every exposed or suspect secret, server `.env` only,
   then restart and verify health:
   - Paystack secret key (dashboard, then env). Webhook secret is
     the same key: signature verification follows automatically.
   - Robase API key and webhook secret; Meta WhatsApp token/app
     secret if set.
   - Firebase service-account key: create new key, deploy, verify,
     delete old key in Google Cloud IAM.
   - SMTP password, `CRON_SECRET`, Turnstile secret, Sentry DSN.
   - Peppers last and with care: rotating `ADMIN_MFA_PEPPER`
     makes stored TOTP secrets undecryptable (every admin
     re-enrols after a super-admin reset; see docs/ADMIN_MFA.md).
     Rotating `OTP_PEPPER` invalidates in-flight OTPs and changes
     lockout/OTP hashes (existing locks clear). Only rotate a
     pepper if it leaked, and plan the re-enrolment window.
3. Force re-authentication where needed: revoke refresh tokens
   for affected users/admins; admins re-verify MFA; users sign in
   again with phone OTP. Password reset mail is Firebase-side.
4. Restore only if data was corrupted or deleted: verify the
   encrypted backup first (`--restore` without `--confirm` is the
   check), then `--confirm`. Restore is merge-set per document;
   reconcile wallet ledger and payments after any restore before
   unpausing payouts.
5. Unpause payouts (`PAYOUTS_PAUSED` unset or `false`, restart)
   only after scope is known, destinations are verified with the
   artisans/clients affected, and pending withdrawals are reviewed
   one by one. Watch the next detection runs.

## 5. Communicate

- Owner first, with counts: accounts, money, data, times, what is
  contained, what is still unknown.
- Affected users: only on owner decision, plain language, what
  happened, what Artiva did, what they should do (sign in again,
  check bank details). Never ask for OTPs, passwords or full bank
  numbers. No public claim beyond what is verified.
- Regulator/payment partner notification (NDPR, Paystack) only on
  owner decision with legal advice where required.

## 6. Learn

- Write the chain that worked (recon clue, first access,
  escalation) as a regression test and, where it is an aggregate
  pattern, a detection rule or threshold change in
  `securityDetection.js`.
- Review thresholds monthly and after every incident: alerts
  nobody reads are not detection. Confirm `SECURITY_ALERT_EMAIL`
  and SMTP are configured so alerts actually arrive.
- Owner standing actions: copy the backup encryption key
  (`~/backups/artiva/.backup-encryption-key`) and
  `ADMIN_MFA_PEPPER` into a password manager off-server; move
  `.enc` backups off-server periodically. Until then backups
  protect against corruption/deletion, not server loss.
