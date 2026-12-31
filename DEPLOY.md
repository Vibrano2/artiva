# Artiva deployment

One production setup: **everything on cPanel**, Firebase for Auth/Firestore
only, Paystack for payments. There is no other backend. This is the single
deployment guide: architecture, environment, then step-by-step cPanel setup.
Live hosts: `myartiva.app` (frontend, also serves `admin.`/`superadmin.`
subdomains from the same docroot) and `api.myartiva.app` (backend).

## Architecture

| Piece | Where it runs | Notes |
| :--- | :--- | :--- |
| Frontend (React/Vite SPA) | cPanel document root (`public_html/` or subdomain) | `dist/` build + `.htaccess` (SPA fallback, HTTPS redirect, security headers incl. CSP, cache rules) |
| Backend API (Express, `backend/`) | cPanel Node.js app (Passenger), startup `app.js`, e.g. `https://api.myartiva.app` | App root outside `public_html`; `uploads/` writable, not web-accessible |
| Firebase Auth | Google | Phone OTP, Google/Apple sign-in via the frontend SDK |
| Firestore | Google | Backend accesses it via the Admin SDK; browser client may only read/mark-read its own `notifications` (see `firestore.rules`) |
| Paystack | Paystack | Hosted checkout; webhook to `https://api.myartiva.app/api/payments/webhook` |

## The one API-origin setup

The frontend calls the API on its own subdomain, baked in at build time:

```dotenv
VITE_API_BASE_URL=https://api.myartiva.app
```

Consequences, all required:

- Backend `.env`: `CORS_ORIGINS=https://myartiva.app` (the frontend
  origin, comma-separated if more than one) and
  `FRONTEND_URL=https://myartiva.app`.
- Replace the `https://api.myartiva.app` placeholder in the CSP
  `connect-src` in `public/.htaccess` with the real API origin before
  building, or the browser blocks API calls.
- Changing the API origin means rebuilding and re-uploading the frontend.

## Frontend build-time environment

Copy `.env.example` to `.env` locally (never commit `.env`) and set:

```dotenv
VITE_FIREBASE_API_KEY=replace-with-web-api-key
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_STORAGE_BUCKET=your-project.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=replace-with-sender-id
VITE_FIREBASE_APP_ID=replace-with-app-id
VITE_FIREBASE_MEASUREMENT_ID=
VITE_API_BASE_URL=https://api.myartiva.app
VITE_USE_FIREBASE_EMULATOR=false
```

Firebase web config values are public application identifiers, but keep them
in deployment variables so each environment is explicit. The build fails if
the required `VITE_FIREBASE_*` values are missing.

## Backend environment

Server-side only, in the Node app root `.env` — see
`backend/.env.example` for the full annotated list and step 4 below. Non-negotiables:
`NODE_ENV=production`, `PAYSTACK_SECRET_KEY`, `ADMIN_UID`, `CORS_ORIGINS`,
`FRONTEND_URL`, `CRON_SECRET`, and the Firebase service account
(`FIREBASE_SERVICE_ACCOUNT_PATH` or `FIREBASE_SERVICE_ACCOUNT_KEY`).

## Deploy sequence

```bash
npm ci
npm run check            # frontend lint + build
npm run backend:test     # backend tests
npm run backend:check    # backend syntax/checks
npm run package:cpanel   # generate + verify deploy_cpanel/{backend,frontend} staging
```

Then upload/extract the staged backend into the cPanel Node app root
(Run NPM Install, Restart) and the staged frontend into the document root,
per the steps below. Upload **every** `dist` asset (shared-code changes
rehash all lazy chunks), keep `.htaccess`/`robots.txt`/`.well-known`,
directories 755, files 644. Verify `/health` on the API origin and a
login + API-backed screen on the frontend.

## Rollback (keep the previous copy before every deploy)

Before extracting a new package over live, copy the current frontend
document root and backend app root to timestamped folders outside the
docroots (e.g. `~/backups/artiva-frontend-before-<sha>-<date>.tgz` and
`~/backups/artiva-backend-before-<sha>-<date>.tgz`, mode 600), excluding
`.env`, `serviceAccountKey.json` and `uploads/` from the backend copy
(those stay in place during rollback). Note the live git SHA from
`BUILD-INFO.json` in each root.

To roll back a bad deploy: re-extract the previous frontend copy into
the document root (keep `.htaccess`/`robots.txt`/`.well-known`, 755/644),
re-extract the previous backend copy into the Node app root without
touching `.env`/keys/`uploads/`, restart the Node app
(`touch tmp/restart.txt`), then verify `/health`, login and one
API-backed screen. Roll back backend before frontend when the new
frontend depends on new API fields; otherwise frontend first.
Firestore data is not rolled back by a code rollback: use the encrypted
backup restore in `docs/LAUNCH_SECURITY.md` only for data corruption,
against staging first. Never roll back production without owner approval.

## Firestore/Storage rules

`firebase.json` now contains only rules pointers; `.firebaserc` is kept
solely so the Firebase CLI knows which project to deploy rules to.
Deploying rules is an owner action (needs Firebase CLI login):

```bash
npm run rules:deploy     # firebase deploy --only firestore:rules,storage
```

- `firestore.rules`: signed-in users can read and mark-read only their own
  `notifications`; all other collections are denied to clients (the backend
  Admin SDK bypasses rules).
- `storage.rules`: deny-all — Firebase Storage is not used.

## CI

`.github/workflows/frontend.yml` runs on push/PR: frontend lint/build/audit,
cPanel packaging generation + verification, and a backend job (`npm ci`,
`npm test`, `npm run check`, audit) in `backend/`; `mobile.yml` runs
mobile typecheck/tests. CI does **not** deploy to cPanel — deployment is
the manual sequence above.

## Step-by-step cPanel setup

## 0. Package locally

```bash
npm ci
npm run check            # frontend lint + production build -> dist/
npm run package:cpanel   # generates deploy_cpanel/backend and deploy_cpanel/frontend
```

`scripts/package-cpanel.mjs` (cross-platform) generates the staging from
`backend/` (the only committed copy) including `package-lock.json`,
excluding `node_modules`, `uploads/` contents, `.env*` (except
`.env.example`), service-account keys, and `*.pem`/`*.key` files. The
`deploy_cpanel/` staging is gitignored generated output, never committed.
After staging, the script verifies the staged backend matches `backend/`
exactly (same files, same contents, empty `uploads/`, no leaked secrets)
and fails if it does not; `npm run package:verify` re-checks an existing
staging without regenerating it. It refuses to run if
`backend/.env.example` still contains a real-looking Paystack key. It does
not zip or upload anything: zip each staged folder yourself, or upload the
folders as-is.

Before building the frontend for production, set its build-time env (see above), in particular `VITE_API_BASE_URL=https://api.yourdomain.com`,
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

1. Build with production env (above), then stage/zip `dist/`.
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
