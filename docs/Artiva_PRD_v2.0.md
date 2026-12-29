# Artiva Product Requirements Document

Version 2.0 - Live Product, Pilot Supply and Launch Gates Edition
Date: 29 December 2026 | Status: Current, owner approved update
Product: Artiva, verified artisan marketplace, Abuja beachhead (Life Camp)
Live surfaces: myartiva.app, admin.myartiva.app, superadmin.myartiva.app, api.myartiva.app, Expo React Native mobile app (test APK)

## Document control

| Version | Date | Status | Summary |
|---|---|---|---|
| 1.0 to 1.7 | Aug 2026 | Superseded | Business narrative, Abuja beachhead, escrow-lite, rebrand to Artiva, in-app messaging, NIN based artisan signup, full acceptance criteria, API and schema depth |
| 1.8 | Aug 2026 | Superseded | Consolidated single checkout (job value + NGN 500 fee), direct-to-supplier material payout by proforma, Material Supplier stakeholder |
| 1.9 | Aug 2026 | Superseded | v1.8 merged into full v1.7 structure, supplier KPIs, NFR targets, screens, open questions Q12 to Q15 |
| 2.0 | 29 Dec 2026 | Current | Rewritten against the built and live product. Owner decisions after v1.9 are now requirements, not conflicts: guarantee levy, Artiva Pro, catalogue, materials marketplace, WhatsApp notifications, native app, cPanel hosting, email and Google auth, scoped admin roles, manual pilot onboarding, demo data rules. Launch gates, honest status per requirement, measured versus unmeasured NFRs, and security audit closure recorded. |

Status labels used in this document: **Built live** (in production and verified), **Built not proven** (in production, no real end-to-end proof yet), **Partial** (part built or part proven), **Blocked owner** (needs an owner decision, account, key or document), **Future** (not built, planned).

## Changelog: v1.9 to v2.0

| Area | v1.9 position | v2.0 position | Reason |
|---|---|---|---|
| Revenue | NGN 500 client fee + 10% commission only | Adds 1% guarantee levy (cap NGN 50,000, 30-day claim window), Artiva Pro NGN 4,900 per 30 days with 7% commission, referral NGN 1,000 | Owner pricing decisions, live 27 Dec 2026 |
| Artisan subscription | Tested and rejected, not in MVP | Artiva Pro is a live product surface | Owner decision supersedes v1.9 |
| Catalogue | Not in PRD | Fixed-price catalogue, 12 services, 18 add-ons, example prices flagged | Owner activated 27 Dec 2026 |
| Materials | Marketplace Phase 2, no supplier listings in MVP | Materials catalogue live with 8 items and 3 DEMO suppliers, stock unknown, real supplier still required | Owner decision, honest demo caveat |
| WhatsApp | Removed permanently | In-app messaging primary, WhatsApp notifications built, 23 templates ready, Meta setup blocked on account hold | Owner decision |
| Push, referral, disputes | Out of MVP | All built live: web and Expo push, referral, dispute freeze and split | Owner-approved scope expansion |
| Native app | Out, mobile web and PWA only | Real Expo React Native app, all features, test APK built | Owner requirement, not a website wrapper |
| Hosting | Vercel + Firebase Functions | $0 cPanel: frontend docroot, Express API, Firestore, cPanel uploads and cron | Owner cost decision |
| Auth | Phone OTP only, Google visual only | Email/password and Google functional; phone OTP built but parked, shown as Coming soon | SMS provider decision parked by owner |
| Artisan onboarding | Phone OTP, NIN, ID, photos, 24h SLA | Adds manual pilot onboarding: verified email, profile, owner phone and ID attestation in admin queue, audit logged | Unblocks pilot supply without SMS |
| Admin | Single admin by env UID | Scoped multi-admin roles, admin and superadmin subdomains, env UID break-glass only | Built and live |
| Demo data | Not addressed | 6 DEMO artisans and 3 DEMO suppliers, labelled, never verified, bookable for testing only, checkout blocked when live payment keys are active, removal required before real marketing | Owner testing decision with guardrails |
| Brand | Sage Teal #68A9AC, Gold #C9B121, Navy #162D4F | Live palette near-black, teal and gold with owner logo; tagline "Verified. Fast. Protected." retained | Live product is source of truth |
| Security | Targets listed | Audit of 28 Dec 2026: Critical 1, High 5, Medium 11, Low 3, all fixed and live, backend tests 297/297; exposed Firebase key deleted 29 Dec 2026 | Verified closure |
| Backups | Daily backups required, not in place | Daily encrypted Firestore backup scheduled, restore drill passed, encryption key must be copied off-server by owner | Built 28 Dec 2026 |
| Launch gate | 20 to 30 seed artisans before client launch | Gate retained and unmet: real artisans 0. Client site live by owner decision, marketing gate still applies | Honest status, gate not waived |

## 1. Executive summary

Artiva connects homeowners and small contractors in Abuja with verified, available artisans for urgent home repairs. The value proposition is speed and protection: a verified artisan matched fast, payment held in escrow until the client confirms completion, materials paid direct to supplier so the artisan never handles client cash for supplies, and all negotiation and messaging inside the app.

The product is built well beyond the v1.9 MVP and is live. The constraint is no longer features. It is supply and proof: 0 real verified artisans against a launch gate of 20, no completed real job, no real payment yet. Payments run in Paystack test mode by owner decision; live keys exist and are backed up server-side for the switch back. Demo artisans and demo suppliers exist for testing only and are labelled as such everywhere.

| Item | v2.0 position |
|---|---|
| Beachhead | Life Camp (NTA Estate), Abuja; catalogue and demo data are Abuja and Life Camp scoped |
| Phase 2 expansion | Karu and Mararaba, then wider Abuja, only after beachhead proof |
| Seed supply gate | Minimum 20 verified artisans before real client marketing; target 30 across core trades |
| Current supply | 0 real, 6 DEMO (testing only) |
| Client fee | NGN 500 per job, itemised at checkout |
| Guarantee levy | 1% of job value, cap NGN 50,000, 30-day claim window |
| Artisan commission | 10% standard, 7% Artiva Pro |
| Artiva Pro | NGN 4,900 per 30 days |
| Referral reward | NGN 1,000 |
| Revenue targets | v1.9 Q1 targets (NGN 200,000 to 362,500) retained as unproven until real jobs exist |
| Research base | Artisans n=47, customers n=105 (v1.9 primary research, unchanged) |

## 2. Problem statement

Nigeria's informal skilled labour market is fragmented and high-risk for both sides. Clients cannot find a reliable artisan fast in an emergency, artisans ghost after contact, communication goes silent mid-job, and upfront cash payment leaves clients with no recourse. Reliable artisans, in turn, cannot get consistent well-paying leads and carry payment risk after completing work.

Artiva attacks three pain points: trust and attendance (verified identity, availability, ratings from real jobs only), communication (in-app chat, status, notifications), and financial vulnerability (escrow, direct supplier payout, guarantee fund, dispute freeze and split). Ratings, job counts and reviews must only ever come from real completed jobs. Demo profiles show none.

## 3. Goals and success metrics

North star: weekly completed jobs via escrow. Supporting KPIs, all currently unproven because real supply is 0; the admin analytics surface exists to measure them once supply exists.

| KPI | Definition | Target | Status |
|---|---|---|---|
| Time to match | Job post to artisan accept | Under 30 minutes median in beachhead | Built not proven |
| Match conversion | Posted jobs that reach funded escrow | Track weekly, set target after 50 real jobs | Built not proven |
| Completion rate | Funded jobs marked complete and released | 90% or higher | Built not proven |
| No-response rate | Funded jobs auto-refunded for artisan silence in 4 hours | Under 5% | Built not proven |
| Dispute rate | Jobs entering dispute | Under 5% | Built not proven |
| Repeat booking | Clients booking a second job in 90 days | Track from first real cohort | Built not proven |
| Revenue | Fees + commission + levy + Pro | v1.9 Q1 range retained, re-baseline after pilot | Built not proven |
| Supply | Verified available artisans in beachhead | 20 minimum, 30 target | Blocked owner |

## 4. Users and personas

- **Client:** homeowner or small contractor, needs urgent repair, pays by card or transfer through Paystack, wants certainty and recourse.
- **Artisan:** skilled tradesperson, wants consistent leads, fast payout to bank, reputation that compounds. Standard commission 10%, Pro 7%.
- **Material supplier:** sells materials for jobs, paid direct by platform against proforma or materials order, never through the artisan. No real supplier onboarded yet; current suppliers are DEMO.
- **Admin roles:** super admin, support, disputes, finance, catalogue, academy, analytics. Scoped access, audit logged, no self-approval, last super admin cannot be removed.
- **Organisation client:** B2B booker with properties, spend limits and approval flow. Built, not proven with a real organisation.

## 5. Scope

In scope and built: job posting, sealed quotes, catalogue fixed-price booking, matching, consolidated escrow checkout, in-app chat with voice notes, proforma direct supplier payout, materials ordering, scheduling and recurring jobs, favourites and rebooking, referral, promo wallet, guarantee fund and claims, Artiva Pro, trust tiers, safety toolkit, support and help, academy, organisations, public artisan profiles and SEO, email campaigns with consent and suppression, web and mobile push, five-language UI (English, Hausa, Yoruba, Igbo, Nigerian Pidgin; native-speaker review still required), native mobile app, scoped admin.

Out of scope until gates pass: real client marketing before 20 verified artisans, live-money materials fulfilment before a real supplier, phone sign-in before SMS provider is chosen and configured, WhatsApp sending before Meta setup completes, Play Store release before keystore, Play Console account and real assetlinks fingerprint.

Explicitly not claimed: delivery, 24/7 support, insurance cover, verified status for demo or pilot-pending artisans, stock availability for demo materials, ratings or job counts that did not happen.

## 6. User stories (summary)

Client: post a job by trade, location, urgency and description; or book a fixed-price catalogue service; see verified available artisans with real ratings only; pay once, itemised (job value, NGN 500 fee, 1% levy); chat in app after funding; approve materials proforma; mark complete to release; rate 1 to 5 once; raise a dispute that freezes funds; claim on the guarantee within 30 days where eligible.

Artisan: register by pilot manual onboarding now, phone OTP when SMS returns; submit NIN, ID and 3 to 5 work photos; set availability; receive matches and catalogue invites; accept, chat, submit proforma for materials, complete, get paid to bank minus commission; buy Pro for 7% commission; build trust tier from real record.

Admin: verify artisans with attestation where manual, approve proformas, run dispute and guarantee queues, manage catalogue and materials, view analytics, allocate scoped roles by verified email invite, audit every sensitive action.

Supplier: receive direct payout against approved proforma or materials order; confirm stock and fulfilment. Real supplier flow is Partial until a real supplier is onboarded.

## 7. Functional requirements

### 7.1 Authentication and onboarding
Owner direction 2026-12-29: public web sign-in is phone-number only through Robase OTP, with no email, password, Google or Apple option on myartiva.app; email/password remains only on admin.myartiva.app and superadmin.myartiva.app. Phone OTP is built on Robase (Robase generates/verifies codes, encrypted otp_id storage, expiry, attempt and rate limits, fail-closed unavailable state when unconfigured); one owner-approved live OTP proof is still required before announcing it. Artisan registration routes: (a) phone-verified registration through Robase; (b) manual pilot fallback for an already signed-in account if SMS is unavailable, profile with trade, area, services, experience, NIN, ID, work photos, payout bank, lands pending and unverified, admin approves only with phone-checked and ID-checked attestation, audit logged, no self-approval. Unverified real artisans are blocked from listing, selection, matching, quotes and recurring plans. Demo artisans are the single labelled exception for testing.

### 7.2 Matching
Matching filters by trade, availability, verified status and area, ranks by trust tier, priority score, rating and completed jobs from real records. Suspended artisans are excluded everywhere and cannot self-set available. Demo artisans rank below real artisans, carry a DEMO badge, show no rating, reviews, job count or contact details, and auto-accept catalogue bookings only when no real artisan was invited. Demo checkout is blocked when live payment keys are active. Demo data removal is scripted and required before real marketing.

### 7.3 Escrow and consolidated payment
One Paystack checkout collects job value + NGN 500 client fee + 1% guarantee levy, itemised before payment. Money is integer kobo. Escrow states include HELD, RELEASE_PENDING, RELEASED, REFUNDED and dispute-frozen variants; terms are snapshotted at funding. Webhook signature is always verified, fail-closed. Checkout initialise is idempotent; a paid superseded checkout auto-refunds with a reconciliation record and client notification. Refunds are idempotent with deterministic claims and ambiguous-failure reconciliation, never blind re-send. Release and proforma disbursement cannot race: an in-flight disbursement blocks concurrent payout paths. Transfers stay pending until Paystack transfer webhook or verification confirms; failure reverts safely. No-response rule: no artisan message within 4 hours of funding triggers auto-refund and a flag on the artisan record. Current mode: Paystack TEST. Live switch is an owner action with callback and webhook confirmed in live mode.

### 7.4 Messaging and notifications
In-app chat after funding, voice notes, fail-closed translation. No phone reveal in public payloads. Notifications: in-app, email through cPanel SMTP, web push, Expo push in the mobile app. WhatsApp notifications are built with 23 templates and fail closed until Meta app, WhatsApp Business Account, number, token and template approval exist; Meta new-device hold blocked setup in December 2026. Notification failure never blocks the triggering action.

### 7.5 Catalogue
12 fixed-price services and 18 add-ons, Abuja and Life Camp scoped, prices flagged example until owner confirms real pricing with real supply. Booking invites matched artisans; demo auto-accept applies only as in 7.2. Orders snapshot price and scope.

### 7.6 Materials and direct supplier payout
Two paths: (a) proforma: artisan uploads supplier proforma, admin approves, platform pays supplier direct from escrow, zero materials cash to artisan, disbursement capped and race-guarded; (b) materials marketplace: 8 items across 3 DEMO suppliers, stock unknown, example prices, order on a funded job, demo simulation stamped as demo. Real fulfilment requires a real supplier with name, contact, stock process and payout details. Until then materials must not be marketed as orderable for real delivery.

### 7.7 Guarantee, Pro, referral, promo
Guarantee: 1% levy funds the guarantee fund, cap NGN 50,000 per claim, 30-day claim window, eligibility checked, approval and payout are not automatic, payout guard blocks over-balance payment without recorded override. Copy must not promise insurance cover; legal review pending. Artiva Pro: NGN 4,900 per 30 days, commission 7% while entitled. Referral: NGN 1,000 reward on qualifying completion. Promo wallet: platform-funded, append-only, FIFO expiring lots.

### 7.8 Disputes, safety, trust
Dispute freezes release, refund, proforma, completion and cron actions until decided; split settlement supported. Safety toolkit includes blocking, SOS that never notifies the counterparty, emergency contacts. Trust tiers are computed from real records and can demote; demo and unverified profiles carry no tier or badges.

### 7.9 Admin
admin.myartiva.app for scoped admins, superadmin.myartiva.app for super admin only, both noindex and login-gated. Roles: super, support, disputes, finance, catalogue, academy, analytics. Invites require verified email to claim; assign-by-email to an unverified account is refused. Revoked or demoted admins lose access immediately. NIN is masked to last 4 for support, full for super admin only. Email campaign sending is finance or super only. Every sensitive action is audit logged.

### 7.10 Web and mobile experience
Website opens directly on the homepage: no splash, no onboarding gate, no background animations; page motion retained. Professional UI system: shared buttons, cards and inputs, solid colours, 44px minimum tap targets, honest empty, loading and error states with retry. Mobile app is a real Expo React Native app with native look, animated splash and onboarding in the app only, all client, artisan and admin functions, 30-minute inactivity sign-out. Mobile Google sign-in and real push delivery need Firebase Android app configuration and a rebuild. Five UI languages with full key parity; native-speaker review required before marketing in those languages.

## 8. Requirement register and status

| ID | Requirement | Status |
|---|---|---|
| R01 | Job posting trade, location, urgency, description, photos | Built live |
| R02 | Sealed multi-quote flow | Built live |
| R03 | Catalogue fixed-price booking, 12 services, 18 add-ons | Built live, example prices |
| R04 | Matching verified, available, trade, area, priority score | Built live, demo exception labelled |
| R05 | Consolidated checkout job + NGN 500 + 1% levy, itemised | Built live, test mode |
| R06 | Escrow HELD, release minus commission, rating once, duplicate 409 | Built not proven with real money |
| R07 | No-response 4h auto-refund and flag | Built live |
| R08 | Proforma direct supplier payout, zero cash to artisan | Built not proven with real supplier |
| R09 | Materials marketplace ordering and fulfilment | Partial, DEMO suppliers, stock unknown |
| R10 | In-app chat, voice notes, translation fail-closed | Built live |
| R11 | Email and Google auth | Built live |
| R12 | Phone OTP auth and artisan registration | Partial, built and parked, Coming soon |
| R13 | Manual pilot artisan onboarding with attestation | Built live |
| R14 | Admin verification queue, 24h SLA target | Built live, SLA unproven |
| R15 | Scoped multi-admin roles and subdomains | Built live |
| R16 | Dispute freeze and split | Built live |
| R17 | Guarantee fund, claims, cap and window | Built not proven, legal review pending |
| R18 | Artiva Pro subscription and 7% commission | Built not proven with real purchase |
| R19 | Referral NGN 1,000 | Built not proven |
| R20 | Promo wallet FIFO lots | Built live |
| R21 | Scheduling and recurring jobs | Built live |
| R22 | Favourites, rebooking, repeat booking | Built live |
| R23 | Trust tiers and badges from real record | Built live |
| R24 | Safety toolkit, blocking, SOS | Built live |
| R25 | Support, help centre, academy | Built live, academy content seeding partial |
| R26 | Organisations, properties, spend approval | Built not proven |
| R27 | Public profiles, SEO, sitemap | Built live |
| R28 | Analytics events and admin analytics | Partial, event taxonomy alignment open |
| R29 | Web push and Expo push | Partial, mobile delivery needs Firebase config |
| R30 | WhatsApp notifications, 23 templates | Partial, blocked on Meta setup |
| R31 | Email campaigns with consent and suppression | Built live |
| R32 | Native React Native app, all features | Built not proven on owner device at current build |
| R33 | Five-language UI | Partial, native-speaker review required |
| R34 | Demo artisans and suppliers, labelled, live-mode checkout block | Built live, removal before marketing |
| R35 | Daily encrypted backups and restore drill | Built live, key off-server copy blocked owner |
| R36 | Firestore rules and authorised domains | Built live |
| R37 | Security audit Critical to Low closure | Built live, tests 297/297 |
| R38 | 20 verified artisans supply gate | Blocked owner |
| R39 | Real transaction proof end to end | Blocked owner |
| R40 | Real materials supplier | Blocked owner |
| R41 | Paystack live mode switch and small real job | Blocked owner |
| R42 | GTM beachhead partnership and resident launch | Blocked owner |
| R43 | Legal, NDPR and guarantee review | Blocked owner |
| R44 | Play Store release, keystore, assetlinks fingerprint | Blocked owner |
| R45 | NFR measurement to target method | Partial, unmeasured |
| R46 | AI job helper, draft only | Built live |
| R47 | Pitch and demo script for current product | Future |
| R48 | Expansion beyond Life Camp | Future |

Status counts: Built live 25, Built not proven 7, Partial 7, Blocked owner 7, Future 2. Total 48. Rows with a qualifier count under their lead status.

## 9. API specification (live contract summary)

Base: https://api.myartiva.app. Auth: Firebase ID token bearer; admin routes additionally check scoped role and revocation. Money fields are integer kobo where suffixed, with naira mirrors for display. Errors carry a stable code. Webhook: POST /api/payments/webhook, signature always verified, unsigned requests return 401.

Route groups in production: auth (including phone status and OTP), artisans, clients, jobs, catalogue, payments, proforma, materials, chat, disputes, guarantee, pro, referrals, promos, wallet, favorites, recurring, organizations, notifications, support, safety, academy, jobHelper, emailCampaigns, public, admin, cron. The v1.9 API table is superseded by the live route modules in backend/src/routes; any external integration must be written against the live contract and tested in Paystack test mode first.

## 10. Data schema (live summary)

Firestore is the system of record. Core collections include jobs, matches, quotes and quoteInvites, payments, paymentReconciliations, refund claims, proformas, materialsOrders, materialsPayments, materialItems, materialSuppliers, artisanProfiles, privateArtisans, artisanSlugs, catalogueServices, catalogueInvites, messages, notifications, disputes, guaranteeClaims, guaranteeFundLedger, proSubscriptions, proPayments, promoCodes, promoHolds, promoRedemptions, wallet lots, favorites, organizations and org members, properties, invites and approvals, adminUsers, adminInvites, adminAuditLog, consentRecords, marketingSuppressions, analyticsEvents, academy modules, progress and attempts, pushSubscriptions, expoPushTokens, phoneOtps. Public payloads are field-built and privacy-scrubbed: no phone, bank, NIN or internal scores. Firestore rules deny client access except reading and marking own notifications; all other access is backend-only through the Admin SDK. Uploads live on the cPanel backend in a private directory with signed 5-minute links; Firebase Storage has no bucket and is not used.

## 11. Technical architecture

| Layer | Live choice | Notes |
|---|---|---|
| Web frontend | React, Vite, Tailwind, cPanel docroot | myartiva.app, admin and superadmin share the docroot with hostname detection, noindex on admin hosts |
| Mobile | Expo React Native, TypeScript | Real native app, not a wrapper; test APK built, Play release gated |
| API | Node and Express on cPanel, api.myartiva.app | Single instance; per-process rate limits are acceptable at current scale |
| Database and auth | Firestore, Firebase Auth | Project thematic-grin-482015-a3; email, Google and parked phone providers |
| Payments | Paystack, server-initialised checkout | TEST mode now; live keys backed up server-side; callback myartiva.app, webhook api.myartiva.app |
| Email | cPanel SMTP, noreply@myartiva.app | SPF, DKIM, MX present, DMARC p=none, local mail routing |
| Jobs and cron | cPanel cron | No-response refunds, backups daily 03:23, retention 14 days, encrypted AES-256-GCM |
| DNS and TLS | Namecheap hosting nameservers, Let's Encrypt | Apex, api, www, admin, superadmin |
| Cost posture | $0 hosting already owned | Paid services need explicit owner approval with cost stated first |

Deployment invariants: build locally, upload every frontend dist asset, directories 755 and files 644, preserve .htaccess, robots and .well-known, backend and deploy copies identical, production build refuses dummy Firebase config, verify rendered pages and API health after deploy. Committed, pushed, deployed and live-visible are reported as separate states.

## 12. Non-functional requirements

| Requirement | Target | Measurement | Current |
|---|---|---|---|
| Match response | Under 3 seconds on 3G | Real device, Life Camp network conditions | Unmeasured |
| API latency | p95 under 500ms for core reads | Server timing logs over 7 days | Unmeasured |
| Web performance | Lighthouse performance 85 or higher, mobile | Lighthouse on homepage, find artisans, catalogue | Unmeasured |
| Availability | 99.5% monthly for site and API | External uptime check | Partial, health endpoint live, no uptime record yet |
| Backups | Daily encrypted backup, 14-day retention, restore drill quarterly | Backup log and drill record | Built live, first drill passed 28 Dec 2026 |
| Security | OWASP baseline, HMAC webhooks, IDOR checks, upload magic-byte validation, rate limits, no secrets in repo | Audit each release | Audit Dec 2026 all severities fixed, tests 297/297 |
| Accessibility | WCAG 2.1 AA intent, 44px targets, contrast, keyboard paths | Manual audit plus automated checks | Partial, manual WCAG audit open |
| Privacy | NDPR consent, data minimisation, admin-only identity documents | Legal review | Partial, review blocked owner |
| Session | 30-minute inactivity sign-out web and mobile | Automated tests, device check | Built live web, mobile needs next APK |
| Localisation | Full key parity, 5 locales | i18n test suite | 521 keys x 5, native review open |

NFR targets are retained from v1.9. They must not be claimed as met until measured by the stated method.

## 13. Revenue model and worked example

Streams: client platform fee NGN 500 per job; guarantee levy 1% capped NGN 50,000; artisan commission 10% or 7% Pro; Artiva Pro NGN 4,900 per 30 days; referral is a cost, NGN 1,000 per qualifying completion. Commission is deducted in escrow so it cannot be skipped by taking the job off-platform after matching; chat and payment stay in app for the same reason.

Worked example, NGN 20,000 job: client pays NGN 20,700 (20,000 + 500 fee + 200 levy). Standard artisan receives NGN 18,000 after 10% commission. Pro artisan receives NGN 18,600 after 7% commission. Platform retains fee and commission; levy goes to the guarantee fund, not operating revenue. Early guarantee claims may exceed early levies; fund top-up is an owner decision before marketing the guarantee.

## 14. Go-to-market and launch gates

Beachhead first: Life Camp, Abuja, because density makes sub-30-minute matching plausible and word of mouth is contained. City-wide launch before density exists would break the core promise.

Launch gates, in order. No gate may be claimed passed without evidence:
1. Pilot proof: colleague artisan onboarded by manual pilot, full loop completed in test mode (accept, chat, fund, complete, release, rate), records verified.
2. Supply gate: 20 verified artisans minimum across core trades, available in the beachhead. Demo data removed before real client marketing.
3. Money gate: Paystack switched to live, callback and webhook confirmed in live mode, one small real job paid, released and reconciled.
4. Supplier gate: real materials supplier onboarded, or materials ordering disabled for real clients.
5. Trust gate: legal, NDPR and guarantee wording reviewed; backup encryption key copied off-server; admin email verified.
6. Channel gate: beachhead partnership and resident launch executed with named owner; WhatsApp templates approved if WhatsApp is used for launch notifications.

## 15. Constraints and assumptions

Constraints: $0 hosting posture; single cPanel API instance; SMS cost and sender approval lead time; Paystack transfer and refund behaviour is external and must be reconciled, never assumed; Meta WhatsApp approval is external; Play Store requires paid developer account and tester programme. Assumptions to validate in pilot: clients will pay the NGN 500 fee plus levy for certainty; artisans accept 10% commission for consistent leads; Life Camp density supports fast matching; manual pilot verification is trusted by early clients when honestly described.

## 16. Risks and mitigations

| Risk | Impact | Mitigation in product or plan |
|---|---|---|
| Supply stays at 0, KPIs unprovable | Launch stalls | Manual pilot route live, colleague test first, SMS decision for scale |
| Demo data mistaken for real supply | Trust and regulatory harm | DEMO labels everywhere, no ratings, live-mode checkout block, removal gate |
| Money races, double refund, stranded checkout | Financial loss | Idempotent claims, in-flight locks, reconciliation records, transfer webhook, regression tests |
| Admin account takeover | Platform compromise | Verified-email invites, scoped roles, immediate revocation, audit log |
| Guarantee fund underfunded early | Claims unpaid | Cap, eligibility, payout guard, owner top-up decision, honest copy |
| Materials ordered with no real supplier | Failed fulfilment | DEMO labelling, stock unknown shown, supplier gate before marketing |
| Identity data exposure | NDPR and trust harm | Masked NIN for support, signed short-lived file links, private uploads, rules deny by default |
| Key or secret exposure | Full data access | Exposed Firebase key deleted 29 Dec 2026, Paystack test key rotated, secrets server-side only, secure entry only |
| WhatsApp or SMS provider delay | Notification and onboarding gaps | In-app and email primary, fail-closed adapters, honest Coming soon states |
| Brand or price claims drift from reality | Mis-selling | Example and demo flags in data and UI, no fake ratings, prices confirmed before marketing |

## 17. Security, privacy and NDPR

Security baseline, verified December 2026: webhook HMAC fail-closed; admin invite verified-email claim; immediate admin revocation; refund and disbursement idempotency; upload magic-byte sniffing, size limits and rate limits; bank resolve restricted and rate-limited; signed file links 5-minute TTL with emergency revocation; legacy admin claim grants nothing; security headers and admin noindex live; Firestore rules deployed; daily encrypted backups with restore drill; backend tests 297/297; no secrets in current repo tree; exposed Firebase service-account key deleted 29 Dec 2026 leaving only the 24 Dec 2026 live key; committed Paystack test key rotated and old secret deleted, history scrub optional with explicit owner approval.

Privacy: consent records and marketing suppression enforced at queue and send; identity documents admin-only through signed links; NIN masked except super admin; public payloads scrubbed; demo profiles carry no contact details. Open: NDPR legal review, identity document deletion-on-request flow evidence, NIN field-level encryption decision, DMARC ramp beyond p=none, orphan upload cleanup scheduling. Credentials are entered only through secure entry, never chat or plain files.

## 18. Decisions closed and open questions

Closed since v1.9: disputes built (Q03), suspension and trust tiers built (Q10), Google auth functional (Q11), manual KYC route built as pilot onboarding (Q12), subscription adopted as Artiva Pro, WhatsApp notifications adopted, catalogue and materials adopted with demo caveats, cPanel hosting adopted, scoped admin roles adopted.

Open for owner or team: SMS provider choice and funding for public artisan registration; real supplier identity and terms; guarantee fund top-up and legal wording; beachhead partnership status and launch date; catalogue and materials real pricing confirmation; analytics event taxonomy final names; brand token documentation against live palette; Play Store account, keystore and assetlinks fingerprint; native-speaker review for Hausa, Yoruba, Igbo and Nigerian Pidgin; NIN field encryption; git history scrub approval.

## 19. Roadmap, ranked

1. Colleague pilot full-loop test in test mode, verify escrow, webhook, release and rating records.
2. Owner security close-out: backup key off-server, admin email verification tap.
3. Onboard pilot artisans toward 20 verified; decide SMS provider for scale; remove demo data before marketing.
4. Switch Paystack live, small real job, reconcile payout to bank.
5. Real materials supplier or disable real materials ordering; confirm catalogue real prices.
6. WhatsApp Meta setup retry, template approval, test send before announcing.
7. Rebuild APK with current UI and mobile inactivity sign-out, deliver phone download link, device test.
8. NFR measurement: Lighthouse, API p95, real-device 3G, manual WCAG; record against Section 12.
9. Legal, NDPR and guarantee review; DMARC ramp; orphan cleanup scheduling.
10. Beachhead launch execution, then Karu and Mararaba expansion only on beachhead proof.

## 20. Glossary

Escrow: client funds held by the platform until completion is confirmed or a dispute decides. Proforma: supplier invoice paid direct by the platform from escrow. Demo artisan or supplier: labelled test profile, not real, never verified. Pilot artisan: real artisan manually verified by owner attestation pending SMS onboarding. Guarantee levy: 1% client charge funding eligible claims, not insurance. Artiva Pro: artisan subscription reducing commission to 7%. Beachhead: first dense launch area, Life Camp. Gate: launch condition requiring evidence before marketing or live money.

## Appendix A. Honest demo script (current product)

Until real supply exists, demos must say what is demo. Script: open myartiva.app, homepage loads directly with no splash; Find Artisans in Life Camp shows 6 DEMO artisans labelled for testing with no ratings; Catalogue shows 12 example-priced services; book in test mode, demo artisan auto-accepts, Paystack test card funds escrow, fee and levy itemised; show admin verification queue and pilot attestation; state plainly: real artisans 0, supply gate 20, payments test mode, materials suppliers demo with stock unknown, WhatsApp pending Meta. Never present demo, example or pilot-pending data as verified supply, real pricing or completed demand.
