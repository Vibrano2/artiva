# Multi-admin scoped roles

A super admin can allocate a separate account and service to another admin:
Admin dashboard → **Admins & roles** → email + roles. If the person has no
account yet, an invite is stored and roles apply automatically at their first
sign-in with that email. Role changes apply on the target's next
sign-in/token refresh; revocation also invalidates their sessions.

## Roles and scopes (server-enforced on every endpoint)

| Role | Sections / endpoints |
|---|---|
| `super_admin` | Everything, incl. admin management. Env `ADMIN_UID` and legacy `admin:true` claim (no `adminRoles`) are super for backward compatibility. |
| `support` | Support queue + help centre, verification queue (incl. ID document), trust tiers, safety queue, flags, email campaigns |
| `disputes` | Dispute queue/review/reject/decide, guarantee claim review/decide |
| `finance` | Promos, wallet grants, proforma queue/invoice, Artiva Pro grants, ops retry, analytics CSV export, payment refund, guarantee payout/adjust, materials payouts/cancel, referrals qualified, email campaigns |
| `catalogue` | Service catalogue, materials suppliers/items/orders fulfilment + delivery proof, public-profile slug edits |
| `academy` | Academy modules/lessons/questions, seed, stats |
| `analytics` | Read-only GET: analytics, ops queues, materials analytics, academy stats, guarantee dashboard, referrals qualified. Never writes, no CSV export. |

Scoped admins are **not** a general bypass: participant checks (jobs, chat,
payments, profiles) only widen for the relevant role, and money actions keep
their existing maker-checker/idempotency rules.

## Mechanics

- Claims: `{ admin: true, adminRoles: [...] }` via Firebase Admin SDK.
- `adminUsers/{uid}`, `adminInvites/{email}`, `adminAuditLog/{id}` are
  backend-only (Firestore rules deny clients; Admin SDK bypasses rules).
- Guards: only super manages admins; nobody can change/revoke themselves;
  the env `ADMIN_UID` cannot be revoked in-app; the last super admin cannot
  be demoted or revoked.
- Audit: grant/invite/revoke plus every successful sensitive admin action
  (writes and CSV/ID-document exports) record actor uid/email/roles.
- API: `GET/POST /api/admin/admins`, `PATCH/DELETE /api/admin/admins/:uid`
  (super only). Denied requests return `403 ADMIN_ROLE_REQUIRED` with
  `details.required_roles`. `GET /api/auth/me` returns `admin_roles`.
- Legacy `POST /api/auth/set-admin-claim` still works (super only):
  `isAdmin:true` grants `super_admin`, `false` revokes all.

## Admin subdomains (2026-12-28)

- `https://admin.myartiva.app` — any allocated scoped admin role.
- `https://superadmin.myartiva.app` — `super_admin` only; scoped admins
  and clients get an honest 403 screen.
- Same frontend build and shared cPanel docroot (`~/myartiva.app`) as the
  main site; hostname detection in `src/utils/adminHost.js` gates before
  rendering, root lands on the admin dashboard / login. Main-site
  `/admin` (and `/admin/<section>` deep links) keep working.
- Admin hosts are noindex everywhere: `X-Robots-Tag` header, meta robots,
  disallow-all `robots.txt`, sitemap 404. No service worker, PWA prompt
  or consent banner on admin hosts.
- API CORS production defaults include both admin origins
  (`CORS_ORIGINS` env overrides). Server role enforcement unchanged.
- Owner step: add both hostnames to Firebase Auth authorized domains
  for Google sign-in popups (email/password sign-in works regardless).
