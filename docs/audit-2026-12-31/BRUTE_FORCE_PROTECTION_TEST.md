# Artiva audit 2026-12-31

Base commit ddca597 (main). Local audit only: no deploy, no live payment/OTP/SMS/WhatsApp send, no production load or rollback. Unverified items are marked NOT VERIFIED or BLOCKED.

OTP: max 3/phone/rolling 60min atomic Firestore claim before Robase, IP/account/session independent (ddca597 live, tests cover 4th blocked, rotating IP, concurrency, formatting variants). Per-IP otpLimiter 10/hr + Turnstile (auth.js:126). Login/register/reset authLimiter 30/15min/IP (auth.js:110,210,280); passwords handled by Firebase Auth (no local password storage found). Admin hosts email-only, scoped roles. Gaps: in-memory IP limiters are per-instance (single cPanel instance today; shared store needed if scaled), no account lockout beyond Firebase + limiters, suspicious-login alerting NOT VERIFIED. 10,000-password live test NOT run (would be production attack simulation); controlled evidence is limiter config + unit tests. Verdict: PASS with scaling caveat.
