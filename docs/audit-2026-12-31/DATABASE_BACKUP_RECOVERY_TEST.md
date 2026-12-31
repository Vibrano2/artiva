# Artiva audit 2026-12-31

Base commit ddca597 (main). Local audit only: no deploy, no live payment/OTP/SMS/WhatsApp send, no production load or rollback. Unverified items are marked NOT VERIFIED or BLOCKED.

Encrypted AES-256-GCM daily backup, 14-day retention, mode 600 outside docroots (backup-cron.sh, docs/LAUNCH_SECURITY.md:163-168). Crypto round-trip/tamper/wrong-key tested. FOUND+FIXED: Timestamp/GeoPoint/Bytes/Reference type loss on restore; legacy {_seconds,_nanoseconds} maps now revive; project-mismatch restore now refused without explicit flag. RPO best case ~24h if cron succeeding (no failure alerting: NOT VERIFIED). RTO NOT VERIFIED: no staging restore drill evidence in repo. Uploads + Firebase Auth users not covered. Key + backups on same expired/grace host: off-server copy owner action, NOT VERIFIED. Verdict: FAIL until off-server copy + staging restore drill proven.
