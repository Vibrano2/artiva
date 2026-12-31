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

## P2 fixes (local, uncommitted, 2026-12-31)
Pro superseded checkout stranded auto-refund (refundOnce claim, reconciliation, notify); Paystack webhook retryable failures return 500 for provider retry, definitive ack 200, Pro dedupe claim released on failure; charge.dispute/refund lifecycle recorded with job chargeback freeze blocking release/refund and finance reconciliations; bank-change step-up (fresh auth_time or bank_change OTP to token phone, purpose-separated OTP, shared per-phone send cap) on wallet/artisan/registration bank saves + resolve limiter + withdrawal payment limiter + frontend OTP field; org invite accept token-verified contact only and transactional claim, artisan registration no longer stamps body phone to users.phone; central suspension gate in requireAuth (mutations blocked, reads/safety/support/dispute exempt) + refresh-token revoke on suspend; orphan cleanup fail-closed (read failure aborts, zero-reference guard, --confirm=DELETE_ORPHANS, symlink skip, per-run cap); bounded scans (artisans/matching/admin 1000 cap + offset/truncated, admin jobs newest 1000, chat paged 200/500 with before cursor).
Tests: backend/test/p2Fixes.test.js (8 tests). Remaining P2-adjacent owner/external: 24h bank-change cooling-off decision, chargeback-loss finance handling, scan indexes/pagination beyond caps at scale.

## P3 fixes (local, uncommitted, 2026-12-31)
Dead logo weight: vite pruneDeadPublicAssets removes unreferenced multi-MB brand SVGs (artiva-logo*.svg, logo/SVG/, duplicate favicon.svg) from dist only, repo variants kept per owner decision; referenced public/logo.svg shrunk 182KB to 21KB (400px mark embed, same URL/brand). CI: mobile job added (npm ci, typecheck, tests, audit high) and i18n+PWA checks added to frontend job after build; check-pwa asserts dead assets absent from dist and logo.svg under 64KB. Tests: backend 351/351, frontend lint clean, build pass, i18n 615x5, PWA OK, mobile typecheck + tests pass.
