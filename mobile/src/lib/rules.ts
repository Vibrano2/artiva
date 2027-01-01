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

// Sign-up full name is compulsory (owner rule): at least two words and
// at least 3 characters once spaces are collapsed, each word at least
// 2 letters, e.g. "Adaeze Okafor".
export function cleanFullName(raw: string): string {
  return String(raw || '').trim().replace(/\s+/g, ' ');
}
export function isValidFullName(raw: string): boolean {
  const clean = cleanFullName(raw);
  const words = clean.split(' ').filter(Boolean);
  return clean.length >= 3 && words.length >= 2 && words.every((w) => w.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/gu, '').length >= 2);
}
export function splitFullName(raw: string): { first_name: string; last_name: string } {
  const [first, ...rest] = cleanFullName(raw).split(' ');
  return { first_name: first || '', last_name: rest.join(' ') };
}

// Rate-limit copy stays generic on purpose: never reveal the limit, count
// or window to the user. Backend enforcement is unchanged.
export function otpRetryMessage(_retryAfterSeconds?: any): string {
  return 'Too many requests. Please try again later.';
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

// ---- Chat (Batch 2 + chat backend) ----------------------------------------
// Backend: GET /api/chat/conversations (server unread + preview),
// POST /api/chat/job/:id/read (real read receipts), typing heartbeat with
// expiry. Until that backend deploys, the inbox falls back to deriving
// from GET /api/jobs plus each job's messages, with unread from a
// per-device last-seen timestamp. Presence/online is not built anywhere,
// so none is shown.

export function messageTimeMs(m: any): number {
  const raw = m?.created_at || m?.sentAt || m?.sent_at || m?.createdAt;
  const ms = raw ? new Date(raw).getTime() : NaN;
  return Number.isFinite(ms) ? ms : 0;
}
export function isMyMessage(m: any, uid: string | null | undefined): boolean {
  return Boolean(uid) && (m?.senderUid === uid || m?.sender_uid === uid || m?.fromMe === true);
}
export function formatVoiceDuration(seconds: any): string {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
export function messagePreview(m: any, uid?: string | null): string {
  if (!m) return '';
  if (m.deleted) return 'Message deleted';
  const prefix = uid && isMyMessage(m, uid) ? 'You: ' : '';
  if (m.type === 'voice') return `${prefix}Voice note · ${formatVoiceDuration(m.voice?.duration_seconds)}`;
  const text = String(m.text || m.content || m.message || '').trim().replace(/\s+/g, ' ');
  return prefix + (text.length > 90 ? text.slice(0, 90) + '…' : text);
}
export function unreadCount(messages: any[], uid: string, lastSeenMs?: number | null): number {
  return (messages || []).filter((m) => {
    if (isMyMessage(m, uid) || m?.deleted) return false;
    if (lastSeenMs) return messageTimeMs(m) > lastSeenMs;
    return m?.read !== true;
  }).length;
}
const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export function formatChatListTime(ms: number, now = new Date()): string {
  if (!ms) return '';
  const d = new Date(ms);
  if (sameDay(d, now)) {
    return d.toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit' });
  }
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return 'Yesterday';
  if (now.getTime() - ms < 7 * 24 * 3600 * 1000) {
    return d.toLocaleDateString('en-NG', { weekday: 'short' });
  }
  return d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
export function formatMessageClock(ms: number): string {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit' });
}
export function dayLabel(ms: number, now = new Date()): string {
  if (!ms) return '';
  const d = new Date(ms);
  if (sameDay(d, now)) return 'Today';
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return 'Yesterday';
  return d.toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' });
}
export interface Conversation {
  jobId: string; job: any; counterpartRole: 'artisan' | 'client';
  counterpartId: string | null; preview: string; lastMs: number;
  unread: number; hasMessages: boolean;
  counterpartName?: string | null; counterpartTyping?: boolean;
}
// Map one GET /api/chat/conversations row. Preview gets the "You:" prefix
// locally from sender_uid; server preview itself is prefix-free.
export function conversationFromServerRow(row: any, uid: string): Conversation | null {
  const jobId = row?.job_id || row?.job?.id;
  if (!jobId || !row?.counterpart) return null;
  const last = row.last_message || null;
  const mine = last && last.sender_uid === uid;
  return {
    jobId: String(jobId),
    job: {
      ...(row.job || {}), id: String(jobId),
      trade: row.job?.trade || row.counterpart.trade || '',
      demoArtisan: row.job?.is_demo === true, is_demo: row.job?.is_demo === true,
    },
    counterpartRole: row.counterpart.role === 'client' ? 'client' : 'artisan',
    counterpartId: row.counterpart.uid || null,
    counterpartName: row.counterpart.name || null,
    counterpartTyping: row.counterpart_typing === true,
    preview: last ? `${mine ? 'You: ' : ''}${last.preview || ''}` : '',
    lastMs: messageTimeMs({ created_at: last?.created_at || row.updated_at }),
    unread: Math.max(0, Number(row.unread_count) || 0),
    hasMessages: Boolean(last),
  };
}
export function conversationFromJob(job: any, messages: any[], uid: string, lastSeenMs?: number | null): Conversation | null {
  const clientId = job?.clientId || job?.client_id || null;
  const artisanId = job?.artisanId || job?.artisan_id || null;
  // A chat needs both participants. Jobs with no artisan yet have nobody
  // to message, so they do not appear in the inbox.
  if (!clientId || !artisanId) return null;
  const iAmClient = clientId === uid;
  if (!iAmClient && artisanId !== uid) return null;
  const sorted = [...(messages || [])].sort((a, b) => messageTimeMs(a) - messageTimeMs(b));
  const last = sorted[sorted.length - 1];
  const jobMs = messageTimeMs({ created_at: job?.updated_at || job?.updatedAt || job?.created_at || job?.createdAt });
  return {
    jobId: String(job.id || job.job_id),
    job,
    counterpartRole: iAmClient ? 'artisan' : 'client',
    counterpartId: iAmClient ? artisanId : clientId,
    preview: last ? messagePreview(last, uid) : '',
    lastMs: last ? messageTimeMs(last) : jobMs,
    unread: unreadCount(sorted, uid, lastSeenMs),
    hasMessages: sorted.length > 0,
  };
}
export function sortConversations(list: Conversation[]): Conversation[] {
  return [...list].sort((a, b) => b.lastMs - a.lastMs || b.unread - a.unread);
}
export function filterConversations(list: Conversation[], query: string, filter: 'all' | 'unread', nameOf?: (c: Conversation) => string): Conversation[] {
  const q = query.trim().toLowerCase();
  return list.filter((c) => {
    if (filter === 'unread' && c.unread === 0) return false;
    if (!q) return true;
    const hay = [nameOf?.(c) || '', c.job?.title || '', c.job?.trade || '', c.job?.status || '', c.preview].join(' ').toLowerCase();
    return hay.includes(q);
  });
}
export function groupMessagesByDay(messages: any[], now = new Date()): { label: string; items: any[] }[] {
  const groups: { label: string; items: any[] }[] = [];
  for (const m of [...(messages || [])].sort((a, b) => messageTimeMs(a) - messageTimeMs(b))) {
    const label = dayLabel(messageTimeMs(m), now) || 'Earlier';
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(m);
    else groups.push({ label, items: [m] });
  }
  return groups;
}
// Backend rule, mirrored honestly: contact details are blocked in QUOTES,
// not in job chat after matching. The app warns and keeps payments on
// Artiva, but does not claim the message was blocked.
export function containsContactDetails(text: string): boolean {
  const s = String(text || '');
  return /(\+?234|0)[789][01]\d{8}/.test(s.replace(/[\s-]/g, ''))
    || /[^\s@]+@[^\s@]+\.[^\s@]+/.test(s)
    || /(https?:\/\/|www\.)\S+/i.test(s);
}
export function parseLastSeen(raw: string | null | undefined): Record<string, number> {
  try {
    const d = raw ? JSON.parse(raw) : null;
    if (!d || typeof d !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(d)) if (Number.isFinite(Number(v))) out[k] = Number(v);
    return out;
  } catch { return {}; }
}

/* ---------------- Tabs (Batch 3) ----------------
   Mockup tab bar: Home / Messages / Post / Bookings / Profile.
   Search is not a tab; it stays reachable from Home and deep links
   (the search route is registered with href:null, nothing removed). */
export const TAB_ROUTES = [
  { name: 'index', title: 'Home', icon: 'home-outline' },
  { name: 'messages', title: 'Messages', icon: 'chatbubbles-outline' },
  { name: 'post', title: 'Post', icon: 'add-circle-outline' },
  { name: 'bookings', title: 'Bookings', icon: 'briefcase-outline' },
  { name: 'profile', title: 'Profile', icon: 'person-outline' },
] as const;
export function badgeLabel(count: any): string | undefined {
  const n = Math.floor(Number(count));
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return n > 99 ? '99+' : String(n);
}

/* ---------------- Job tracking (Batch 3) ----------------
   Stepper labels are the mockup's exact five steps. State comes only
   from real backend fields: job status, tracking_state, progress_status
   and safety timeline timestamps. Nothing is invented: a step with no
   real timestamp shows no time, and live location/ETA appear only from
   fresh, consented coordinates. */
export const TRACKING_STEPS = ['Booked', 'Artisan En Route', 'Arrived', 'Work Started', 'Completed'] as const;

export interface TrackingStep { label: string; state: 'done' | 'current' | 'todo'; at: string | null }
export interface TrackingView {
  steps: TrackingStep[]; currentIndex: number;
  cancelled: boolean; disputed: boolean;
}

function isoOrNull(v: any): string | null {
  if (!v) return null;
  const ms = new Date(v).getTime();
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}
function timelineAt(safety: any, types: string[]): string | null {
  const events = Array.isArray(safety?.timeline) ? safety.timeline : [];
  for (const type of types) {
    const hit = events.find((e: any) => e?.type === type && isoOrNull(e?.at));
    if (hit) return isoOrNull(hit.at);
  }
  return null;
}

export function trackingView(job: any, safety?: any): TrackingView {
  const status = String(job?.status || 'open').toLowerCase();
  const tracking = String(safety?.tracking_state || job?.tracking_state || job?.trackingStatus || 'awaiting_departure').toLowerCase();
  const progress = String(job?.progress_status || job?.progressStatus || '').toLowerCase();
  const arrived = tracking === 'arrived' || Boolean(safety?.arrival?.confirmed);
  const workStarted = ['work_started', 'in_progress', 'work_done'].includes(progress)
    || status === 'completed' || Boolean(timelineAt(safety, ['work_done']));
  const completed = status === 'completed';
  // Highest step actually reached (0-based). Booked is reached once a
  // job exists; en route/arrived need the artisan's real transitions.
  let reached = 0;
  if (tracking === 'en_route' || arrived || workStarted || completed) reached = 1;
  if (arrived || workStarted || completed) reached = 2;
  if (workStarted || completed) reached = 3;
  if (completed) reached = 4;
  const ats: (string | null)[] = [
    isoOrNull(job?.created_at || job?.createdAt),
    timelineAt(safety, ['artisan_en_route']),
    isoOrNull(safety?.arrival?.arrived_at) || timelineAt(safety, ['arrival_confirmed', 'artisan_arrived']),
    timelineAt(safety, ['work_done']),
    isoOrNull(job?.completed_at || job?.completedAt) || timelineAt(safety, ['client_confirmed_completion']),
  ];
  const steps = TRACKING_STEPS.map((label, i) => ({
    label,
    state: (completed || i < reached ? 'done' : i === reached ? 'current' : 'todo') as TrackingStep['state'],
    at: i <= reached ? ats[i] : null,
  }));
  return {
    steps, currentIndex: reached,
    cancelled: ['cancelled', 'refunded'].includes(status),
    disputed: status === 'disputed' || Boolean(job?.open_dispute_id),
  };
}

export interface Coords { lat: number; lng: number }
export function validCoords(v: any): Coords | null {
  const lat = Number(v?.lat ?? v?.latitude);
  const lng = Number(v?.lng ?? v?.longitude ?? v?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}
// Destination coordinates only if the job itself carries them (location
// object with lat/lng). City/area text alone never becomes a pin.
export function jobDestination(job: any): Coords | null {
  return validCoords(job?.location) || validCoords(job?.location_details)
    || validCoords(job?.destination) || null;
}
export function haversineKm(a: Coords, b: Coords): number {
  const R = 6371;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLng = (b.lng - a.lng) * Math.PI / 180;
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
// Straight-line estimate only, labelled as such in the UI. Urban speed
// assumption is stated, never presented as a routed ETA.
export const ETA_ASSUMED_KMH = 25;
export function etaEstimate(from: any, to: any): { km: number; minutes: number } | null {
  const a = validCoords(from); const b = validCoords(to);
  if (!a || !b) return null;
  const km = haversineKm(a, b);
  return { km, minutes: Math.max(1, Math.round(km / ETA_ASSUMED_KMH * 60)) };
}
export function isFreshLocation(loc: any, now = new Date(), maxAgeMs = 5 * 60 * 1000): boolean {
  if (!validCoords(loc)) return false;
  const at = new Date(loc?.at || loc?.recorded_at || '').getTime();
  if (!Number.isFinite(at)) return false;
  const expires = new Date(loc?.expires_at || '').getTime();
  if (Number.isFinite(expires) && expires < now.getTime()) return false;
  return now.getTime() - at <= maxAgeMs && at <= now.getTime() + 60 * 1000;
}
export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km)) return '';
  return km < 1 ? `${Math.max(50, Math.round(km * 1000 / 50) * 50)} m` : `${km.toFixed(1)} km`;
}
export function mapsUrl(c: Coords): string {
  return `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}`;
}

/* ---------------- Customer core (Batch 7) ---------------- */

// Quote comparison sorts. Missing rating/duration/availability sorts last,
// never as zero or best. Price is the quoted price in kobo.
export type QuoteSort = 'Lowest price' | 'Top rated' | 'Fastest' | 'Earliest available';
export function sortQuotes<T extends Record<string, any>>(quotes: T[], mode: QuoteSort): T[] {
  const price = (q: any) => Number(q?.price_kobo ?? (q?.price != null ? q.price * 100 : Infinity));
  const rating = (q: any) => {
    const r = Number(q?.artisan?.reputation_score ?? q?.artisan?.rating ?? q?.rating);
    return Number.isFinite(r) && r > 0 ? r : -1;
  };
  const duration = (q: any) => Number(q?.estimated_duration_minutes ?? Infinity);
  const earliest = (q: any) => {
    const ms = new Date(q?.earliest_availability || '').getTime();
    return Number.isFinite(ms) ? ms : Infinity;
  };
  const by = {
    'Lowest price': (a: any, b: any) => price(a) - price(b) || rating(b) - rating(a),
    'Top rated': (a: any, b: any) => rating(b) - rating(a) || price(a) - price(b),
    'Fastest': (a: any, b: any) => duration(a) - duration(b) || price(a) - price(b),
    'Earliest available': (a: any, b: any) => earliest(a) - earliest(b) || price(a) - price(b),
  }[mode];
  return [...quotes].sort(by);
}

// Mirror of backend edit rules for showing the form; server still decides.
export function jobEditState(job: any, uid: string | null | undefined):
  { editable: boolean; budgetEditable: boolean } {
  const owner = Boolean(uid && (job?.client_id === uid || job?.clientId === uid));
  const escrow = String(job?.escrow_status || job?.escrowStatus || 'unfunded');
  const editable = owner && ['open', 'matched'].includes(String(job?.status)) && escrow === 'unfunded';
  return { editable, budgetEditable: editable && job?.status === 'open' && !job?.accepted_quote_id };
}

export function escrowHeld(job: any): boolean {
  return ['HELD', 'DISBURSED_PARTIAL'].includes(String(job?.escrow_status || job?.escrowStatus || ''));
}

/* ---------------- Batch 8: quote line items ---------------- */

export type QuoteLineItem = { label: string; quantity: number; unit_price: number };
/** Parse "Label | qty | unit price naira" lines (qty optional).
 * Returns items, or an error string. Empty text means no breakdown. */
export function parseLineItemsText(text: string): { items: QuoteLineItem[]; error: string | null } {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return { items: [], error: null };
  if (lines.length > 20) return { items: [], error: 'Line items can list at most 20 items.' };
  const items: QuoteLineItem[] = [];
  for (const line of lines) {
    const parts = line.split('|').map((x) => x.trim());
    const label = parts[0] || '';
    if (!label) return { items: [], error: 'Every line item needs a name.' };
    let quantity = 1; let unit = NaN;
    if (parts.length === 2) unit = Number(parts[1].replace(/,/g, ''));
    else if (parts.length >= 3) { quantity = Number(parts[1]); unit = Number(parts[2].replace(/,/g, '')); }
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000) {
      return { items: [], error: `Quantity for "${label}" must be a positive number.` };
    }
    if (!Number.isFinite(unit) || unit < 0) {
      return { items: [], error: `Unit price for "${label}" must be a number in naira.` };
    }
    items.push({ label: label.slice(0, 120), quantity, unit_price: unit });
  }
  return { items, error: null };
}
export function lineItemsTotalKobo(items: QuoteLineItem[]): number {
  return items.reduce((sum, i) => sum + Math.round(Math.round(i.unit_price * 100) * i.quantity), 0);
}
/** Null when the breakdown is empty or adds up to the quote price. */
export function lineItemsProblem(text: string, priceNaira: any): string | null {
  const { items, error } = parseLineItemsText(text);
  if (error) return error;
  if (!items.length) return null;
  const priceKobo = Math.round(Number(priceNaira) * 100);
  if (!Number.isFinite(priceKobo) || priceKobo <= 0) return 'Enter your quote price first.';
  const total = lineItemsTotalKobo(items);
  if (total !== priceKobo) {
    return `Line items add up to ₦${(total / 100).toLocaleString('en-NG')} but your price is ₦${(priceKobo / 100).toLocaleString('en-NG')}. Make them match.`;
  }
  return null;
}
