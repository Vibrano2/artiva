# Demo data (owner testing only)

Owner decision 2026-12-28: demo artisans and demo materials suppliers,
bookable for owner testing only.

## What exists

- 6 demo artisans (`artisanProfiles/demo-artisan-*`, slugs `demo-*`):
  Plumber, Electrician, AC Tech, Painter, Welder, Cleaner. Names are
  "Demo Artisan: Plumber" style, Abuja / Life Camp, catalogue opt-in on.
- 3 demo materials suppliers (`materialSuppliers/demo-supplier-*`):
  Building Materials, Plumbing and Electrical, Paint and Wood. The 8
  existing example materials are split across them, stock `unknown`.
  The old "Example Building Supplies (draft)" supplier is deactivated
  while demo data is seeded.

## Guardrails

- Every demo document carries `isDemo: true` (items also `isExample: true`).
- UI shows a DEMO badge in the directory, public profile, match list,
  catalogue bookings and materials screens. Names also contain DEMO.
- Demo artisans are never shown as verified, and carry no ratings,
  reviews, completed-job counts, experience claims or contact details
  in any payload, whatever internal flags matching uses.
- Catalogue booking: a demo artisan auto-accepts ONLY when no real
  artisan was invited, so demo data never steals a booking a real
  artisan could take. The job is stamped `demoArtisan: true` and
  `catalogueDemoAutoAccept: true`, and the client notification says
  DEMO auto-accept for testing. Checkout and escrow then run through
  the normal Paystack flow, unchanged.
- Materials: orders still need a funded, active job. Because a demo
  artisan cannot log in, on a demo-artisan job the client may build the
  materials order (stamped `demoSimulation: true`). On real-artisan
  jobs only the assigned artisan can build the order, as before.
- Paystack is live: testing a payment spends real money. Refund from
  the Paystack dashboard after testing.

## How the owner tests

1. Sign in at myartiva.app, open Catalogue, book a service with an
   Abuja address. The matching demo artisan auto-accepts immediately.
2. Tap "Pay through escrow" on the booking to test Paystack checkout.
   Stop before paying unless a real small payment plus refund is wanted.
3. After a funded demo job exists, materials ordering can be tested
   against the DEMO suppliers. No delivery will happen.

## Seed and removal

Run on the server (cPanel) from the API app folder:

```bash
cd ~/api.myartiva.app
~/nodevenv/api.myartiva.app/20/bin/node scripts/demo-data.js seed
~/nodevenv/api.myartiva.app/20/bin/node scripts/demo-data.js remove
```

Both commands first back up `artisanProfiles`, `artisanSlugs`,
`materialSuppliers` and `materialItems` to `~/backups/artiva-demo-*.json`
(mode 600). Seed is idempotent. Remove deletes the 6 demo artisans,
their slugs and the 3 demo suppliers, moves materials back to the
example supplier and reactivates it. Jobs/orders created during testing
are not deleted by removal; cancel or refund them separately.
