// Batch 5 artisan role helpers. Pure functions, unit tested.
// Role comes only from the real profile API (/api/auth/me). The backend
// has one role per account (client or artisan), so there is no dual-role
// switch to offer; permissions stay server-enforced, tabs only navigate.

export type AppRole = 'artisan' | 'customer';

export function roleOf(profile: any): AppRole {
  const r = String(profile?.role || '').toLowerCase();
  if (r === 'artisan' || profile?.isArtisan === true || profile?.is_artisan === true) return 'artisan';
  return 'customer';
}

export const CUSTOMER_TAB_ROUTES = [
  { name: 'index', title: 'Home', icon: 'home-outline' },
  { name: 'messages', title: 'Messages', icon: 'chatbubbles-outline' },
  { name: 'post', title: 'Post', icon: 'add-circle-outline' },
  { name: 'bookings', title: 'Bookings', icon: 'briefcase-outline' },
  { name: 'profile', title: 'Profile', icon: 'person-outline' },
] as const;

export const ARTISAN_TAB_ROUTES = [
  { name: 'dashboard', title: 'Dashboard', icon: 'speedometer-outline' },
  { name: 'jobs', title: 'Jobs', icon: 'briefcase-outline' },
  { name: 'calendar', title: 'Calendar', icon: 'calendar-outline' },
  { name: 'wallet', title: 'Wallet', icon: 'wallet-outline' },
  { name: 'profile', title: 'Profile', icon: 'person-outline' },
] as const;

// Every tab-group screen stays registered for both roles (href null hides
// the tab button only), so deep links and existing routes never break.
export const ALL_TAB_SCREENS = [
  'index', 'messages', 'post', 'bookings', 'profile', 'search',
  'dashboard', 'jobs', 'calendar', 'wallet',
] as const;

export function visibleTabNames(role: AppRole): string[] {
  return (role === 'artisan' ? ARTISAN_TAB_ROUTES : CUSTOMER_TAB_ROUTES).map((r) => r.name);
}

export type VerificationState = 'approved' | 'pending' | 'rejected' | 'additional_info' | 'demo' | 'unknown';

export function verificationState(profile: any): VerificationState {
  if (!profile) return 'unknown';
  if (profile.is_demo === true || profile.isDemo === true) return 'demo';
  const raw = String(profile.verification_status || profile.verificationStatus || '').toLowerCase();
  if (raw === 'demo') return 'demo';
  if (['approved', 'verified'].includes(raw)) return 'approved';
  if (['rejected', 'declined'].includes(raw)) return 'rejected';
  if (['additional_info', 'additional_information', 'more_info', 'info_required'].includes(raw)) return 'additional_info';
  if (profile.is_verified === true || profile.isVerified === true || profile.verified === true) return 'approved';
  if (raw === 'pending' || raw === '') return 'pending';
  return 'unknown';
}

const ACTIVE_JOB = ['matched', 'in_progress', 'accepted', 'en_route', 'arrived', 'started', 'open', 'pending_payment', 'awaiting_payment'];

export function dashboardCounts(jobs: any[] = [], invitations: any[] = []) {
  const list = Array.isArray(jobs) ? jobs : [];
  const inv = Array.isArray(invitations) ? invitations : [];
  const status = (j: any) => String(j?.status || '').toLowerCase();
  return {
    newRequests: inv.filter((x) => x?.status === 'invited' && x?.quote_status === 'open').length,
    activeJobs: list.filter((j) => ACTIVE_JOB.includes(status(j))).length,
    completedJobs: list.filter((j) => status(j) === 'completed').length,
    totalJobs: list.length,
  };
}

export function ratingSummary(reviews: any[] = []) {
  const scores = (Array.isArray(reviews) ? reviews : [])
    .map((r) => Number(r?.rating ?? r?.score))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!scores.length) return { count: 0, average: null as number | null };
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  return { count: scores.length, average: Math.round(avg * 10) / 10 };
}

/* ---------------- Calendar (Africa/Lagos wall clock) ---------------- */

export function lagosDateKey(value: any): string | null {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  // Lagos is UTC+1 with no DST.
  const shifted = new Date(d.getTime() + 60 * 60 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export type CalEvent = { id: string; date: string; title: string; kind: 'job' | 'recurring'; status?: string; time?: string; jobId?: string };

export function calendarEvents(jobs: any[] = [], plans: any[] = []): CalEvent[] {
  const events: CalEvent[] = [];
  for (const j of Array.isArray(jobs) ? jobs : []) {
    const date = lagosDateKey(j?.scheduled_for || j?.scheduledFor || j?.scheduled_date);
    if (!date) continue;
    const when = j?.scheduled_for || j?.scheduledFor;
    events.push({
      id: `job-${j.id}`, date, kind: 'job', jobId: String(j.id || ''),
      title: String(j.title || j.trade || 'Job'),
      status: String(j.status || ''),
      time: j?.scheduled_time || (when ? new Date(when).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' }) : undefined),
    });
  }
  for (const p of Array.isArray(plans) ? plans : []) {
    const date = lagosDateKey(p?.next_occurrence_date || p?.next_visit_date || p?.start_date);
    if (!date) continue;
    events.push({
      id: `plan-${p.id}`, date, kind: 'recurring',
      title: String(p.title || `${p.trade || 'Recurring'} visit`),
      status: String(p.status || ''),
      time: p?.time_local || undefined,
    });
  }
  return events.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
}

export function groupEventsByDate(events: CalEvent[]): Record<string, CalEvent[]> {
  const out: Record<string, CalEvent[]> = {};
  for (const e of events) (out[e.date] = out[e.date] || []).push(e);
  return out;
}

export function addDaysKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
}

export function weekdayOfKey(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

// Seven date keys for the week (Sunday first) containing dateKey.
export function weekKeys(dateKey: string): string[] {
  const start = addDaysKey(dateKey, -weekdayOfKey(dateKey));
  return Array.from({ length: 7 }, (_, i) => addDaysKey(start, i));
}

// Month grid: rows of 7 cells, null pads outside the month.
export function monthGrid(year: number, month1to12: number): (string | null)[][] {
  const first = `${year}-${String(month1to12).padStart(2, '0')}-01`;
  const daysInMonth = new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: weekdayOfKey(first) }, () => null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(`${year}-${String(month1to12).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  while (cells.length % 7) cells.push(null);
  const rows: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  return rows;
}

/* ---------------- Availability validation (mirrors backend) ---------------- */

export type DayWindow = { enabled: boolean; start: string; end: string };

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function validateAvailability(days: DayWindow[], blockedDates: string[]): string | null {
  if (!Array.isArray(days) || days.length !== 7) return 'Working hours need all 7 days.';
  for (const d of days) {
    if (!d.enabled) continue;
    if (!TIME_RE.test(d.start) || !TIME_RE.test(d.end)) return 'Use 24-hour times like 08:00 and 18:00.';
    if (d.end <= d.start) return 'Closing time must be after opening time.';
  }
  if (blockedDates.length > 90) return 'At most 90 blocked dates.';
  for (const b of blockedDates) {
    if (!DATE_RE.test(b)) return 'Blocked dates must look like 2027-01-15.';
    const [y, m, d] = b.split('-').map(Number);
    const probe = new Date(Date.UTC(y, m - 1, d));
    if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) {
      return 'Blocked dates must be real calendar dates.';
    }
  }
  return null;
}

export function availabilityPayload(days: DayWindow[], blockedDates: string[]) {
  return {
    weekly: days.map((d, day) => ({ day, enabled: d.enabled, start: d.start, end: d.end })),
    blocked_dates: [...new Set(blockedDates)].sort(),
  };
}

export function daysFromAvailability(availability: any): DayWindow[] {
  const weekly = availability?.weekly || {};
  return Array.from({ length: 7 }, (_, day) => {
    const windows = weekly[day] || weekly[String(day)] || [];
    const first = Array.isArray(windows) ? windows[0] : windows;
    if (first?.start && first?.end) return { enabled: true, start: String(first.start), end: String(first.end) };
    return { enabled: false, start: '08:00', end: '18:00' };
  });
}
