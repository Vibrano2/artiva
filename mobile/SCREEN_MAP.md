# Artiva Mobile — screen / feature map

Real React Native (Expo) app, package `app.myartiva.mobile`, wired to
https://api.myartiva.app + Firebase Auth. No mock data: every list is a live
API/Firestore read with honest empty states.

| Area | Screen(s) | Backend |
|---|---|---|
| Animated splash | `app/index.tsx` | — |
| Onboarding (3) | `app/onboarding.tsx` | AsyncStorage once-flag |
| Auth email/password, verify, reset | `app/auth.tsx` | Firebase + `/api/auth/register/client`, `/api/auth/login` |
| Phone OTP (gated) | `app/auth.tsx` | `/api/auth/phone/status|send-otp|verify-otp` |
| Google sign-in | partial: secure web sign-in | native config pending |
| Home dashboard, categories, recommended | `app/(tabs)/index.tsx` | `/api/artisans` |
| Search, filters, sort, results | `app/(tabs)/search.tsx` | `/api/artisans?trade&search&sort` |
| Post a job + AI helper | `app/(tabs)/post.tsx`, `app/job-helper.tsx` | `/api/jobs`, `/api/job-helper/draft` |
| My bookings tabs | `app/(tabs)/bookings.tsx` | `/api/jobs` |
| Profile hub | `app/(tabs)/profile.tsx` | `/api/auth/me` |
| Artisan profile, reviews, favorite, hire | `app/artisan.tsx` | `/api/artisans/:id`, `/reviews`, `/api/favorites/:id` |
| Job detail, tracking stepper, quotes compare/accept, complete, review, rebook, cancel | `app/job.tsx` | `/api/jobs/:id/*`, `/quotes`, `/select-artisan` |
| Secure payment, promo, processing/success | `app/payment.tsx` | `/api/payments/initialize|verify`, `/api/promos/validate` (Paystack browser checkout) |
| Chat | `app/chat.tsx` | `/api/chat/job/:id` (voice/translation backend-gated) |
| Notifications | `app/notifications.tsx` | Firestore `notifications`; native push partial (backend web-push only) |
| Dispute raise/details | `app/dispute.tsx` | `/api/disputes`, `/api/disputes/job/:id` |
| Wallet & earnings, transactions | `app/wallet.tsx` | `/api/wallet/me`, `/api/clients/me/payments` |
| Favorites | `app/favorites.tsx` | `/api/favorites` |
| Recurring plans | `app/recurring.tsx` | `/api/recurring-plans` |
| Referrals | `app/referrals.tsx` | `/api/referrals/me` |
| Catalogue fixed-price services | `app/catalogue.tsx` | `/api/catalogue` |
| Materials | `app/materials.tsx` | `/api/materials/items` |
| Organizations | `app/organizations.tsx` | `/api/organizations/mine` |
| Guarantee | `app/guarantee.tsx` | `/api/guarantee/public` |
| Safety centre, emergency contacts | `app/safety.tsx` | `/api/safety/centre`, `/emergency-contacts` |
| Support tickets + create | `app/support.tsx` | `/api/support/tickets` |
| Help centre | `app/help.tsx` | `/api/help/articles` |
| Artisan dashboard, earnings, trust | `app/artisan-dashboard.tsx` | `/api/artisans/me/earnings|trust` |
| Create service / catalogue inbox | `app/my-services.tsx` | `/api/catalogue`, `/api/catalogue/inbox` |
| Quote inbox | `app/quote-inbox.tsx` | `/api/quotes/inbox` |
| Academy | `app/academy.tsx` | `/api/academy` |
| Artiva Pro | `app/pro.tsx` | `/api/pro/state|checkout` |
| Settings: language, WhatsApp alerts, security, delete | `app/settings.tsx` | `/api/auth/me/language`, `/api/notifications/preferences` |
| Admin dashboard + 12 scoped queues | `app/admin.tsx`, `app/admin-queue.tsx` | `/api/admin/*`, server-enforced roles |

Partial/blocked (honest): native Google sign-in config, native Expo push
delivery (needs backend token endpoint), phone OTP until SMS keys,
artisan registration until phone verification, voice notes/translation
adapters, full in-app i18n strings (preference saved; UI English first),
admin write actions (queues readable; decisions on web), B2B/materials/
recurring write flows beyond list/create basics.
