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
