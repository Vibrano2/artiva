# Artiva

Artiva is a marketplace connecting clients with local artisans in Nigeria:
clients find reviewed artisan profiles, book jobs, pay through Paystack
with funds held in escrow until the job is done, and coordinate in-app;
artisans manage jobs, submit proformas for materials, and get paid out.
Client, artisan, and admin experiences run in one React web app, with a
real React Native mobile app alongside.

> Status: live pre-launch at myartiva.app, Paystack in test mode, demo
> artisans/suppliers labelled DEMO until real supply is onboarded.
> Product record: [docs/Artiva_PRD_v2.0.md](docs/Artiva_PRD_v2.0.md).

## Architecture

- **Frontend** — React 19 + Vite SPA (`src/`), hosted on cPanel
  (document root + `public/.htaccess`). The same docroot serves
  `myartiva.app`, `admin.myartiva.app` and `superadmin.myartiva.app`.
- **Backend** — Node.js/Express API (`backend/`), hosted as a cPanel
  Node.js (Passenger) app at `https://api.myartiva.app`. This is the only
  backend, and the only committed copy: `npm run package:cpanel`
  generates the `deploy_cpanel/` staging from it (gitignored, never
  committed) and verifies the staged copy matches exactly.
- **Mobile** — Expo React Native app (`mobile/`), wired to the same API.
- **Firebase** — Auth (phone-only public sign-in through Robase OTP;
  email/password only on admin/superadmin hosts) and
  Firestore. The backend uses the Firebase Admin SDK; the browser client
  only reads/marks-read its own notifications directly
  (`firestore.rules` denies everything else). Firebase Storage is unused
  (`storage.rules` is deny-all).
- **Paystack** — hosted checkout and transfers; webhook endpoint
  `POST /api/payments/webhook`, signature-verified, fail-closed.
- **Wallet** — deposit by Paystack, withdraw to a verified bank account
  (bank selected by name, account name resolved), promo/referral/refund
  credit lots, checkout reservations. Money model:
  [docs/PROMO_WALLET.md](docs/PROMO_WALLET.md).
- **Fixed-price catalogue** — services clients book in one tap at a frozen
  price; opted-in artisans are invited, first accept wins, then normal
  escrow checkout. Details: [docs/CATALOGUE.md](docs/CATALOGUE.md).
- **Public artisan profiles + SEO** — verified artisans get a shareable
  `/artisan/:slug` profile, a public directory, trade/city landing pages,
  sitemap/robots and crawler HTML with JSON-LD. Details:
  [docs/PUBLIC_PROFILES_SEO.md](docs/PUBLIC_PROFILES_SEO.md).
- **Safety toolkit** — emergency contacts, expiring share-status links,
  arrival codes, SOS alerts to admins + emergency contacts (Artiva is not
  connected to police/emergency services; 112 shown as static info),
  report/block, opt-in job-scoped live location, admin safety queue.
  Details: [docs/SAFETY.md](docs/SAFETY.md).

Full feature documentation index: [docs/README.md](docs/README.md).

## Local development

Requires Node.js 20.

```bash
npm ci
cp .env.example .env        # fill in Firebase web config; see DEPLOY.md
npm run dev                 # frontend on http://localhost:3000
```

Backend (separate terminal; needs its own `backend/.env` from
`backend/.env.example` and a Firebase service account):

```bash
cd backend && npm ci
npm run dev                 # node --watch server.js (port 5000 by default)
```

Mobile: see `mobile/README.md`. Point the frontend at a local backend
with `VITE_API_BASE_URL=http://localhost:5000` in the root `.env`.
Useful root scripts: `npm run check` (frontend lint + build),
`npm run backend:test`, `npm run backend:check`, `npm run test:i18n`,
`npm run package:cpanel` (generate + verify cPanel staging),
`npm run package:verify` (re-verify an existing staging).

## Deployment

cPanel only. [DEPLOY.md](DEPLOY.md) is the single deployment guide:
architecture, environment, deploy sequence, and step-by-step cPanel
setup (Node app, environment variables, uploads directory, Paystack
webhook, cron secret, rules deploy).

## Security notes

- Real secrets live only in server-side `.env` files / the hosting
  account, never in git. `.env*` (except `.env.example` placeholders),
  service-account JSON, `*.pem`, and `*.key` are gitignored.
- A Paystack test pair committed in early history was rotated on
  2026-12-28 (old test secret deleted), so the committed value is
  useless; placeholders stand in its place. Optional history scrub needs
  explicit owner approval. See
  [docs/LAUNCH_SECURITY.md](docs/LAUNCH_SECURITY.md).
- Backend production requires `NODE_ENV=production` (webhook signature
  enforcement and the CORS allowlist depend on it), a `CRON_SECRET` for
  the cron endpoints, and `CORS_ORIGINS` limited to the frontend origins.
- Firestore/Storage rules in this repo only take effect when deployed
  (`npm run rules:deploy`).
