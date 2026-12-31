// Pure rules shared by screens and tests. No React Native imports here so
// node --test can import this file directly.

// DEMO records are never verified, whatever other flags say. The API sends
// isDemo/is_demo on artisans, demo_artisan on jobs and is_example on
// catalogue services.
export function isDemoItem(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  return item.isDemo === true || item.is_demo === true
    || item.demo_artisan === true || item.demoArtisan === true
    || item.is_example === true || item.isExample === true
    || item.verification_status === 'demo' || item.verificationStatus === 'demo';
}

export function isVerifiedArtisan(item: any): boolean {
  if (isDemoItem(item)) return false;
  return Boolean(item?.verified ?? item?.isVerified ?? item?.is_verified);
}

// Public sign-in in the app is phone OTP only. Email and Google belong to
// the separate admin/superadmin web hosts, never the public app.
export const PUBLIC_AUTH_METHODS = ['phone'] as const;
export function isPublicAuthMethod(method: string): boolean {
  return (PUBLIC_AUTH_METHODS as readonly string[]).includes(method);
}

// Nigerian mobile: accept 0803..., +234803..., 234803... and return
// +234XXXXXXXXXX, or null when it cannot be a valid NG mobile.
export function normalizePhoneNG(raw: string): string | null {
  const digits = String(raw || '').replace(/[^\d+]/g, '');
  let national = '';
  if (digits.startsWith('+234')) national = digits.slice(4);
  else if (digits.startsWith('234') && digits.length === 13) national = digits.slice(3);
  else if (digits.startsWith('0') && digits.length === 11) national = digits.slice(1);
  else if (/^[789]\d{9}$/.test(digits)) national = digits;
  if (!/^[789]\d{9}$/.test(national)) return null;
  return '+234' + national;
}

// OTP send limit: max 3 codes per phone per rolling 60 minutes. The API
// returns 429 with retry_after seconds; surface it honestly.
export function otpRetryMessage(retryAfterSeconds: any): string {
  const secs = Number(retryAfterSeconds);
  if (!Number.isFinite(secs) || secs <= 0) {
    return 'Too many codes requested for this number. Please wait and try again.';
  }
  const mins = Math.max(1, Math.ceil(secs / 60));
  return `Too many codes requested for this number. Try again in about ${mins} minute${mins === 1 ? '' : 's'}.`;
}

// Quote bounds mirror the backend: at least ₦500 and 10% of the target
// budget, at most 300% of the target budget. Budget is in naira.
export function quoteBounds(budgetNaira: any): { min: number; max: number } | null {
  const budget = Number(budgetNaira);
  if (!Number.isFinite(budget) || budget <= 0) return null;
  const budgetKobo = Math.round(budget * 100);
  const minKobo = Math.max(50_000, Math.ceil(budgetKobo * 0.10));
  const maxKobo = Math.floor(budgetKobo * 3);
  return { min: minKobo / 100, max: maxKobo / 100 };
}

export interface QuoteInput {
  price: string;
  message: string;
  durationMinutes?: string;
  earliestAvailability?: string;
}

// Returns an error string, or null when the quote can be submitted.
// Server still validates; this only saves a round trip.
export function validateQuote(input: QuoteInput, budgetNaira: any, now = new Date()): string | null {
  const price = Number(input.price);
  if (!Number.isFinite(price) || price <= 0) return 'Enter your quote price in naira.';
  const bounds = quoteBounds(budgetNaira);
  if (bounds && (price < bounds.min || price > bounds.max)) {
    return `Quote price must be between ₦${bounds.min.toLocaleString('en-NG')} and ₦${bounds.max.toLocaleString('en-NG')} for this job.`;
  }
  const message = String(input.message || '').trim();
  if (!message) return 'Add a short message about how you will do the work.';
  if (message.length > 1000) return 'Message must be at most 1000 characters.';
  if (input.durationMinutes) {
    const d = Number(input.durationMinutes);
    if (!Number.isInteger(d) || d < 15 || d > 1440) {
      return 'Estimated duration must be a whole number of minutes between 15 and 1440.';
    }
  }
  if (input.earliestAvailability) {
    const when = new Date(input.earliestAvailability);
    if (Number.isNaN(when.getTime())) return 'Earliest availability must be a valid date and time.';
    if (when.getTime() < now.getTime() - 60 * 60 * 1000) return 'Earliest availability cannot be in the past.';
  }
  return null;
}

// Fee maths for display only; the backend freezes the real amounts.
// Client pays budget + ₦500 + 1% guarantee levy (cap ₦50,000).
export function clientTotalKobo(priceKobo: any): number | null {
  const price = Number(priceKobo);
  if (!Number.isFinite(price) || price <= 0) return null;
  const levy = Math.min(Math.round(price * 0.01), 5_000_000);
  return price + 50_000 + levy;
}

/* ---------------- Post a Job ----------------
   Pure validation/payload logic mirroring the backend contract
   (backend/src/routes/jobs.js POST /, services/scheduling.js
   parseSchedule, services/quotes.js parseQuoteRequest):
   - budget is NAIRA (backend multiplies by 100), positive, max 100,000,000
   - location {city, area, address}; city/area user-selected, never auto
   - scheduled_date + scheduled_time are Africa/Lagos local, not in the
     past, at most 90 days ahead; duration_minutes 30..720
   - mode 'match' | 'quotes'; quote_deadline_hours 1..72 and the round
     must close at least 2 hours before a scheduled slot
   - photos: upload each pick to POST /api/jobs/photos first, then pass
     the returned photo_ids[] (max 10) on POST /api/jobs. Pending uploads
     expire after 24h; the backend claims them atomically with creation. */

export const MAX_JOB_PHOTOS = 10;
export const MAX_JOB_PHOTO_BYTES = 5 * 1024 * 1024; // backend upload cap
export const JOB_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_JOB_BUDGET_NAIRA = 100_000_000;
export const SCHEDULE_HORIZON_DAYS = 90;

export interface JobPhoto { uri: string; name: string; type: string; fileSize?: number }

export interface PostJobDraft {
  trade: string; title: string; description: string;
  city: string; area: string; address: string;
  budget: string; // naira, as typed
  timing: 'asap' | 'scheduled';
  scheduledDate: string; // YYYY-MM-DD, Africa/Lagos
  scheduledTime: string; // HH:MM 24h, Africa/Lagos
  durationMinutes: number;
  mode: 'match' | 'quotes';
  quoteDeadlineHours: number;
  photos: JobPhoto[];
}

export const emptyPostJobDraft = (): PostJobDraft => ({
  trade: 'Plumbers', title: '', description: '', city: '', area: '', address: '',
  budget: '', timing: 'asap', scheduledDate: '', scheduledTime: '10:00',
  durationMinutes: 120, mode: 'match', quoteDeadlineHours: 24, photos: [],
});

// Fee breakdown for display; backend freezes real amounts at checkout.
export function feeBreakdownKobo(budgetNaira: any):
  { budgetKobo: number; platformFeeKobo: number; levyKobo: number; totalKobo: number } | null {
  const budget = Number(budgetNaira);
  if (!Number.isFinite(budget) || budget <= 0) return null;
  const budgetKobo = Math.round(budget * 100);
  const levyKobo = Math.min(Math.round(budgetKobo * 0.01), 5_000_000);
  return { budgetKobo, platformFeeKobo: 50_000, levyKobo, totalKobo: budgetKobo + 50_000 + levyKobo };
}

const LAGOS_OFFSET_MS = 60 * 60 * 1000; // UTC+1, no DST

// Lagos local date+time -> UTC instant, or null when not a real date/time.
export function lagosDateTimeToUtc(dateStr: string, timeStr: string): Date | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  const tm = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(timeStr || '').trim());
  if (!dm || !tm) return null;
  const [y, mo, d] = dm.slice(1).map(Number);
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  return new Date(Date.UTC(y, mo - 1, d, Number(tm[1]), Number(tm[2])) - LAGOS_OFFSET_MS);
}

// Lagos calendar date (YYYY-MM-DD) for an instant, for date chips.
export function lagosDateStr(instant: Date): string {
  const s = new Date(instant.getTime() + LAGOS_OFFSET_MS);
  return `${s.getUTCFullYear()}-${String(s.getUTCMonth() + 1).padStart(2, '0')}-${String(s.getUTCDate()).padStart(2, '0')}`;
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return dateStr;
  const next = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
}

// Schedule validation mirroring parseSchedule. Error string or null.
export function validateSchedule(draft: PostJobDraft, now = new Date()): string | null {
  if (!Number.isInteger(draft.durationMinutes) || draft.durationMinutes < 30 || draft.durationMinutes > 720) {
    return 'Estimated duration must be between 30 and 720 minutes.';
  }
  if (draft.timing === 'asap') return null;
  if (!draft.scheduledDate) return 'Pick a date for the job.';
  const when = lagosDateTimeToUtc(draft.scheduledDate, draft.scheduledTime);
  if (!when) return 'Pick a valid date and time (Africa/Lagos).';
  if (when.getTime() < now.getTime() - 60_000) return 'Scheduled time cannot be in the past.';
  if (when.getTime() > now.getTime() + SCHEDULE_HORIZON_DAYS * 24 * 60 * 60 * 1000) {
    return `Scheduled time cannot be more than ${SCHEDULE_HORIZON_DAYS} days ahead.`;
  }
  return null;
}

// Quote round validation mirroring parseQuoteRequest, including the
// close-2-hours-before-slot cap for scheduled jobs.
export function validateQuoteRound(draft: PostJobDraft, now = new Date()): string | null {
  if (draft.mode !== 'quotes') return null;
  const hours = Number(draft.quoteDeadlineHours);
  if (!Number.isFinite(hours) || hours < 1 || hours > 72) {
    return 'Quote deadline must be between 1 and 72 hours.';
  }
  if (draft.timing === 'scheduled') {
    const slot = lagosDateTimeToUtc(draft.scheduledDate, draft.scheduledTime);
    if (slot) {
      const cap = slot.getTime() - 2 * 60 * 60 * 1000;
      if (cap < now.getTime() + 60 * 60 * 1000) {
        return 'This job is scheduled too soon for a quote round. Schedule it later or use Get matched.';
      }
      if (now.getTime() + hours * 60 * 60 * 1000 > cap) {
        return 'Quote deadline must close at least 2 hours before the scheduled time. Pick a shorter deadline or a later slot.';
      }
    }
  }
  return null;
}

// Photo selection guard: count, type and size mirror backend upload rules.
export function validatePhotoSelection(
  existingCount: number,
  picked: { mimeType?: string; fileSize?: number }[],
): string | null {
  if (existingCount + picked.length > MAX_JOB_PHOTOS) {
    return `You can add at most ${MAX_JOB_PHOTOS} photos.`;
  }
  for (const p of picked) {
    if (p.mimeType && !JOB_PHOTO_TYPES.includes(p.mimeType)) {
      return 'Photos must be JPG, PNG or WebP images.';
    }
    if (p.fileSize && p.fileSize > MAX_JOB_PHOTO_BYTES) {
      return 'Each photo must be 5MB or smaller.';
    }
  }
  return null;
}

// Step validation: 0 details, 1 schedule/budget, 2 review (all).
export function validatePostJobStep(draft: PostJobDraft, step: number, now = new Date()): string | null {
  if (step === 0) {
    if (!draft.trade.trim()) return 'Pick a trade for this job.';
    if (!draft.title.trim()) return 'Give the job a short title.';
    if (draft.title.trim().length > 100) return 'Title must be at most 100 characters.';
    if (!draft.description.trim()) return 'Describe what needs doing.';
    if (draft.description.trim().length > 5000) return 'Description must be at most 5000 characters.';
    return validatePhotoSelection(0, draft.photos.map((p) => ({ mimeType: p.type, fileSize: p.fileSize })));
  }
  if (step === 1) {
    if (!draft.city.trim()) return 'Enter your city. Location is never assigned automatically.';
    if (!draft.area.trim()) return 'Enter your area so artisans near you can be matched.';
    const budget = Number(draft.budget);
    if (!Number.isFinite(budget) || budget <= 0) {
      return draft.mode === 'quotes' ? 'Enter your target budget in naira.' : 'Enter your estimated job value in naira.';
    }
    if (budget > MAX_JOB_BUDGET_NAIRA) return 'Budget exceeds the maximum supported job value.';
    return validateSchedule(draft, now) || validateQuoteRound(draft, now);
  }
  return validatePostJobStep(draft, 0, now) || validatePostJobStep(draft, 1, now);
}

// Request body for POST /api/jobs. Budget stays in NAIRA. photoIds are
// the ids returned by POST /api/jobs/photos for the draft's picks.
export function buildJobPayload(draft: PostJobDraft, photoIds: string[] = []): Record<string, any> {
  const body: Record<string, any> = {
    trade: draft.trade.trim(),
    title: draft.title.trim().slice(0, 100),
    description: draft.description.trim().slice(0, 5000),
    budget: Math.round(Number(draft.budget) * 100) / 100,
    location: { city: draft.city.trim(), area: draft.area.trim(), address: draft.address.trim() },
    mode: draft.mode,
  };
  if (draft.mode === 'quotes') body.quote_deadline_hours = Number(draft.quoteDeadlineHours);
  if (draft.timing === 'scheduled') {
    body.scheduled_date = draft.scheduledDate;
    body.scheduled_time = draft.scheduledTime;
    body.duration_minutes = draft.durationMinutes;
  }
  const ids = [...new Set(photoIds.filter((id) => typeof id === 'string' && id.trim()))]
    .slice(0, MAX_JOB_PHOTOS);
  if (ids.length) body.photo_ids = ids;
  return body;
}

// How a photo upload failure should be presented. A 404/503 means the
// backend with photo upload is not deployed yet: say so honestly and
// offer posting without photos instead of faking success.
export function classifyPhotoUploadError(status: number | undefined):
  'not_live' | 'auth' | 'rate_limited' | 'failed' {
  if (status === 404 || status === 503) return 'not_live';
  if (status === 401) return 'auth';
  if (status === 429) return 'rate_limited';
  return 'failed';
}

// Draft persistence (AsyncStorage JSON). Tolerant parse: anything
// unexpected falls back to an empty draft instead of crashing the form.
export function serializePostJobDraft(draft: PostJobDraft): string {
  return JSON.stringify({ v: 1, draft });
}
export function parsePostJobDraft(raw: string | null | undefined): PostJobDraft | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const d = parsed?.draft;
    if (!d || typeof d !== 'object') return null;
    const base = emptyPostJobDraft();
    const str = (v: any, fb: string) => (typeof v === 'string' ? v : fb);
    return {
      trade: str(d.trade, base.trade), title: str(d.title, ''), description: str(d.description, ''),
      city: str(d.city, ''), area: str(d.area, ''), address: str(d.address, ''),
      budget: str(d.budget, ''),
      timing: d.timing === 'scheduled' ? 'scheduled' : 'asap',
      scheduledDate: str(d.scheduledDate, ''), scheduledTime: str(d.scheduledTime, '10:00'),
      durationMinutes: Number.isInteger(d.durationMinutes) ? d.durationMinutes : 120,
      mode: d.mode === 'quotes' ? 'quotes' : 'match',
      quoteDeadlineHours: Number.isFinite(Number(d.quoteDeadlineHours)) ? Number(d.quoteDeadlineHours) : 24,
      photos: Array.isArray(d.photos)
        ? d.photos.filter((p: any) => p && typeof p.uri === 'string').slice(0, MAX_JOB_PHOTOS)
            .map((p: any) => ({ uri: p.uri, name: str(p.name, 'photo.jpg'), type: str(p.type, 'image/jpeg'), fileSize: p.fileSize }))
        : [],
    };
  } catch { return null; }
}
