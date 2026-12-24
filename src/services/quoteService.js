import { encodePath, fetchWithAuth } from './apiConfig';
import { normalizeArtisan, normalizeJob } from './normalizers';

/**
 * Multi-quote ("get quotes") flow.
 *
 * A client posts a job in mode 'quotes': up to 5 artisans are invited, each
 * submits a sealed quote (artisans never see each other's quotes), and the
 * client accepts one. Accepting creates the match at the agreed price; the
 * client then pays agreed price + platform fee into escrow, exactly like
 * the match flow (PaystackCheckoutModal adds the same ₦500).
 */
export const PLATFORM_FEE_NAIRA = 500;

/** Quote prices must sit between 10% and 300% of the client's target budget. */
export const QUOTE_PRICE_MIN_RATIO = 0.1;
export const QUOTE_PRICE_MAX_RATIO = 3;

function splitName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  return {
    first_name: parts[0] || '',
    last_name: parts.slice(1).join(' '),
  };
}

/** Quote artisan shape is { uid, name, ... }; normalize to the app-wide shape. */
function normalizeQuoteArtisan(raw = {}) {
  const { first_name, last_name } = splitName(raw.name);
  return normalizeArtisan({
    ...raw,
    first_name: raw.first_name || first_name,
    last_name: raw.last_name || last_name,
  });
}

function normalizeQuote(raw = {}) {
  const price = raw.price != null
    ? Number(raw.price)
    : (raw.price_kobo != null ? Number(raw.price_kobo) / 100 : NaN);
  return {
    ...raw,
    price: Number.isFinite(price) ? price : null,
    artisan: raw.artisan ? normalizeQuoteArtisan(raw.artisan) : null,
  };
}

function quotePayload({ price, message, estimated_duration_minutes, earliest_availability } = {}) {
  const payload = {};
  if (price !== undefined && price !== null && price !== '') payload.price = Number(price);
  if (message !== undefined) payload.message = String(message || '').trim();
  if (estimated_duration_minutes) {
    payload.estimated_duration_minutes = Number(estimated_duration_minutes);
  }
  if (earliest_availability) payload.earliest_availability = earliest_availability;
  return payload;
}

export const QuoteService = {
  /** Client view of a quote round: the job, every quote, round metadata. */
  async getQuotes(jobId) {
    const response = await fetchWithAuth(`/api/jobs/${encodePath(jobId)}/quotes`);
    const data = response.data || {};
    return {
      job: data.job ? normalizeJob(data.job) : null,
      quotes: Array.isArray(data.quotes) ? data.quotes.map(normalizeQuote) : [],
      invited_count: data.invited_count ?? data.job?.invited_count ?? null,
      quote_deadline: data.quote_deadline ?? data.job?.quote_deadline ?? null,
      quote_status: data.quote_status ?? data.job?.quote_status ?? null,
    };
  },

  /**
   * Accept one quote. Returns { job, match_id, agreed_price } — the caller
   * proceeds to checkout with the agreed price as the job value.
   */
  async acceptQuote(jobId, quoteId, options = {}) {
    const response = await fetchWithAuth(
      `/api/jobs/${encodePath(jobId)}/quotes/${encodePath(quoteId)}/accept`,
      { method: 'POST', body: JSON.stringify(options) }
    );
    const data = response.data || {};
    return {
      approval_required: Boolean(data.approval_required),
      approval: data.approval || null,
      message: response.message,
      job: data.job ? normalizeJob(data.job) : null,
      match_id: data.match_id || null,
      agreed_price: data.agreed_price != null ? Number(data.agreed_price) : null,
    };
  },

  /** action: 'cancel' ends the job; 'convert' switches it to normal matching. */
  async closeQuoteRound(jobId, action) {
    const response = await fetchWithAuth(`/api/jobs/${encodePath(jobId)}/quotes/close`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    const data = response.data || {};
    return { ...data, job: data.job ? normalizeJob(data.job) : null };
  },

  /** Extend the quote deadline once, by the given number of hours. */
  async extendQuoteRound(jobId, hours) {
    const response = await fetchWithAuth(`/api/jobs/${encodePath(jobId)}/quotes/extend`, {
      method: 'POST',
      body: JSON.stringify({ hours: Number(hours) }),
    });
    const data = response.data || {};
    return { ...data, job: data.job ? normalizeJob(data.job) : null };
  },

  /** Invite favorite artisans into an open round. Ineligible ids are rejected server-side. */
  async inviteToQuote(jobId, artisanIds) {
    const response = await fetchWithAuth(`/api/jobs/${encodePath(jobId)}/quotes/invite`, {
      method: 'POST',
      body: JSON.stringify({ artisan_ids: artisanIds }),
    });
    return response.data || {};
  },

  /** Artisan view: jobs they were invited to quote on, plus their own quote. */
  async getQuoteInbox() {
    const response = await fetchWithAuth('/api/quotes/inbox');
    const invitations = response.data?.invitations || [];
    return Array.isArray(invitations)
      ? invitations.map((invitation) => ({
        ...invitation,
        job: invitation.job ? normalizeJob(invitation.job) : null,
        my_quote: invitation.my_quote ? normalizeQuote(invitation.my_quote) : null,
        quote_deadline: invitation.quote_deadline ?? invitation.job?.quote_deadline ?? null,
        quote_status: invitation.quote_status ?? invitation.job?.quote_status ?? null,
      }))
      : [];
  },

  async submitQuote(jobId, quote) {
    const response = await fetchWithAuth(`/api/jobs/${encodePath(jobId)}/quotes`, {
      method: 'POST',
      body: JSON.stringify(quotePayload(quote)),
    });
    const data = response.data || {};
    return data.quote ? normalizeQuote(data.quote) : data;
  },

  async editMyQuote(jobId, quote) {
    const response = await fetchWithAuth(`/api/jobs/${encodePath(jobId)}/quotes/mine`, {
      method: 'PATCH',
      body: JSON.stringify(quotePayload(quote)),
    });
    const data = response.data || {};
    return data.quote ? normalizeQuote(data.quote) : data;
  },

  async withdrawMyQuote(jobId) {
    const response = await fetchWithAuth(`/api/jobs/${encodePath(jobId)}/quotes/mine`, {
      method: 'DELETE',
    });
    return response.data || {};
  },
};

/** "2d 3h left" / "5h 12m left" / "12m left" / "Deadline passed" / ''. */
export function quoteTimeLeft(deadlineIso, now = Date.now()) {
  if (!deadlineIso) return '';
  const deadline = new Date(deadlineIso).getTime();
  if (Number.isNaN(deadline)) return '';
  const diffMs = deadline - now;
  if (diffMs <= 0) return 'Deadline passed';
  const minutes = Math.floor(diffMs / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${Math.max(mins, 1)}m left`;
}

/** 45 -> "45 mins", 90 -> "1.5 hrs", 120 -> "2 hrs". */
export function formatDurationMinutes(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value < 60) return `${value} mins`;
  const hours = value / 60;
  return `${Number.isInteger(hours) ? hours : hours.toFixed(1)} hr${hours === 1 ? '' : 's'}`;
}
