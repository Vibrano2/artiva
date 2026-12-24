# Email Campaign Sender

Admin marketing email to users who **explicitly opted in** to marketing
email. Built on the consent + suppression records from the launch
checklist; transactional email (OTP, password reset) stays with Firebase
and is not sent from here.

## Owner setup

Set SMTP env in the backend `.env` on cPanel and restart the Node app:

```
SMTP_HOST=premium301.web-hosting.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=noreply@myartiva.app
SMTP_PASS=<mailbox password — secret, env only>
SMTP_FROM="Artiva <noreply@myartiva.app>"
# EMAIL_CAMPAIGN_RATE_PER_MINUTE=20
```

Also required: `UNSUBSCRIBE_SECRET` (or `FILE_LINK_SECRET`) so unsubscribe
links can be signed — queueing refuses without one. Before the first real
campaign, make sure SPF/DKIM/DMARC are set for the sending domain (cPanel
Email Deliverability) or mail will land in spam / be rejected.

Until SMTP is configured, drafts and previews work but test-send/queue
answer `503 SMTP_NOT_CONFIGURED` and the cron processor is a no-op.
Nothing is ever reported sent that wasn't.

## Who can use it

Scoped admins with the **finance** or **support** role (super admin passes
all). Other scopes (catalogue, analytics, …) get `403
ADMIN_ROLE_REQUIRED`, and the Admin dashboard card is hidden for them.
Every create/update/test-send/queue/process is audit-logged
(`adminAuditLog`).

## Flow (Admin dashboard → Email campaigns)

1. **Compose** subject + plain-text body + audience segment
   (clients / artisans / everyone). The screen shows the live eligible
   count. Save as draft; drafts are editable, queued campaigns are not.
2. **Preview** renders the exact text/HTML with the unsubscribe footer
   (dummy token) and the eligible count. Sends nothing.
3. **Test to my inbox** sends `[TEST] …` only to the requesting admin's
   own email — never to an arbitrary address.
4. **Queue send** creates one delivery per currently-eligible recipient.
   Eligibility = role matches segment + has email + `marketingConsent.email`
   is explicitly true + address not on the suppression list.
5. **Sending** runs automatically (cron, one rate-limited batch per
   minute, default 20/minute — set `EMAIL_CAMPAIGN_RATE_PER_MINUTE` to
   respect your host's hourly cap) or via **Process batch now**.
   Consent and suppression are **re-checked per recipient at send time**:
   someone who unsubscribes after queueing is skipped, never emailed.
6. **Counts** on the campaign (queued/sent/failed/skipped) are the server
   record from `emailCampaignDeliveries`, which stores uid + email hash
   only — the raw address is resolved from `users/{uid}` at send time.

## Unsubscribe

Every campaign email carries a signed per-recipient unsubscribe link
(`https://myartiva.app/unsubscribe?token=…`, plus a `List-Unsubscribe`
header). The landing page confirms, then the backend adds the address
hash to `marketingSuppressions`. Unsubscribing never affects transactional
job/payment/support messages. A fresh explicit opt-in in the app lifts
the suppression again.

## Honest limits

- Audience scan is bounded at 5,000 users (same precedent as WhatsApp
  STOP matching); the preview/queue response flags `truncated` if the
  cap is ever hit, at which point the scan needs pagination/indexing.
- No open/click tracking, no A/B testing, no scheduling, no rich-text
  editor — plain text with automatic HTML rendering and footer.
- Deliverability depends on the mailbox/domain reputation and
  SPF/DKIM/DMARC; the sender cannot fix a domain that fails those.
- Failed deliveries are recorded with the SMTP error and are not
  auto-retried (re-queueing a campaign is refused once it leaves draft,
  so nobody can be double-emailed by accident).

## API

All under `/api/admin/email-campaigns`, finance/support/super only:

| Endpoint | Notes |
|---|---|
| `GET /` | list + `{ smtpConfigured, ratePerMinute }` |
| `POST /` | create draft |
| `GET /audience/:segment` | eligible count preview |
| `GET /:id/preview` | rendered text/HTML + audience |
| `PATCH /:id` | edit draft only |
| `POST /:id/test-send` | to requesting admin's inbox only |
| `POST /:id/queue` | create deliveries (draft only) |
| `POST /:id/process` | process one rate-limited batch now |

## Tests

`backend/test/emailCampaigns.test.js` — role guards, audience eligibility
(opt-in + suppression + segment), validation/preview, SMTP-unconfigured
503s, test-send scoping, queue/process counts + per-recipient unsubscribe
tokens + rate pacing + audit, unsubscribe-between-queue-and-send,
token-from-email suppression, transport failure isolation, and
no-unsubscribe-secret refusal. Transport is injected; no real email is
ever sent in tests.
