# Artiva

Artiva is a marketplace connecting clients with local artisans (Life Camp,
Abuja): clients find reviewed artisan profiles, book jobs, pay through
Paystack with funds held until the job is done, and coordinate in-app;
artisans manage jobs, submit proformas for materials, and get paid out.
There are client, artisan, and admin experiences in one React app.

> Status: pre-launch. Do not point live Paystack keys or real users at this
> until the security fixes from the 2026-12-23 audit are verified end to end.

## Architecture

- **Frontend** — React 18 + Vite SPA (`src/`), hosted on cPanel
  (document root + `public/.htaccess`).
- **Backend** — Node.js/Express API (`backend/`), hosted as a cPanel
  Node.js (Passenger) app, e.g. `https://api.yourdomain.com`. This is the
  only backend.
- **Firebase** — Auth (phone OTP, Google/Apple) and Firestore. The backend
  uses the Firebase Admin SDK; the browser client only reads/marks-read its
  own notifications directly (`firestore.rules` denies everything else).
  Firebase Storage is unused (`storage.rules` is deny-all).
- **Paystack** — hosted checkout and transfers; webhook endpoint
  `POST /api/payments/webhook`.
- **Promo codes + wallet credits** — platform-funded discounts and a
  ledger-first wallet (expiring credit lots, checkout reservations,
  referral rewards auto-credited when configured). Money model:
  [docs/PROMO_WALLET.md](docs/PROMO_WALLET.md).
- **Fixed-price catalogue** — admin-defined services clients book in one tap
  at a frozen price; opted-in artisans are invited, first accept wins, then
  normal escrow checkout. Example services seed as inactive drafts for the
  owner to price and activate. Details: [docs/CATALOGUE.md](docs/CATALOGUE.md).
- **Public artisan profiles + SEO** — verified artisans get a shareable
  `/artisan/:slug` profile (opt-out anytime), a public directory,
  trade/city landing pages, sitemap/robots and crawler HTML with JSON-LD;
  direct hire from a profile flows into normal escrow. Details:
  [docs/PUBLIC_PROFILES_SEO.md](docs/PUBLIC_PROFILES_SEO.md).
- **Safety toolkit** — emergency contacts, expiring share-status links,
  arrival codes, SOS alerts to admins + emergency contacts (Artiva is not
  connected to police/emergency services; 112 shown as static info),
  report/block, opt-in job-scoped live location, admin safety queue.
  Details: [docs/SAFETY.md](docs/SAFETY.md).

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

Point the frontend at it with `VITE_API_BASE_URL=http://localhost:5000` in
the root `.env`. Useful root scripts: `npm run check` (frontend lint +
build), `npm run backend:test`, `npm run backend:check`,
`npm run package:cpanel` (stage cPanel artifacts).

## Deployment

cPanel only — see `DEPLOY.md` for the setup and
`CPANEL_DEPLOYMENT_GUIDE.md` for step-by-step instructions (Node app,
environment variables, uploads directory, Paystack webhook, cron secret,
rules deploy).

## Security notes

- Real secrets live only in server-side `.env` files / the hosting account —
  never in git. `.env*` (except `.env.example` placeholders),
  service-account JSON, `*.pem`, and `*.key` are gitignored.
- A Paystack **test** secret and an admin UID were previously committed
  (docs and `.env.example` files). Those keys must be rotated/revoked and
  scrubbed from git history; placeholders now stand in their place.
- Backend production requires `NODE_ENV=production` (webhook signature
  enforcement and the CORS allowlist depend on it), a `CRON_SECRET` for the
  cron endpoints, and `CORS_ORIGINS` limited to the frontend origin.
- Firestore/Storage rules in this repo only take effect when the owner
  deploys them (`npm run rules:deploy`).
