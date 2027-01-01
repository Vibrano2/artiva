# Push Notifications (Web + Expo Native)

VAPID web push for the Artiva PWA and Expo native push for the mobile app:
job, payment, chat, dispute and support alerts reach the user's device even
when Artiva is closed. Push mirrors the in-app notification (same dedupe
key, so replays never double-push) and sits alongside WhatsApp — it replaces
neither. The same `PUSH_EVENTS` set drives both channels.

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

Until the keys are set, web push is honestly unavailable: the dashboard
toggle says "Coming soon", subscribe/test answer `503 PUSH_NOT_CONFIGURED`,
and web event pushes are skipped. In-app and WhatsApp alerts are unaffected.

**Expo native push needs no server key** and works even while VAPID is
unset. Optionally set `EXPO_ACCESS_TOKEN` in the backend `.env` (Expo
"enhanced security": only requests bearing that token may send to the
project's devices); it is sent as `Authorization: Bearer …` and never
logged. If you enable it in the Expo dashboard you must set it here too, or
Expo sends will fail (tokens are kept and `failureCount` increments).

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

## Expo native push (mobile app)

- **Registration**: the app obtains an Expo push token
  (`ExponentPushToken[…]` / `ExpoPushToken[…]`) after the user grants
  notification permission and registers it with
  `POST /api/notifications/push/expo-token` `{ token, platform }`
  (`platform`: `ios` | `android` | `web`). Re-registering the same token
  upserts; a device that switches accounts is taken over by the new uid.
  On sign-out the app should `DELETE` the same path with `{ token }`
  (own tokens only).
- **Storage**: `expoPushTokens` (backend-only), one doc per device,
  id = SHA-256 of the token, fields `uid`, `token`, `platform`,
  `failureCount`, timestamps. Firestore rules deny client access, same as
  `pushSubscriptions`.
- **Delivery**: `notifyPush` sends to web and Expo in parallel and merges
  the result (`{ status, sent, failed, removed, web, expo }`). Expo
  messages go to `https://exp.host/--/api/v2/push/send` in batches of up
  to 100 with `channelId: 'default'` (the app must create that Android
  channel), `priority: 'high'`, `ttl: 86400`, `sound: 'default'`, and
  `data: { event, jobId, url }` for tap routing. A ticket reporting
  `DeviceNotRegistered` deletes the token; other ticket errors and
  request failures increment `failureCount` and keep it. Sending never
  throws or blocks the triggering operation.
- **Honest states**: `GET /api/notifications/push/expo-status` returns
  `{ configured: true, devices, registered }` (always configured — no
  server key). `POST /api/notifications/push/expo-test` sends only to the
  caller's own devices and answers `status: 'no-subscriptions'` when none
  are registered — never a fake "sent".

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
| `GET /api/notifications/push/expo-status` | user | `{ configured: true, devices, registered }` |
| `POST /api/notifications/push/expo-token` | user | body `{ token, platform }`, upserts own device |
| `DELETE /api/notifications/push/expo-token` | user | body `{ token }`, own devices only |
| `POST /api/notifications/push/expo-test` | user | test Expo push to caller's own devices |

## Tests

`backend/test/push.test.js` — unconfigured 503s, subscribe/upsert/status,
invalid subscription rejection, own-only unsubscribe, dead-subscription
pruning, transient-failure retention, notifyUser mirror + dedupe, test
endpoint scoping; plus Expo token validation, register/upsert/own-only
delete, batch send + `DeviceNotRegistered` pruning, unconfigured-web
still sends Expo, failure never throws, honest expo-test. Senders are
injected (`_setSenderForTests` / `_setExpoSenderForTests`); no real push
is ever sent in tests.

## Native app push setup (owner steps, one time, $0)

The app registers an Expo push token **only when the build carries an EAS
projectId**; until then the Notifications screen honestly says device
notifications cannot register and in-app notifications work. No manual
config edits are needed: `mobile/app.config.js` adds
`android.googleServicesFile` automatically when `mobile/google-services.json`
exists, and the `without-fcm-until-configured` plugin strips FCM only while
that file is absent (once present it is a no-op, FCM is kept).

Do these in order, screenshot each screen if unsure:

1. **Expo account + project (free)**. expo.dev > Sign up (email or GitHub)
   > Create project, name/slug `artiva`. Open the project > Project
   settings: copy the **Project ID** (a UUID, not secret, safe to send in
   chat). It goes into `expo.extra.eas.projectId` (or the `EAS_PROJECT_ID`
   build env).
2. **Firebase Android app (free)**. console.firebase.google.com > project
   `thematic-grin-482015-a3` > Add app > Android > package name exactly
   `app.myartiva.mobile` > Register app > **Download google-services.json**.
   Upload that file in chat (it holds public identifiers only); it is placed
   at `mobile/google-services.json`, gitignored, never committed. If an
   Android app with that package already exists, open its settings and
   download the file instead of adding a second one.
3. **FCM V1 service account key (secret)**. Firebase console > Project
   settings > Service accounts > **Generate new private key** > Generate
   key. This downloads a private-key JSON. **Never send it in chat, never
   commit it.** Upload it yourself only at expo.dev > your project >
   Credentials > Android > application identifier `app.myartiva.mobile` >
   Service credentials > **FCM V1 service account key** > Add a service
   account key > upload that file > Save. It must be from the same Firebase
   project as google-services.json, or Expo rejects sends.
4. **Rebuild**. A new APK/EAS build is required (push does not work in Expo
   Go, and config is baked in at build time). Verify the built manifest
   keeps FirebaseInitProvider + ExpoFirebaseMessagingService (0 stripped).
5. **Phone proof**. Install the new build, sign in as a client, open
   Notifications, tap **Enable device notifications**, allow permission,
   then **Send test notification**. A real push must arrive with the app
   closed, and tapping it must open the linked screen.
6. Optional, after step 1: set `EXPO_ACCESS_TOKEN` in the server `.env`
   (Expo push security) and enable it in the Expo dashboard together, or
   sends fail.

iOS additionally needs an APNs key in EAS credentials and a paid Apple
developer account; Android works without it.

## Preferences and app gate

- `GET/PATCH /api/notifications/preferences` also carries `pushOptIn`
  (default on). Explicit `false` stops web + native push mirroring;
  in-app notifications are unaffected. The app toggle is on the
  Notifications screen.
- `GET /api/app/config` (public, fail-open) drives the mobile
  force-update / maintenance screens from server env: `APP_MIN_VERSION`,
  `APP_LATEST_VERSION`, `APP_MAINTENANCE`, `APP_MAINTENANCE_MESSAGE`,
  `APP_ANDROID_STORE_URL`, `APP_IOS_STORE_URL`. Unset = no gate.
