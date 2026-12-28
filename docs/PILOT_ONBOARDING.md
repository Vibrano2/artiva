# Manual pilot artisan onboarding

Owner approved 2026-12-28. SMS OTP stays parked; phone sign-in stays
"Coming soon". This path is for a small pilot (owner + colleague full-loop
test), not public artisan launch. Pilot verification is manual, never
claimed as SMS-verified.

## What colleague supplies (in the app, never secrets in chat)
Real name, email (own account), contact phone, trade, Life Camp/Abuja area,
services, years of experience, NIN + ID document, 3-5 work photos, payout
bank account (bank + 10-digit number; account name is resolved by Paystack).
Do not send passwords, NIN, or bank details in chat; enter them only in
Artiva.

## Steps
1. Colleague: open myartiva.app, sign up / sign in with email or Google
   (own email, not admin@myartiva.app).
2. Colleague: Become an Artisan / artisan registration. Pilot form shows
   because phone sign-in is coming soon. Complete contact details, trade
   profile, identity and payout, submit. Profile lands **pending**;
   no jobs, no verified badge yet.
3. Owner: call or WhatsApp the colleague on the submitted phone. Confirm
   the person, trade, area, and ID/NIN details match the submission.
4. Owner: sign in at superadmin.myartiva.app (admin account only for
   approval, never for test bookings), open Admin Verification Queue.
   Pilot card is labelled "Manual pilot registration (not SMS-verified)".
   Tick both attestations (phone checked, ID/NIN checked), then Approve.
   Approval is audit-logged with method `manual_pilot`, approver, time.
   Self-approval is blocked.
5. Colleague refreshes: verified badge shows, profile appears in Find
   Artisans (real name/trade, 0 ratings/jobs until real work happens).
6. Owner as client: sign in with gadwaytech@gmail.com. Post a job or book
   a catalogue service in Life Camp/Abuja, select/invite the colleague.
7. Colleague accepts in their account. Owner pays through escrow.
   **Paystack is in TEST mode**: use test card 4084 0840 8408 4081,
   any future expiry, CVV 408, PIN 0000, OTP 123456 if asked.
   No real money moves.
8. Chat in the job, colleague marks work complete, owner confirms and
   releases escrow, both leave ratings.
9. Payout check in test mode: verify the release/earnings record and
   transfer status shown in Artiva/Paystack test dashboard. Test mode
   transfers do **not** credit a real bank account. Real payout proof
   needs live keys switched back on by the owner and a small real job.

## Guardrails
- Unverified pilot artisans are blocked from selection/matching like any
  unverified real artisan. Demo artisans are unchanged and stay labelled.
- Only scoped admin/superadmin (support role or super) can approve.
- Before public artisan launch: unpark SMS OTP or keep manual review
  staffed, and remove demo data.
