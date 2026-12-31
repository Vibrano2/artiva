# Artiva audit 2026-12-31

Base commit ddca597 (main). Local audit only: no deploy, no live payment/OTP/SMS/WhatsApp send, no production load or rollback. Unverified items are marked NOT VERIFIED or BLOCKED.

## Fixed locally (uncommitted)
1. backend/scripts/backup-firestore.mjs: type-tagged encode/decode, legacy Timestamp revival, project-mismatch guard.
2. backend/test/launchSecurity.test.js: backup type round-trip test.
3. backend/src/middleware/security.js: /health exempt from apiLimiter.
4. scripts/package-cpanel.mjs: stale-dist refusal + BUILD-INFO.json git stamp.
5. DEPLOY.md: rollback procedure.
6. docs/audit-2026-12-31/: these 8 reports.

## Not fixed / owner or external
Paystack business upgrade + payout proof; hosting migration + backup/key off-server + restore drill; WhatsApp production setup; real artisan supply + demo removal; invited admin creation; rotate Paystack/Robase keys + scrub history; unbounded query pagination/indexes; frontend/E2E tests; mobile CI audit; guarantee legal review.

## Retest
Backend 334/334 pass. Frontend lint clean. Local load retest after health-limiter fix: 500/500 ok, concurrency 25, 1.7s, 293.8 rps, p50 61ms, p95 281ms (before: 300 ok / 200 x 429).

## Additional fixes from deep security slice
7. backend/src/services/escrow.js: P0 ambiguous release parks RELEASE_PENDING, reference seq advances only on definitive failure.
8. backend/src/services/wallet.js: P0 withdrawal decision re-reads inside lock.
9. backend/src/services/guarantee.js: payout recheck inside lock before wallet grant.
10. backend/src/services/notifications.js + test: WhatsApp webhook signature fail closed without app secret.
Retest: backend 334/334 pass after all fixes.
