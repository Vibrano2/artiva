# Artiva deployment

One production setup: **everything on cPanel**, Firebase for Auth/Firestore
only, Paystack for payments. (The former Firebase Hosting / Cloud Functions
and Vercel paths are retired and their config removed; there is no other
backend.) Step-by-step cPanel instructions: `CPANEL_DEPLOYMENT_GUIDE.md`.

## Architecture

| Piece | Where it runs | Notes |
| :--- | :--- | :--- |
| Frontend (React/Vite SPA) | cPanel document root (`public_html/` or subdomain) | `dist/` build + `.htaccess` (SPA fallback, HTTPS redirect, security headers incl. CSP, cache rules) |
| Backend API (Express, `backend/`) | cPanel Node.js app (Passenger), startup `app.js`, e.g. `https://api.yourdomain.com` | App root outside `public_html`; `uploads/` writable, not web-accessible |
| Firebase Auth | Google | Phone OTP, Google/Apple sign-in via the frontend SDK |
| Firestore | Google | Backend accesses it via the Admin SDK; browser client may only read/mark-read its own `notifications` (see `firestore.rules`) |
| Paystack | Paystack | Hosted checkout; webhook to `https://api.yourdomain.com/api/payments/webhook` |

## The one API-origin setup

The frontend calls the API on its own subdomain, baked in at build time:

```dotenv
VITE_API_BASE_URL=https://api.yourdomain.com
```

Consequences, all required:

- Backend `.env`: `CORS_ORIGINS=https://yourdomain.com` (the frontend
  origin, comma-separated if more than one) and
  `FRONTEND_URL=https://yourdomain.com`.
- Replace the `https://api.yourdomain.com` placeholder in the CSP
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
VITE_API_BASE_URL=https://api.yourdomain.com
VITE_USE_FIREBASE_EMULATOR=false
```

Firebase web config values are public application identifiers, but keep them
in deployment variables so each environment is explicit. The build fails if
the required `VITE_FIREBASE_*` values are missing.

## Backend environment

Server-side only, in the Node app root `.env` — see
`CPANEL_DEPLOYMENT_GUIDE.md` §4 for the full list. Non-negotiables:
`NODE_ENV=production`, `PAYSTACK_SECRET_KEY`, `ADMIN_UID`, `CORS_ORIGINS`,
`FRONTEND_URL`, `CRON_SECRET`, and the Firebase service account
(`FIREBASE_SERVICE_ACCOUNT_PATH` or `FIREBASE_SERVICE_ACCOUNT_KEY`).

## Deploy sequence

```bash
npm ci
npm run check            # frontend lint + build
npm run backend:test     # backend tests
npm run backend:check    # backend syntax/checks
npm run package:cpanel   # stage deploy_cpanel/{backend,frontend}
```

Then upload/extract the staged backend into the cPanel Node app root
(Run NPM Install, Restart) and the staged frontend into the document root,
per `CPANEL_DEPLOYMENT_GUIDE.md`. Verify `/health` on the API origin and a
login + API-backed screen on the frontend.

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

`.github/workflows/frontend.yml` runs on push/PR: frontend lint/build/audit
and a backend job (`npm ci`, `npm test`, `npm run check`, audit) in
`backend/`. It does **not** deploy to cPanel — deployment is the manual
sequence above. A deprecated Firebase Hosting deploy job remains available
only via manual `workflow_dispatch` for reference; do not use it for
production.
