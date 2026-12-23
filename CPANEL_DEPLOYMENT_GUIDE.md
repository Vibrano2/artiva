# Artiva production deployment guide (cPanel)

Artiva runs entirely on cPanel:

- **Frontend** — React/Vite SPA build (`dist/`) in a cPanel document root,
  served by Apache/LiteSpeed with the SPA fallback and security headers in
  `.htaccess` (source: `public/.htaccess`).
- **Backend** — the Express API in `backend/`, run as a cPanel Node.js app
  (Phusion Passenger), startup file `app.js`.
- **Firebase** — Auth and Firestore only. The browser uses the Firebase Auth
  SDK (plus direct reads of its own `notifications`); the backend accesses
  Firestore through the Admin SDK. There is no Firebase Hosting, no Cloud
  Functions, and no other backend.
- **Paystack** — hosted checkout; the backend verifies payments and receives
  webhooks.

Placeholders below: replace `yourdomain.com`, `api.yourdomain.com`, and
`<cpanel-user>` with the real values. **Never put real keys in this repo.**
An earlier version of this guide contained real Paystack test keys and an
admin UID: those keys must be rotated/revoked in the Paystack dashboard and
scrubbed from git history before any live key is used.

---

## 0. Package locally

```bash
npm ci
npm run check            # frontend lint + production build -> dist/
npm run package:cpanel   # stages deploy_cpanel/backend and deploy_cpanel/frontend
```

`scripts/package-cpanel.mjs` (cross-platform) stages the backend including
`package-lock.json`, excluding `node_modules`, `uploads/` contents, `.env*`
(except `.env.example`), service-account keys, and `*.pem`/`*.key` files. It
refuses to run if `backend/.env.example` still contains a real-looking
Paystack key. It does not zip or upload anything: zip each staged folder
yourself, or upload the folders as-is.

The legacy Windows script (`npm run package:cpanel:windows`,
`scripts/package-cpanel.ps1`) also produces zips, but it does **not** copy
`package-lock.json` — prefer the Node script so `npm ci` on the server
installs exactly the tested dependency tree.

Before building the frontend for production, set its build-time env (see
`DEPLOY.md`), in particular `VITE_API_BASE_URL=https://api.yourdomain.com`,
and replace the `https://api.yourdomain.com` placeholder in the
Content-Security-Policy `connect-src` in `public/.htaccess` with the same
API origin — otherwise the browser will block API calls.

## 1. Backend: create the Node.js app in cPanel

1. cPanel → **Software → Setup Node.js App → Create Application**.
2. **Node.js version:** 20.x. **Application mode:** Production.
3. **Application root:** e.g. `api` (creates `/home/<cpanel-user>/api`).
   Keep the app root **outside** `public_html` so backend files, `.env`,
   the service-account key, and `uploads/` are not web-accessible.
4. **Application URL:** the API subdomain, e.g. `api.yourdomain.com`.
5. **Application startup file:** `app.js`.
6. Create. cPanel generates a Passenger `.htaccess` for the app — let cPanel
   own that generated block (`PassengerAppRoot "/home/<cpanel-user>/api"`,
   `PassengerStartupFile app.js`, …). Do not hand-edit the generated
   CloudLinux sections; if a shipped `.htaccess` contains a placeholder
   username, replace it with the real app-root path or let cPanel
   regenerate the file.

## 2. Backend: upload files

Extract the staged backend into the application root. Expected contents:

- `app.js`, `server.js`, `src/`
- `package.json`, `package-lock.json`
- `.env.example` (template only — create the real `.env` on the server)
- `uploads/` (empty directory; see below)

Do not upload `node_modules` from your machine; install on the server.

## 3. Backend: Firebase service account

The backend authenticates to Firestore with a Firebase service account:

1. Firebase Console → project → **Project settings → Service accounts →
   Generate new private key**.
2. Upload the JSON to the application root as `serviceAccountKey.json`
   (outside the document root, permissions `600`). Alternatively set
   `FIREBASE_SERVICE_ACCOUNT_KEY` to the JSON contents in `.env` — pick one.
3. Never commit this file; it is gitignored (`*serviceAccount*.json`,
   `*-firebase-adminsdk-*.json`).

## 4. Backend: environment variables

Create `.env` in the application root from `.env.example`, with real values
that exist only on the server:

```ini
# Required. Production behaviour (webhook signature enforcement, CORS
# allowlist) depends on this being exactly "production".
NODE_ENV=production
PORT=3000

# Firebase (Auth/Firestore via Admin SDK)
FIREBASE_PROJECT_ID=your-firebase-project-id
FIREBASE_SERVICE_ACCOUNT_PATH=serviceAccountKey.json
# …or instead: FIREBASE_SERVICE_ACCOUNT_KEY=<service-account JSON>

# Paystack — server-side secret only. Test keys for staging, live keys only
# in production, never in git.
PAYSTACK_SECRET_KEY=sk_test_replace-with-your-own-key

# Firebase Auth UID of the admin account (placeholder — use the real UID
# from Firebase Console → Authentication, server-side only).
ADMIN_UID=replace-with-admin-firebase-uid

# Browser origins allowed to call the API (comma-separated, no trailing
# slash). Must include the frontend origin.
CORS_ORIGINS=https://yourdomain.com

# Public frontend origin, used for payment return/callback URLs.
FRONTEND_URL=https://yourdomain.com

# Shared secret for the cron endpoints (long random value, server-side
# only). Requests without it are rejected.
CRON_SECRET=replace-with-a-long-random-secret

# Signs short-lived admin links to private files (ID docs, invoices).
FILE_LINK_SECRET=replace-with-a-long-random-string
```

## 5. Backend: uploads directory

- `uploads/` must exist inside the application root and be writable by the
  user the Node app runs as.
- It must **not** be web-accessible: keeping the app root outside
  `public_html` achieves this. If the app root ever sits inside a document
  root, add a deny-all `.htaccess` in `uploads/` and disable script
  execution there. Uploaded files are served (if at all) through backend
  endpoints with authorization checks, never by direct URL.
- Back `uploads/` up separately; it is runtime data and is not in git.

## 6. Backend: install and start

In **Setup Node.js App**, open the app, click **Run NPM Install**
(equivalent to `npm ci` against the shipped `package-lock.json`), then
**Restart**.

Backend `package.json` scripts (for local/SSH use): `npm start`
(`node app.js`, the Passenger entry), `npm run dev`
(`node --watch server.js`), `npm test`, `npm run check`, `npm run health`.

Verify: `https://api.yourdomain.com/health` (or `/api/health`) returns
`{"status":"healthy", ...}` with `"environment":"production"`. If it does
not say `production`, fix `NODE_ENV` before going further.

## 7. Frontend: upload to the document root

1. Build with production env (`DEPLOY.md`), then stage/zip `dist/`.
2. Extract into the frontend document root (`public_html/` or the subdomain
   root). Enable **Show Hidden Files** in File Manager and confirm
   `.htaccess` and `index.html` are present at the root.
3. Confirm the CSP `connect-src` placeholder in `.htaccess` was replaced
   with the real API origin (step 0).
4. Verify the site loads over HTTPS, deep links fall back to the SPA, and
   login (phone OTP / Google) and an API-backed screen work — CSP or CORS
   mistakes show up in the browser console here.

## 8. Paystack webhook

In the Paystack dashboard → **Settings → Preferences** (API Keys & Webhooks),
set the webhook URL to the one canonical route:

```
https://api.yourdomain.com/api/payments/webhook
```

Use the test-mode URL/keys for staging and the live URL/keys for production.
Do not configure any other webhook path. Send a test event from the
dashboard and confirm the backend accepts it (signature verification is
enforced when `NODE_ENV=production`).

## 9. Cron

The backend runs in-process schedulers while it is up. If the host sleeps
idle Node apps, also trigger the cron endpoints from cPanel **Cron Jobs**,
sending the shared secret — unauthenticated calls are rejected:

```bash
curl -s -H "x-cron-secret: <CRON_SECRET value>" \
  "https://api.yourdomain.com/api/cron/check-no-response" > /dev/null 2>&1
curl -s -H "x-cron-secret: <CRON_SECRET value>" \
  "https://api.yourdomain.com/api/cron/daily-maintenance" > /dev/null 2>&1
```

(For example every 5 minutes for `check-no-response`, daily for
`daily-maintenance`.) Keep the secret out of any public script or repo; the
cPanel cron command itself is visible only in the hosting account.

## 10. Firestore/Storage rules (owner, once per change)

Client access rules live in `firestore.rules` / `storage.rules` in this
repo and are deployed with the Firebase CLI (`.firebaserc` selects the
project; `firebase.json` points at the rules files only — no hosting):

```bash
npm run rules:deploy   # firebase deploy --only firestore:rules,storage
```

Firestore client access is limited to a signed-in user's own notifications;
everything else is backend-only via the Admin SDK. Storage is deny-all
(unused). Deploy rules before relying on them — committing the files does
not change the live project.
