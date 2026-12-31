# Job photos

Upload-then-create. Photos are private files on the API server, never
served statically, never public.

## Contract

1. `POST /api/jobs/photos` (Bearer auth, multipart form field `file`)
   - One image per call: JPG, PNG or WebP, max 5MB. Content is verified
     by magic bytes; the stored extension comes from the declared type
     only after the bytes match it.
   - EXIF/XMP metadata (JPEG APP1, PNG text/eXIf chunks, WebP EXIF/XMP
     chunks) is stripped before the file is kept, so served photos carry
     no GPS or camera metadata.
   - Rate limited by the shared upload limiter (30/hour per IP + user).
   - Returns `201 { success, data: { photo_id, expires_at } }`.
     No filesystem path is returned.
   - The upload is **pending** for 24 hours. Unattached pending uploads
     expire; they can no longer be attached and their files become
     orphans for `backend/scripts/cleanup-orphan-uploads.js`.
2. `POST /api/jobs` with `photo_ids: ["<photo_id>", ...]`
   - Max 10 photos per job in total, counting legacy https `photos`.
   - Each id must be a pending, unexpired job-photo upload owned by the
     caller: foreign id `403 PHOTO_NOT_OWNED`, unknown `400
     PHOTO_NOT_FOUND`, expired `410 PHOTO_EXPIRED`, already attached
     `409 PHOTO_ALREADY_ATTACHED`, too many `400 TOO_MANY_PHOTOS`.
   - Job creation and photo claiming are one Firestore transaction, so a
     photo can never attach to two jobs.
   - Org bookings that need approval (202, no job yet) leave photos
     pending; complete the booking within 24h with the same `photo_ids`.
3. Reading: job responses carry `photos` (legacy https URLs plus fresh
   5-minute signed links for uploaded photos) and `photo_ids`.
   `GET /api/jobs/:id/photos/:index` serves one photo to a signed-link
   holder, or with Bearer auth to the client, assigned artisan, org
   member, admin, or an artisan currently invited to quote/accept the
   job. Everyone else gets 403. Signed links use `FILE_LINK_SECRET`
   (set it in production so links survive restarts).

Rebooking carries the original job's uploaded photos to the new job
(same client). DEMO jobs are unchanged.

## Storage and deploy notes

- Files live in `backend/uploads/job-photos/` on the API host, the same
  private-upload pattern as ID documents and dispute evidence. No new
  service, no new env var (`FILE_LINK_SECRET` already exists).
- The directory is created on first upload. It must be writable by the
  Node app and must **not** be web-accessible; uploads are only served
  through the API route above.
- Quota: each photo is up to 5MB and 10 per job. On the current cPanel
  hosting (expired, grace period, inode quota caution) watch disk/inode
  use; pending orphans are reclaimed by the orphan cleanup script
  (dry-run by default). Include `backend/uploads/` in the hosting
  migration backup; the Firestore backup does not cover it.
- Deploy with `npm run package:cpanel` as usual. Never commit the
  generated `deploy_cpanel/` duplicate.
- Until the backend with this endpoint is deployed, the mobile app
  shows "Photo upload is not live yet" and offers posting without
  photos; the draft keeps the picks on the phone.
