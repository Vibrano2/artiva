# Artiva Mobile: screen / feature map

Real React Native (Expo) app, package `app.myartiva.mobile`, wired to
https://api.myartiva.app + Firebase Auth. No mock data: every list is a live
API/Firestore read with honest empty states.

Owner rules in the app: phone-only public sign-in (email/Google/Apple are
not in the public app; admin and superadmin use email on their separate
web hosts), no admin screens in the public app, DEMO listings carry a DEMO
badge and are never shown as verified, mockup palette (deep teal #01222D/#091F25,
primary teal #03737F, white cards on #F2F7F8, brand yellow #F5B700), no gradients,
no em dashes in copy.

| Area | Screen(s) | Backend |
|---|---|---|
| Native splash + bootstrap route | `app/index.tsx` | none |
| Onboarding (3) | `app/onboarding.tsx` | AsyncStorage once-flag |
| Phone-only sign-in + 6-box verify | `app/auth.tsx` | `/api/auth/phone/status`, `send-otp`, `verify-otp` (Robase; max 3 codes/phone/60 min, 429 retry_after shown) |
| Home dashboard, categories, recommended (DEMO badges) | `app/(tabs)/index.tsx` | `/api/artisans` |
| Search, filters, sort, results (DEMO badges) | `app/(tabs)/search.tsx` | `/api/artisans?trade&search&sort` |
| Post a job + AI helper | `app/(tabs)/post.tsx`, `app/job-helper.tsx` | `/api/jobs`, `/api/job-helper/draft` |
| My bookings tabs (DEMO badge on demo jobs) | `app/(tabs)/bookings.tsx` | `/api/jobs` |
| Profile hub (no admin entry) | `app/(tabs)/profile.tsx` | `/api/auth/me` |
| Artisan profile, reviews, favorite, hire (DEMO badge) | `app/artisan.tsx` | `/api/artisans/:id`, `/reviews`, `/api/favorites/:id` |
| Artisan registration (details, trade, ID upload, review; pending/unverified) | `app/artisan-register.tsx` | `POST /api/artisans`, `POST /api/artisans/:uid/id-document` |
| Job detail, live tracking (5-step stepper, arrival code, share link, live-location honesty, SOS), quotes compare/accept (DEMO badge), complete, review, rebook, cancel | `app/job.tsx`, `src/components/tracking.tsx` | `/api/jobs/:id/*`, `/tracking/start|arrive`, `/api/safety/jobs/:id` (+ share-link, arrival-code, location, sos), `/quotes`, `/quotes/:quoteId/accept` |
| Quote inbox: view invited job, submit/edit/withdraw sealed quote | `app/quote-inbox.tsx` | `/api/quotes/inbox`, `POST/PATCH/DELETE /api/jobs/:id/quotes[/mine]` |
| Catalogue fixed-price services | `app/catalogue.tsx` | `/api/catalogue` |
| Service details, fee breakdown, Book Now / Request Quote | `app/service.tsx` | `/api/catalogue/:slug`, `POST /api/catalogue/:id/book` |
| Secure payment, promo, processing/success | `app/payment.tsx` | `/api/payments/initialize|verify`, `/api/promos/validate` (Paystack browser checkout) |
| Messages (tab, unread badge) | `app/(tabs)/messages.tsx` | `/api/chat/conversations` server unread, derived-inbox fallback until backend deploys |
| Tab bar | `app/(tabs)/_layout.tsx` | Home / Messages / Post / Bookings / Profile (mockup), yellow active; Search hidden tab (`href:null`), reachable from Home + deep links |
| Chat | `app/chat.tsx` | `/api/chat/job/:id`, translation status/translate, safety report/block; voice record/play waits for audio module in APK batch |
| Notifications | `app/notifications.tsx` | Firestore `notifications`; native push needs EAS/FCM config |
| Dispute raise/details | `app/dispute.tsx` | `/api/disputes`, `/api/disputes/job/:id` |
| Wallet & earnings, transactions, payout-paused warning | `app/wallet.tsx` | `/api/wallet/me`, `/api/wallet/me/withdrawals` |
| Favorites | `app/favorites.tsx` | `/api/favorites` |
| Recurring plans | `app/recurring.tsx` | `/api/recurring-plans` |
| Referrals | `app/referrals.tsx` | `/api/referrals/me` |
| Materials | `app/materials.tsx`, `app/material-order.tsx` | `/api/materials/*` |
| Organizations | `app/organizations.tsx`, `app/organization.tsx` | `/api/organizations/*` |
| Guarantee | `app/guarantee.tsx` | `/api/guarantee/public` |
| Safety centre, emergency contacts | `app/safety.tsx` | `/api/safety/centre`, `/emergency-contacts` |
| Support tickets + create | `app/support.tsx` | `/api/support/tickets` |
| Help centre | `app/help.tsx` | `/api/help/articles` |
| Artisan dashboard: earnings, active jobs, new requests, completed, trust | `app/artisan-dashboard.tsx` | `/api/artisans/me/earnings|trust`, `/api/quotes/inbox`, `/api/jobs` |
| My services: own services + catalogue inbox | `app/my-services.tsx` | `/api/artisan-services/mine`, `/api/catalogue/inbox` |
| Create/edit own service (steps) | `app/artisan-service-edit.tsx` | `POST/PATCH /api/artisan-services` (admin approval before public) |
| Artisan service detail + booking | `app/artisan-service.tsx` | `GET /api/artisan-services/:id`, `POST /:id/book` |
| Artisan profile edit, avatar, pause, trade change | `app/artisan-edit.tsx` | `/api/artisans/me`, `/me/avatar`, `/me/pause|resume`, `/me/trade-change-request` |
| Verification status + ID flag | `app/artisan-verification.tsx` | `/api/artisans/:uid` (`id_uploaded`), `POST /:uid/id-document` |
| My reviews + respond | `app/artisan-reviews.tsx` | `/api/artisans/:uid/reviews`, `POST /me/reviews/:id/response` |
| Academy | `app/academy.tsx` | `/api/academy` |
| Artiva Pro | `app/pro.tsx` | `/api/pro/state|checkout` |
| Settings: language, WhatsApp alerts, avatar, pause, security, delete | `app/settings.tsx` | `/api/auth/me/language`, `/api/notifications/preferences`, `/api/auth/me/avatar`, `/api/auth/me/pause|resume` |

Removed 2026-12-31 (owner decision): admin dashboard and queues from the
public app, email/Google sign-in from public auth. Backend admin APIs and
the web admin/superadmin hosts are untouched.

Partial/blocked (honest): native Expo push delivery (needs EAS projectId
and FCM config in the build), wallet payout sending (Paystack starter
business cannot pay third parties; app warns upfront and requests stay
pending), quote inbox is invite-only (no open-jobs marketplace endpoint),
catalogue services carry `is_example` not `is_demo`, voice
notes/translation adapters, live-location sharing turn-on + map view
need the location/maps native modules in the APK batch (stop-sharing,
counterparty location, distance/ETA estimate and open-in-maps work now),
ha/yo/ig strings need native-speaker review.

Batch 4: rich list cards (`src/components/cards.tsx`, formatters `src/lib/cards.ts`) on catalogue, favorites, home/search artisans, bookings, quotes, notifications, reviews, disputes, help, support tickets, academy, materials/suppliers, organizations, recurring, wallet transactions, quote inbox; loading skeletons, offline/server/session-expired retry states, toast and confirmation bottom sheet (`src/components/ui.tsx`). Missing rating/distance/stock shown honestly, never invented.

Batch 5: role-aware tabs. Customer keeps mockup Home/Messages/Post/
Bookings/Profile; artisan accounts (role from /api/auth/me, one role
per account, no dual-role switch) get Dashboard/Jobs/Calendar/Wallet/
Profile, landing on Dashboard. All tab screens stay registered
(href:null) so deep links survive; wallet moved into the tab group,
route /wallet unchanged, payouts-paused warning inside. Artisan
dashboard real counts (new quote requests, active/completed jobs,
held/released earnings, rating or No reviews yet, profile views,
verification status, availability toggle PATCH /api/artisans/me).
Jobs tab (quote inbox + active/completed), Calendar month/week/day
from scheduled jobs + recurring plans, working hours + blocked dates
PATCH /api/artisans/me/availability (409 conflicts shown). My
services: catalogue opt-in + per-service opt-outs + invitations
accept/decline + portfolio add/delete/viewer (max 12); no artisan
create/edit service endpoint exists (admin catalogue only), stated
in-app, fake publish form removed. Edit profile (PATCH artisans/me +
public/me, trade read-only, pause = availability off, no pause
endpoint), verification status + ID re-upload (no ID-uploaded flag
exposed, no selfie provider), reviews + reputation (no
respond-to-review endpoint). Helpers src/lib/artisan.ts.
