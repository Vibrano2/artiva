# Artiva audit 2026-12-31

Base commit ddca597 (main). Local audit only: no deploy, no live payment/OTP/SMS/WhatsApp send, no production load or rollback. Unverified items are marked NOT VERIFIED or BLOCKED.

## Scope mapped
React/Vite web (66 screens), Express backend (29 route files, ~340 handlers), Expo mobile, Firestore, Paystack, Robase OTP. Backend tests 333/333 before fixes, frontend lint clean, CI-placeholder build pass, mobile typecheck + 7/7 tests. npm audit endpoint BLOCKED by registry proxy locally; CI runs `npm audit --omit=dev --audit-level=high` (.github/workflows/frontend.yml:50-51,80-81), Dependabot previously 0 (2026-12-29, not re-verified today).

## Passed controls (evidence)
- Paystack webhook HMAC-SHA512 timing-safe: backend/src/services/paystack.js:229-231 verifyWebhookSignature. Wallet/escrow mutations in Firestore transactions: backend/src/services/wallet.js:186,267,341; escrow.js:478,760,827.
- OTP: 3/phone/rolling 60min atomic claim before provider (ddca597, live), per-IP otpLimiter 10/hr + Turnstile backend/src/routes/auth.js:126, verify attempts capped. authLimiter 30/15min on login/register/reset/bootstrap: auth.js:110,210,280,284.
- CORS allowlist + credentials, helmet CSP default-src 'none': backend/src/middleware/security.js:7-25,126+. JSON body 1mb, raw webhook 256kb: backend/server.js:23-36.
- Uploads: multer size/file limits + fileFilter backend/src/middleware/upload.js:30-33; magic-byte checks per prior audit (NOT re-verified line-level today).
- No dangerouslySetInnerHTML/eval in src/backend/mobile (grep clean). No live secret values in tracked tree (grep: only placeholders, test fixtures, gitignore rules). Historical committed Paystack test secret: rotation/scrub still owner action, NOT VERIFIED closed.
- Admin/superadmin hosts separate, scoped roles server-checked (a025d7e/52000a2); invited Admin account creation pending owner.

## Findings
Deep slice: P0 2 (fixed), P1 4 (1 fixed), P2 10 (1 fixed), P3 4. See CRITICAL_VULNERABILITIES.md.
1. HIGH backup restore corrupted Firestore Timestamps (plain {_seconds} maps). backend/scripts/backup-firestore.mjs exportCollection/main. FIXED locally: type-tagged encode/decode + legacy revival + project-mismatch guard, test added.
2. HIGH backups + encryption key on same expired/grace host; off-server copy NOT VERIFIED (docs/LAUNCH_SECURITY.md:163-173). Owner action.
3. HIGH no rollback procedure; manual extract-over-live, no tags/artifacts. FIXED locally in DEPLOY.md rollback section + BUILD-INFO.json stamp in package script. Rollback drill NOT VERIFIED.
4. MEDIUM stale dist could be packaged silently. FIXED: package-cpanel.mjs refuses dist older than src, stamps git SHA.
5. MEDIUM /health counted against 300/15min apiLimiter (local load test: 500 req, 300 ok, 200 x 429). FIXED: health skipped in limiter. Health still shallow (no Firestore check) backend/server.js:37-45.
6. MEDIUM unbounded scans: artisans list/matching/admin jobs/chat history read whole collections (routes/artisans.js:183-226, services/matching.js:75, routes/jobs.js:160, routes/chat.js:125). Fine at 6 DEMO, cost/latency risk at scale. Not fixed (needs indexes/pagination design).
7. MEDIUM no frontend/E2E tests; backend tests use FakeFirestore, real Firestore rules/index behaviour NOT VERIFIED.
8. LOW dead logo weight ~2.7MB in dist, 182KB favicon; mobile no audit step in CI; i18n/pwa checks not in CI.
9. BLOCKED launch items: Paystack starter business blocks third-party payouts (withdrawals fail, credit returned), hosting expired/grace, WhatsApp production setup incomplete, 0 real artisans (6 DEMO), invited admin pending, guarantee legal review pending.

## Performance / load (local only)
Initial JS+CSS ~660KB raw / ~189KB gzip, 62 lazy screens, Firestore client lazy. Local load: GET /health 500 requests, concurrency 25, 7.3s, 68.5 rps, p50 202ms p95 1126ms, 300 ok / 200 rate-limited (finding 5, now fixed; retest in remediation). Production load NOT run.

## Mobile widths
Code evidence only, visual NOT VERIFIED: viewport meta, breakpoints sm/md/lg, 44px targets, 16px inputs, overflow-x-auto tables, body overflow-x hidden. Risks at 320px: 6-across trade grid, 4-across stat grids, min-w-[340px] analytics table scrolls. Tablet/desktop usable, admin desktop UX NOT VERIFIED.
