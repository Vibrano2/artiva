# Artiva audit 2026-12-31

Base commit ddca597 (main). Local audit only: no deploy, no live payment/OTP/SMS/WhatsApp send, no production load or rollback. Unverified items are marked NOT VERIFIED or BLOCKED.

Double-payment: deterministic references, Firestore transactions (wallet.js:186+; escrow.js:478+), webhook HMAC timing-safe (paystack.js:229-231), idempotent wallet credit/withdrawal replay + self-approval blocked covered in backend tests (333/333). Live proof: real NGN100 fund credited exactly once 2026-12-29. Withdrawals: 2 live NGN100 attempts failed safely, credit returned, Paystack starter-business restriction; payout success NOT VERIFIED and BLOCKED until business upgrade + funded balance. Duplicate webhook replay: covered by tests, live replay NOT run (no live payment in this audit). Verdict: credit side PASS, payout side BLOCKED external.
