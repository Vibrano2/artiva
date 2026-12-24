# Web Push Notifications

VAPID web push for the Artiva PWA: job, payment, chat, dispute and support
alerts reach the user's device even when Artiva is closed. Push mirrors the
in-app notification (same dedupe key, so replays never double-push) and sits
alongside WhatsApp — it replaces neither.

## Owner setup (one time, ~2 minutes)

1. Generate a keypair (locally or on the server, in `backend/`):
   `node scripts/generate-vapid-keys.js`
2. Paste `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` into the backend `.env`
   on cPanel (`api.myartiva.app/.env`). The private key is a secret: server
   env only, never commit it, never paste it in chat.
3. Restart the Node app in cPanel.
4. Sign in on myartiva.app, enable **Push notifications** on your dashboard,
   then verify with `POST /api/notifications/push/test` (sends only to your
   own devices) or by triggering a real event.

Until the keys are set, push is honestly unavailable: the dashboard toggle
says "Coming soon", subscribe/test answer `503 PUSH_NOT_CONFIGURED`, and
event pushes are skipped. In-app and WhatsApp alerts are unaffected.

**Do not rotate keys casually** — a new pair invalidates every existing
browser subscription; users would have to re-enable push.

## How it works

- **Opt-in UI**: `PushAlertsToggle` on client + artisan dashboards. The
  browser subscription is created with the server's public key fetched from
  `GET /api/notifications/push/status` (never hardcoded in the frontend).
- **Storage**: `pushSubscriptions` (backend-only), one doc per device,
  id = SHA-256 of the endpoint. Re-subscribing the same browser upserts.
  Only the owning uid (from the auth token) can subscribe/unsubscribe.
- **Events pushed** (`backend/src/services/push.js` `PUSH_EVENTS`): job
  matched/accepted, payment held, artisan en route/arrived, completion
  confirmation, payout, refund, chat message, quote invited/received/
  accepted, dispute opened/response/resolved, support reply, safety alert,
  job reminder, verification outcome, guarantee claim update. Everything
  else stays in-app (and WhatsApp where a template exists).
- **Delivery**: `web-push` with 24h TTL. A push-service 404/410 (browser
  unsubscribed, endpoint expired) deletes the stored subscription; other
  failures increment `failureCount` and keep it. Push failures never fail
  or block the job/payment operation that triggered them.
- **Service worker** (`src/sw.js`): `push` shows the notification,
  `notificationclick` focuses an open Artiva tab (navigating it if needed)
  or opens the app. No authenticated response is cached — the existing
  cache rules are unchanged.
- **Rate limit**: subscribe/unsubscribe/test capped at 20/hour per IP+uid.

## Platform notes (honest limits)

- Android Chrome / desktop Chrome, Edge, Firefox: full support once
  permission is granted.
- iPhone/iPad: web push works only for the installed PWA (Add to Home
  Screen, iOS 16.4+). The toggle copy says so.
- If a browser rotates a subscription endpoint, the old one is pruned on
  the next 410 and the user re-enables from the dashboard toggle. There is
  no `pushsubscriptionchange` auto-resubscribe (the SW cannot fetch the
  authenticated status endpoint), so a rotated endpoint means one manual
  re-enable — rare in practice.
- Payloads carry title/body/url/event/jobId only — no phone, bank, or
  address data ever leaves in a push payload.

## API

| Endpoint | Auth | Notes |
|---|---|---|
| `GET /api/notifications/push/status` | user | `{ configured, publicKey, devices }` |
| `POST /api/notifications/push/subscribe` | user | body `{ subscription }` (PushSubscription JSON) |
| `DELETE /api/notifications/push/subscribe` | user | body `{ endpoint }`, own devices only |
| `POST /api/notifications/push/test` | user | test push to caller's own devices |

## Tests

`backend/test/push.test.js` — unconfigured 503s, subscribe/upsert/status,
invalid subscription rejection, own-only unsubscribe, dead-subscription
pruning, transient-failure retention, notifyUser mirror + dedupe, test
endpoint scoping. Sender is injected; no real push is ever sent in tests.
