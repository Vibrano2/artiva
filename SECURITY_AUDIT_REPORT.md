# Artiva Security Audit Report

Date: 2027-01-02. Scope: Artiva only, repo at `dafec5f` plus local uncommitted work. Method: static audit of web, mobile, backend, rules, CI, scripts and docs, plus local tests. No live login, SMS, payment, credential attack or exploitation was performed. No secret values appear in this report.

## Executive summary

Artiva's foundations are strong: backend-enforced auth and ownership, deny-by-default Firestore rules, deny-all Storage rules, admin MFA, account lockout with IP rate limiting, strict silent OTP limits, webhook signature checks, upload magic-byte sniffing, and no committed live secrets found in the current tree.

This audit found and fixed locally the main gaps: admin authority leaking into ordinary routes without MFA or revocation checks, ordinary sessions ignoring revocation and lockout, blind SSRF through web-push endpoints, racy PIN/arrival-code attempt caps, weak production config validation, unkeyed identifier hashes, token-bearing log lines, and a set of medium and low hardening items.

Severity counts, deduplicated across the three audit slices:

| | Critical | High | Medium | Low |
|---|---|---|---|---|
| Before fixes | 0 | 7 | 17 | 14 |
| After local fixes | 0 | 3 | 7 | 8 |

Every remaining High is an owner/console action, not a code fix: backup survival off-server, verifying rotation of a historically exposed Firebase service-account key and deployed rules state, and Firebase App Check or blocking functions for direct Identity Toolkit guessing. The code fixes are local and uncommitted, so nothing here is live until the owner approves commit, push and deploy.

Verdict: **not yet production-ready as a deployed state.** The local code is ready for owner review and a controlled deploy. Production-ready requires the deploy checklist below plus the owner actions, especially backup off-server copies and key-rotation verification.

## Architecture assessed

- Web: React/Vite, separate admin and superadmin hosts, phone-only public auth, email admin auth.
- Mobile: Expo React Native, package `app.myartiva.mobile`, no WebView, admin excluded.
- Backend: Node/Express on cPanel, Bearer-token API, no cookies set anywhere, so cookie-flag hardening does not apply.
- Data/auth: Firestore and Firebase Auth, project `thematic-grin-482015-a3`. There is no SQL, no row-level security and no Argon2 to assess; Firebase Auth hashes passwords, Firestore rules deny clients except own-notification read and mark-read, Storage rules deny all client access, and the backend Admin SDK is the only data path.
- Providers: Paystack payments, Robase phone OTP. Parked items (real artisans, Paystack payouts, WhatsApp) were not re-raised as blockers; payout pause and demo labelling state are named only where security-relevant.

Route inventory: 542 registrations. Auth classes: 340 `requireAuth`, 103 `requireAdmin` with scopes, 20 `requireRole`, 4 signed-link, 21 `optionalAuth`, 22 cron-or-admin, 32 public or special. No unauthenticated route was found returning another user's private record. Ownership checks were verified across jobs, quotes, catalogue, wallet, chat, files, disputes, guarantee, organisations, materials, recurring plans, support and notifications, with the exceptions fixed or listed below. This audit added `POST /api/auth/logout-all`.

## Findings and fixes implemented locally

### High, fixed

1. Admin bypass without MFA or revocation. Ordinary routes granted admin powers from claims while `requireAuth` skipped `checkRevoked` and the MFA gate. Fix: `requireAuth` and `optionalAuth` verify with `checkRevoked: true`; admin authority is re-resolved from `adminUsers` and stripped unless a valid MFA session is presented, leaving only participant access; audit-on-finish attaches when admin authority is active. Files: `backend/src/middleware/auth.js`, `backend/src/services/adminMfa.js`.
2. Session revocation and lockout bypass. Direct Firebase sign-in minted tokens accepted everywhere, and no sign-out-everywhere existed. Fix: revoked-token check on all authenticated routes, lockout check on all mutations by email and phone, new `POST /api/auth/logout-all` revoking refresh tokens, direct-sign-in fallback removed from the admin web login, Turnstile added to email-login. Files: `backend/src/middleware/auth.js`, `backend/src/routes/auth.js`, `src/screens/AuthScreen.jsx`. Residual: direct password guessing against Identity Toolkit still needs App Check or blocking functions, owner console action.
3. Blind SSRF via web-push endpoint. Any https URL was accepted and later POSTed to with VAPID headers. Fix: allowlist of real push hosts (FCM, Mozilla, Apple, Windows notify), no credentials, port 443 only, re-validated at send time so legacy rows are covered. File: `backend/src/services/push.js`.
4. Production config fail-open. Validation was narrow and skipped entirely if `NODE_ENV` was mistyped. Fix: live Paystack key with non-production `NODE_ENV` refuses boot; production requires valid Paystack format, Firebase credentials and project, `FIREBASE_WEB_API_KEY`, `FILE_LINK_SECRET` and pepper at least 32 chars, `CRON_SECRET`, `ADMIN_UID`, `TRUST_PROXY`, https `FRONTEND_URL`, https-only CORS origins. File: `backend/src/config/env.js`.
5. Reversible identifier hashes. IP hashing fell back to plain SHA-256 and phone hashing was unkeyed. Fix: IP hash is HMAC-only and null without a pepper, phone hash is HMAC with the pepper, dedicated `SECURITY_HASH_PEPPER` supported and documented. Note: phone-hash doc IDs change once at deploy, resetting in-flight OTP state and the rolling send window once. Files: `backend/src/utils/requestContext.js`, `backend/src/services/phoneOtp.js`, `backend/.env.example`.

### High, owner action still open

6. Backup does not survive server loss. Daily AES-256-GCM Firestore backup exists with 14-day retention, but key and backups live on the same server, uploads and Firebase Auth users are excluded, restore is merge-only, and no restore drill is recorded. Local fix: manual export now writes mode 600. Owner: copy the backup key to a password manager, automate encrypted off-server copies, include `backend/uploads/` and Auth export, run and record a staging restore drill. File: `backend/scripts/backup-firestore.mjs`.
7. Historical exposures unverified closed. Docs record an early committed Paystack test pair and a Firebase service-account key pasted in chat in December 2026, plus rules deploy pending. Current tree scans clean, but live state cannot be proven from code. Owner: verify service-account keys in Firebase console, rotate if the exposed key is live, deploy Firestore and Storage rules, record dates in `docs/LAUNCH_SECURITY.md`. History scrub only with explicit owner approval.

### Medium, fixed

- MFA step-up list missed major money and privilege actions. Now every non-GET admin mutation requires fresh MFA unless allowlisted (support reply, support note, help articles). `backend/src/services/adminMfa.js`.
- Completion PIN and arrival-code attempt caps were racy under parallel guessing. Both now claim attempts inside Firestore transactions before comparing. `backend/src/services/customerCore.js`, `backend/src/services/safety.js`.
- Finance admin could grant wallet credit to self, repeatably. Self-grant blocked and a per-actor daily aggregate cap added. `backend/src/routes/admin.js`.
- Verified artisan could change trade, NIN or name by re-registering and keep verification. Now blocked with `REVERIFICATION_REQUIRED`. `backend/src/routes/artisans.js`.
- Admin invites never expired. New invites expire in 7 days; expired invites are deleted and audited. Revoke now writes the record before claims and token revocation. `backend/src/services/adminUsers.js`.
- Invited artisans and org viewers saw exact location, client IDs, payment reference, signed photo links and history. Redacted job view added and used in quote and catalogue inboxes and org viewer lists. `backend/src/utils/helpers.js`, `backend/src/services/quotes.js`, `backend/src/services/catalogue.js`, `backend/src/services/organizations.js`.
- Error log printed full URL including signed-link signatures and token paths; logger had no redaction. Logger now scrubs bearer tokens, signed-link params, secret keys and emails, redacts sensitive meta keys, and the server logs path plus request ID only. `backend/src/utils/logger.js`, `backend/server.js`.
- Health endpoint disclosed environment and uptime. Now returns status and timestamp only. `backend/server.js`.
- CI had no secret scanning or dependency updates. Gitleaks job and Dependabot config added. `.github/workflows/frontend.yml`, `.github/dependabot.yml`. Unverified until CI runs after push.
- CORS example omitted admin origins. Example now lists all four https origins and production validation rejects bad entries. `backend/.env.example`, `backend/src/config/env.js`.
- BYOK HTTPS check trusted spoofable `x-forwarded-proto`. Now uses Express trust-proxy-aware `req.secure` only. `backend/src/routes/jobHelper.js`, `backend/src/routes/allPages.js`.
- Detector could be flooded and dropped events never alerted. Scans are newest-first and capture drops now raise a `security_capture_dropped` breach. `backend/src/services/securityDetection.js` (detection stack file, extended).
- CSV formula injection in org statement export. Guard added there and strengthened with leading-space variant in admin analytics. `backend/src/services/organizations.js`, `backend/src/services/adminAnalytics.js`.
- Upload gaps: unbounded multipart fields, inline PDFs, EXIF stripping missing on some evidence routes. Central limits, PDF attachment disposition, and central EXIF/XMP/GPS stripping for every image upload. `backend/src/middleware/upload.js`.
- Signed file links accepted legacy no-`iat` links with no TTL cap and were cacheable. Legacy links rejected, TTL and future-`iat` bounded, uploads served `private, no-store` with `nosniff`. `backend/src/utils/fileLinks.js`, `backend/src/middleware/upload.js`.
- Audit rows could be overwritten by caller details and stored plain actor email. Core fields now win and actor email is masked. `backend/src/services/adminAudit.js`.
- Dangerous JSON keys (`__proto__`, `constructor`, `prototype`, `$`-operators) now rejected in body and query; urlencoded parser no longer uses extended mode. `backend/src/middleware/security.js`, `backend/server.js`.

### Medium, still open

- Signed file links are still bearer capabilities without single-use grant records or per-access audit. TTL is 5 minutes with a revocation knob; grant records are the next step.
- Super-admin invite acceptance and first MFA enrolment are trust-on-first-use. Invite expiry is fixed; acceptance confirmation is not built.
- Suspension still allows all reads and broad prefix exemptions. Mutations, revocation and the central gate hold; exact-route exemptions and sensitive-read blocking remain.
- Token storage: web cached profile no longer stores email or phone and logout clears cached user and MFA token, but Firebase web persistence is still IndexedDB/localStorage and mobile persistence is still AsyncStorage. SecureStore-backed mobile persistence needs evaluation, not a rushed swap.
- Rules have no emulator tests; only rules-text assertions. Deploy state is owner verification, item 7 above.
- Detector capture is still per-process and bounded; dropped events now alert, but a sustained flood can still dilute per-IP thresholds.
- Alert delivery still needs owner `SECURITY_ALERT_EMAIL` plus SMTP at deploy, otherwise alerts record undelivered honestly.

### Low, fixed

- Request ID sanitized to a bounded pattern, else UUID generated.
- HTTPS redirect host allowlisted to Artiva hosts.
- Public artisan and catalogue search rate-limited; cron routes rate-limited; promo validation rate-limited per user.
- Backend `Permissions-Policy` header added; helmet CSP, HSTS, frame deny, no-referrer already present. Frontend `.htaccess` already carries HSTS, CSP, frame deny, referrer, permissions and COOP.
- Artisan profile name, services and location inputs capped and normalized to allowlisted fields.
- Support-role admin can no longer suspend another admin; super admin required.
- Push click URL rejects protocol-relative and backslash forms.
- Packaging refuses a dirty tree by default and stamps dirty state; package filter also excludes credential files, keystores, encrypted backups and SSH keys. `scripts/package-cpanel.mjs`, `scripts/cpanel-package-lib.mjs`.
- Env example documents previously undocumented variables.

### Low, still open

- Push subscription takeover by endpoint knowledge, support guest token rotation, account-deletion execution after grace, bank-change fresh-auth window without OTP, canary accounts, frontend CSP narrowing, action SHA pinning in CI, and mobile sign-out push-unregister ordering. Each is bounded by existing controls and listed for the next hardening batch.

## Already-covered controls verified

No `dangerouslySetInnerHTML`, `innerHTML`, `eval` or `new Function` in web or mobile; no backend command execution; no SQL or operator-object passthrough; mass assignment allowlisted; no `new RegExp` ReDoS surface; outbound calls go to fixed provider hosts apart from the fixed push SSRF; uploads use MIME allowlist, magic bytes, random names and private storage; OTP, MFA and lockout limits are transactional; passwords go only to Firebase over TLS and are never stored or logged; public artisan views strip phone, bank, NIN and street location; pagination and scans are bounded; CORS is an exact allowlist; trust proxy is never blanket-true; body limits are 1 MB JSON and 256 KB webhook raw.

## Tests and evidence

- Backend: 466/466 tests pass, including 13 new regression tests in `backend/test/securityHardening.test.js` covering revoked tokens, admin-without-MFA authority stripping, optional-auth downgrade, MFA sensitive classification, dangerous keys, request ID, push SSRF allowlist, log scrubbing, signed-link `iat`, redacted job view, production config fail-closed, keyed IP hash and limiter wiring. Backend syntax check 163/163 files.
- Frontend: lint clean, production build clean with CI placeholder config.
- Mobile: typecheck clean, 64/64 tests pass.
- Secret scans: tracked tree and built `dist/` show 0 private-key blocks, 0 live Paystack-shaped keys, 0 GitHub tokens, 0 AWS keys. Generic secret-pattern hits are test fixtures only. Git history sensitive filenames: none found. `.env` files are gitignored; examples hold placeholders only.
- Dependencies: online `npm audit` is blocked in this environment by registry policy (403), so no live verdict is claimed. Offline audit reports 0 vulnerabilities in frontend, backend and mobile, which is cache-based evidence only. CI runs online production audit at high level for all three packages; Dependabot and gitleaks are added but unverified until CI runs.
- `git diff --check` clean.
- Backup procedure was reviewed in code only; no live data was touched and no restore drill is claimed.

## Files changed

Local working tree: 60 paths before this report, 61 with it. That is the pre-existing detection and incident-response stack, 30 files built earlier on `dafec5f` and preserved, plus 30 new security-hardening paths on top, plus this report. Several files carry both stacks, notably `backend/server.js`, `backend/src/routes/admin.js`, `backend/src/routes/artisans.js`, `backend/src/routes/cron.js`, `backend/src/services/adminAudit.js` and `backend/src/services/adminMfa.js`, so the stacks should be committed together or split carefully by hunk, not by file.

## Manual owner actions

1. Verify and rotate the historically exposed Firebase service-account key if still live; rotate Paystack and Robase keys exposed in earlier internal output; confirm rules deployed for project `thematic-grin-482015-a3`.
2. Enable Firebase App Check enforcement or Identity Platform blocking functions to close direct Identity Toolkit guessing.
3. Copy backup encryption key and `ADMIN_MFA_PEPPER` off-server into a password manager; set up encrypted off-server backup copies including uploads; run a staging restore drill.
4. At deploy, set `SECURITY_ALERT_EMAIL` and SMTP so detection alerts deliver, and confirm `TRUST_PROXY=1`, `FILE_LINK_SECRET`, `CRON_SECRET`, `FIREBASE_WEB_API_KEY` and pepper values in server env by presence only.
5. Hosting migration from the expired Namecheap plan with a delta backup at cutover.
6. Correct `google-services.json` from `thematic-grin-482015-a3` and FCM V1 key in Expo Credentials for push; Play keystore custody.
7. Full legal Terms and Privacy text approval before public launch claims.

## Production deployment checklist

1. Owner approves commit and push of the combined local stack; CI must pass, including the new gitleaks job and online npm audit.
2. Back up server backend and frontend first, mode 600, gzip-verified, check inode quota.
3. Confirm required env presence on the server, names only, including alert email and SMTP.
4. Deploy backend and frontend through `npm run package:cpanel` from the clean committed tree; packaging now refuses dirty trees. Preserve live `.env`, service key, uploads and both `.htaccess` files; assets 755, files and index 644.
5. Verify live: health, apex, admin and superadmin 200 with new bundle, phone OTP status enabled without sending SMS, email-login validation error on bad shape, unauthenticated `/api/auth/me` and MFA status 401, payout pause state as intended.
6. Owner signs in to admin and superadmin and confirms MFA still works; do not reset MFA.
7. Watch security alerts and lockout audit for the first day; confirm alert email arrives.
8. Rollback: restore pre-deploy backups and restart the Passenger app if health or auth checks fail.

Next approval step: commit, push and deploy the combined detection plus security-hardening stack.
