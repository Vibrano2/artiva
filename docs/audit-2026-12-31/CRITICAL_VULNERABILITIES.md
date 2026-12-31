# Artiva audit 2026-12-31

Base commit ddca597 (main). Local audit only: no deploy, no live payment/OTP/SMS/WhatsApp send, no production load or rollback. Unverified items are marked NOT VERIFIED or BLOCKED.

No P0/critical code vulnerability confirmed open at ddca597.

High:
- H1 Backup restore Timestamp corruption: FIXED locally, test pass.
- H2 Backup + key on expiring host, off-server copy NOT VERIFIED: owner action, launch blocker.
- H3 Paystack starter business cannot pay third parties: withdrawals fail safely (credit returned), launch blocker until business upgraded + balance funded.
- H4 No rollback procedure: FIXED locally (docs + BUILD-INFO stamp), drill NOT VERIFIED.
Historical: committed Paystack test secret in git history, rotate/scrub owner action NOT VERIFIED; exposed Firebase key deleted 2026-12-29 per owner record; Paystack/Robase values printed in internal tool output 2026-12-30, rotate both (owner action).

## Deep security slice (121 relevant tests pass)
P0-1 escrow release ambiguous-transfer retry could double-pay (new reference per attempt, any error reset to HELD): FIXED locally. Reference sequence now advances only after definitive failure; ambiguous outcome parks RELEASE_PENDING for reconciliation.
P0-2 wallet withdrawal approve/reject stale-read race could pay + restore credit: FIXED locally, re-read inside lock before provider call.
P1 open: revoked admin stale-claim authority on some requireAuth routes; admin password login bypasses backend limits, no MFA/App Check in repo; job artisan/price + cancel races vs payment confirmation. P1 guarantee payout race FIXED locally (recheck inside lock).
P2 open: Pro superseded checkout stranded; webhook processing failures acked 200, dispute/refund/reversal lifecycle incomplete; bank-change step-up/limiters; org invite phone spoof via unverified body phone; suspension not central; orphan-cleanup script unsafe with --apply; secondary idempotency races. P2 WhatsApp webhook fail-open FIXED locally (fail closed, signed test updated).
No live secret pattern in HEAD/history/frontend; 2 historical test-mode literals in docs/example, confirm/rotate if real.
