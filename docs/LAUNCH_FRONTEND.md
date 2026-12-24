# Launch checklist — frontend slice (items 11–20, 24–27, 30, + 5/6/9 frontend parts)

Scope owned here: `src/`, `public/`, `index.html`, `vite.config.js`,
`scripts/check-frontend.mjs`, this file. Backend items (dynamic sitemap/
robots responses, Turnstile verification, attribution storage, error
endpoint) are the backend slice; contracts below are what the frontend
sends/expects. Nothing here invents an address, phone, rating, review,
author or date.

Verify: `node scripts/check-frontend.mjs && npm run lint && npm run build
&& npm run test:i18n && npm run test:pwa`

## 11. Sitemap / honest lastmod
- Dynamic sitemap is **backend** (`/sitemap.xml` proxied in
  `public/.htaccess`): artisan URLs carry `lastmod` from the real
  record `updatedAt/createdAt`; static/catalogue/landing URLs carry
  none. That is already honest — keep it that way (never stamp
  "today" on static pages).
- Frontend adds `public/sitemap.xml` as a **static fallback** (12
  public routes, **no `<lastmod>`** — no per-page content date exists)
  for hosts where the backend proxy is absent. In production the
  backend response wins; do not remove the proxy or dynamic profiles
  drop out of the sitemap.
- Owner/backend: confirm `FRONTEND_URL=https://myartiva.app` so
  canonical/sitemap URLs are the real origin, and replace
  `api.yourdomain.com` in `.htaccess` (proxy + CSP) before go-live.

## 12. Canonical tags
- `index.html`: one canonical (`https://myartiva.app/`), one robots
  meta, OG/Twitter.
- SPA: `src/utils/seo.js` `applyRouteMeta` runs on every route
  (title/description/canonical/robots from `src/utils/siteRoutes.js`,
  the single route table); dynamic pages (artisan profile, service
  landing, catalogue detail, help article) refine canonical from
  loaded data. Duplicates are removed programmatically — exactly one
  canonical + one robots meta at all times. Query strings (UTM,
  payment refs) never enter the canonical.
- Unknown URLs now render the 404 screen instead of soft-404 home.

## 13. robots.txt / meta / X-Robots
- Public/indexable: `/`, `/artisans`, `/catalogue(+/:slug)`,
  `/artisan/:slug`, `/services/:trade/:city`, `/find-artisans`,
  `/how-it-works`, `/become-an-artisan`, `/about`, `/help-center(+/:slug)`,
  `/safety-security`, `/guarantee`, `/terms`, `/privacy`.
- Everything else (admin, dashboards, auth, checkout, token links
  `/job-status/*`, `/org-invite/*`, `/support/ticket/*`) is
  `noindex, nofollow` via meta robots in the SPA, `Disallow` in
  robots.txt where it has a URL, and `X-Robots-Tag: noindex` from
  `.htaccess` for private path prefixes (covers non-JS crawlers).
- **Backend must mirror** `public/robots.txt`: production proxies
  `/robots.txt` to the backend, whose current response is minimal
  (no AI policy, fewer disallows). Until it mirrors, the static
  policy is not what crawlers see in production.

## 14. Schema (Organization / WebSite / Service)
- `index.html` JSON-LD `@graph`: Organization, WebSite, Service —
  name Artiva, url/logo myartiva.app, Nigeria artisan marketplace,
  escrow description. **No** address, phone, ratings, reviews,
  opening hours or social profiles (none verified/published).
- Removed unverified metadata claims ("25 Years Contracting
  Experience", "top-rated") from route titles/descriptions.
- Owner: supply verified legal name/address/phone/socials if they
  should be published; only then add them to schema + llms.txt.

## 15. Author bylines / help content
- Help articles come from the backend with **no published author**;
  inventing a byline would be fake, so none is shown. The genuine
  `updated_at` from the API is now displayed as "Last updated …".
- Conditional: if the backend later publishes a real author/reviewer
  per article, render it next to the date and add `author` to the
  FAQ/article schema at the same time — not before.

## 16. Orphans / internal links
- Footer + Navbar links are real `<a href="/path">` (SPA-routed on
  click), so crawlers/no-JS can follow them. Footer links every
  public page (added `/artisans`, `/catalogue`); contextual
  "Explore Artiva" link row on Home/About/How-it-works; help-article
  list items are real links to `/help-center/:slug`.
- `scripts/check-frontend.mjs` fails on: `navigateTo` targets with no
  screen, broken internal hrefs, `href="#"`, and any static public
  page not linked from Footer/Navbar (orphan check).

## 17. AI crawlers
- Policy in `public/robots.txt` (privacy-respecting default): AI
  **search/answer** crawlers allowed on public pages (OAI-SearchBot,
  ChatGPT-User, PerplexityBot, Claude-SearchBot, Applebot); AI
  **training** crawlers disallowed (GPTBot, ClaudeBot,
  Google-Extended, Applebot-Extended, CCBot, Bytespider,
  meta-externalagent). Private routes disallowed for all.
- Owner decision to confirm; backend robots response must mirror it
  (see 13).

## 18. INP / performance (no RUM claim — bundle evidence only)
- Route code-splitting: 46 admin/authenticated/heavy screens are
  `lazy()` per-file chunks; public screens stay eager. Admin chunks
  excluded from SW precache (runtime-cached after first use).
- Firebase Analytics is dynamically imported only after consent
  (chunk not downloaded otherwise).
- All content images `loading="lazy" decoding="async"` (logo eager);
  catalogue images got real alt text.
- Bundle (production build, bytes): main `index` chunk
  **874,294 → 172,886**; initial JS referenced by `dist/index.html`
  **1,738,895 → 1,212,102 (−30%)**. Remaining weight is
  firebase-data/Firestore 468,660 + react-vendor 217,834 +
  firebase-auth 125,751 + shared services/Header chunk 120,667 —
  lazy-loading Firestore/services is the next lever, not done here
  (auth/session depends on it at startup).
- No field INP/LCP is claimed: no RUM is installed. Measure with
  CrUX/PageSpeed after deploy; add RUM only behind consent (25).

## 19. llms.txt
- `public/llms.txt`: accurate summary + all 12 public pages +
  profile/service URL patterns + "do not invent figures; no phone/
  street address published". Served statically (not proxied).

## 20. FAQ schema
- No static FAQ exists; help articles are dynamic. `FAQPage` JSON-LD
  is emitted **only** on an open help article, built verbatim from
  the visible title + body, and removed on list/other routes.
  Nothing is schema'd that is not on the page.

## 24. GPC
- `navigator.globalPrivacyControl === true` ⇒ analytics/marketing
  denied, banner suppressed, stored grants overridden. An explicit
  choice via footer "Privacy choices" is recorded as an informed
  override (`gpcOverride`). See `src/utils/consent.js`.

## 25. Consent banner
- No non-essential tracking by default: Firebase Analytics gated
  (was auto-init when a measurement ID was set), gtag env-gated,
  UTM persistence gated. Banner: Accept all / Reject non-essential /
  Manage (analytics + marketing toggles, essential always on),
  stored in `localStorage artiva_consent_v1` with timestamp/version/
  source; withdraw anytime via footer "Privacy choices" (rejecting
  also deletes persisted UTM and stops analytics logging).

## 26. Consent Mode v2
- Defaults pushed **denied** (ad_storage, ad_user_data,
  ad_personalization, analytics_storage; functionality/security
  granted) before any gtag load; `consent update` on
  accept/reject/withdraw/GPC. gtag.js loads only if
  `VITE_GA_MEASUREMENT_ID` is set at build time — no fake GA ID.
  CSP in `.htaccess` allows googletagmanager/google-analytics.

## 27. WCAG 2.2 AA (automated checks + manual fixes; no new dep)
- `scripts/check-frontend.mjs`: img alt + loading, no clickable
  div/span, no `href="#"`, contrast-token ratios, skip link,
  focus-visible presence. (eslint jsx-a11y not installed; not added.)
- Fixes: skip-to-content link; global `:focus-visible` outline;
  Navbar/Footer/Header real links with `aria-current`/
  `aria-expanded`/`aria-controls`; Auth phone/OTP label association,
  real NDPR checkbox with Terms/Privacy links, `role="alert"` errors;
  clickable job card → real View button; 44px touch targets on
  nav/footer/banner/consent controls; primary colour
  `#16858F → #147A84` (white-on-primary and primary-on-white
  4.39:1 → **5.06:1**, AA pass; visually near-identical);
  footer text `#94A3B8 → #CBD5E1` on dark (12.46:1).
- Not claimed: full AA conformance. Still needs manual screen-reader
  + keyboard pass and checking small `#147A84` text on dark
  backgrounds (3.65:1 — large/bold only) before claiming AA.

## 30. UTM first-touch (consent-aware)
- `utm_*` on landing: sanitised (campaign-label charset, ≤120 chars),
  held in memory + `sessionStorage` only. Persisted to
  `localStorage` first-touch (never overwritten) and attached as
  `attribution` to signup/login/artisan-register, catalogue booking,
  direct profile booking and post-job payloads **only after analytics
  consent**; reject/withdraw/GPC ⇒ nothing attached, persisted copy
  deleted. Backend must store it first-touch (contract: nested
  `attribution` object with `utm_*`, `landing_path`, `captured_at`).

## 5 (frontend). Turnstile
- Widget on Auth, Support and Artisan-signup forms, rendered only
  when `VITE_TURNSTILE_SITE_KEY` is set at build time (unset = no
  widget, no script, no token). Token is single-use, attached by
  `apiConfig` to public-form POSTs (`/api/auth/*`,
  `/api/support/tickets`, `/api/artisans*`) as body fields
  `turnstileToken` + `turnstile_token` and header
  `X-Turnstile-Token`. CSP allows challenges.cloudflare.com.
- Owner/backend: create the Turnstile site (myartiva.app), set the
  site key at build time and the **secret key server-side only**;
  backend verification must fail closed when configured.

## 6 (frontend). Security headers
- `.htaccess` already carried HSTS/nosniff/frame/referrer/permissions/
  COOP/CSP; frontend added X-Robots-Tag for private paths and CSP
  allowances for Turnstile + gtag. `api.yourdomain.com` placeholder
  in CSP/proxy must be replaced with the real API origin at deploy.
  If `VITE_ERROR_REPORT_URL` is used, its origin must be added to
  CSP `connect-src`.

## 9 (frontend). Error reporting
- `src/utils/errorReporting.js`: inert unless `VITE_ERROR_REPORT_URL`
  (https) is set at build time. Sends scrubbed message/stack head,
  route path (no query), timestamp; emails/phones/tokens/NIN-like
  numbers redacted; ≤10 reports/session; no dependency.

## New build-time env vars (frontend)
| Var | Effect when unset |
| --- | --- |
| `VITE_TURNSTILE_SITE_KEY` | No Turnstile widget/token |
| `VITE_GA_MEASUREMENT_ID` | No gtag.js (Consent Mode still pushed) |
| `VITE_ERROR_REPORT_URL` | No error reporting |
| `VITE_FIREBASE_MEASUREMENT_ID` (existing) | No Firebase Analytics; when set, still consent-gated |

## Owner actions
1. Confirm AI-crawler policy (17) and that backend robots mirrors it.
2. Replace `api.yourdomain.com` in `.htaccess`; set backend
   `FRONTEND_URL=https://myartiva.app`.
3. Decide Turnstile + GA + error-reporting: create accounts/keys,
   set env vars at build time (secrets server-side only).
4. Supply verified legal/contact/social details if schema/llms
   should publish them; supply real help-article authors if bylines
   are wanted.
5. Manual a11y pass (keyboard + screen reader) before claiming
   WCAG 2.2 AA; PageSpeed/CrUX after deploy for real INP/LCP.
