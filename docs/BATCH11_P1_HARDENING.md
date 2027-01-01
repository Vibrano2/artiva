# Batch 11: P1 detail, top-up, enquiry, hardening

Local stack on Batch 7-10. No deploy yet; backend endpoints below need
the next backend deploy (backup first) before they are live.

## Variation top-up checkout
- `POST /api/jobs/:id/variations/:variationId/topup` (client owner only):
  separate `variationTopups` record, Paystack checkout, 30 min expiry,
  idempotent reuse of an unexpired pending checkout. Amount is the
  variation amount; commission snapshot comes from the main held
  payment (10% Free / 7% Pro), artisan share recorded. No second
  platform fee.
- Approval happens ONLY on backend confirmation: Paystack webhook
  (`artiva_topup_*` references) or `GET /api/payments/verify/:reference`
  where the server re-verifies with Paystack. Exact reference, NGN and
  kobo are enforced; replay is idempotent.
- The main escrow payment, accepted quote and locked job value are
  never changed. Held top-ups accumulate on `job.topupHeldKobo`.
- Paid but no longer acceptable (job closed, dispute opened, variation
  withdrawn): record becomes `paid_unapplied` /
  `refund_reconciliation` for refund handling. Nothing is approved.
- `GET /api/jobs/:id/topups` participants only.
- Payout sending is still paused (Paystack business upgrade); top-up
  held money follows the same payout state as the main payment.
  Release of top-up share with job completion is part of the payout
  work when payouts resume; until then it stays held and recorded.

## Free pre-acceptance enquiry chat
- `POST /api/enquiries/:artisanId/messages`, `GET /api/enquiries`,
  `GET /api/enquiries/thread/:id`, `POST .../messages`, `POST .../close`.
- Listable artisans only (verified or DEMO labelled), paused artisans
  refuse, blocks enforced both ways, contact details blocked (400),
  20 messages/hour/thread and 10 new threads/day per client.
- No booking, no money, no contact exchange. Artisan or client can close.

## Referrals and promotions
- `GET /api/referrals/me/detail`: code, share link, counts, invite
  statuses/dates, credited total. No invited-person PII.
- Reward is server-configured (`REFERRAL_REWARD_KOBO`, owner set
  100000 = ₦1,000). If unset, UI says tracking only, never promises.
- Payment screen now previews promo discount and actually sends the
  promo code to initialize (previously validated then dropped).
  Redemption still claims only at payment confirmation.

## Business / team
- Organisation detail already covered members, roles, spend limits,
  invites, properties, approvals, pool, jobs, analytics, audit and
  monthly statement. Batch 11 adds statement share summary, statement
  line tap-through to the job, held/released per line, and honest
  "summary, not a tax invoice" copy.

## Accessibility
- Shared buttons/chips/inputs/menu rows: roles, labels, selected and
  disabled states, minimum 44-50dp touch targets, font scaling kept
  (button/chip text capped at 1.6x to protect layout).
- Contrast checked against mockup palette: ink on gold 9.37,
  white on teal 5.58, teal on white 5.58, muted on pale 4.90,
  muted on white 5.30, amber on white 5.02, danger on white 4.83,
  on-dark muted on deep teal 10.45. Semantic green darkened
  #16A34A (3.30) to #15803D for text use. All text pairs now >= 4.5.
- Still needs on-device TalkBack/VoiceOver and large-font check.

## Performance
- ListScreen is now a virtualized FlatList (windowing, clipped
  subviews) with client paging, 20 at a time, Show more.
- Avatar images use force-cache. Signed/private media is never
  cached beyond its signed URL lifetime by design.

## Crash / analytics
- `mobile/src/lib/telemetry.ts`: sends nothing unless
  `EXPO_PUBLIC_TELEMETRY_URL` is an https endpoint set at build time.
  Event name, coarse screen, app version only. No IDs, no PII, no SDK.
- Root error boundary with honest recovery copy; crash name reported
  through the same fail-closed path.

## Release hardening checklist
- [ ] Commit, push, CI green (separate approval)
- [ ] Backend deploy with backup first, including uploads folders
- [ ] EAS projectId + Firebase Android app + google-services.json + FCM V1 (owner)
- [ ] Paystack business upgrade, payout proof, webhook secret check
- [ ] WhatsApp production number and templates (Meta)
- [ ] Real artisans onboarded, DEMO removed or kept labelled for test
- [ ] Native-speaker review ha/yo/ig/pcm (new keys are English fallback)
- [ ] On-device: OTP, photos, chat, voice, location, map, push tap,
      top-up test payment, enquiry, TalkBack, large fonts, low-end Android
- [ ] Play keystore, store listing, privacy policy, data safety form
- [ ] Hosting migration off expired plan, delta backup, restore drill
- [ ] Rotate exposed keys, admin MFA, invited admin created

Remaining after Batch 11 is mostly blocked/external (above) plus P2:
AI features, loyalty, enterprise/multi-location, advanced matching.
