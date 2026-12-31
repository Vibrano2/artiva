// Pure helpers for Batch 6 native features (push deep links, app gate).
// No React Native imports: unit-tested directly.

export type AppGate = {
  min_version?: string | null;
  latest_version?: string | null;
  maintenance?: boolean;
  message?: string | null;
  android_store_url?: string | null;
  ios_store_url?: string | null;
};

/** -1 / 0 / 1 semver-ish compare. Invalid parts count as 0 (fail-open). */
export function compareVersions(a: string, b: string): number {
  const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

export type GateState = 'ok' | 'update' | 'maintenance';

/**
 * Decide the app gate from GET /api/app/config. Fail-open: missing or
 * malformed config never blocks the app (a config mistake must not lock
 * every installed build out). Maintenance wins over force-update.
 */
export function gateState(config: AppGate | null | undefined, appVersion: string): GateState {
  if (!config || typeof config !== 'object') return 'ok';
  if (config.maintenance === true) return 'maintenance';
  const min = String(config.min_version || '');
  if (/^\d+\.\d+\.\d+$/.test(min) && compareVersions(appVersion, min) < 0) return 'update';
  return 'ok';
}

export type PushRoute = { pathname: string; params?: Record<string, string> };

const CHAT_EVENTS = new Set([
  'chat_message', 'new_message', 'message_received', 'voice_note', 'new_voice_note',
]);

/**
 * Map a push payload ({event, jobId, url} from the backend) to an in-app
 * route. Only known internal routes are honoured; anything else lands on
 * the notifications list. Never navigates to an arbitrary URL.
 */
export function pushRoute(data: any): PushRoute {
  const jobId = data?.jobId || data?.job_id;
  const event = String(data?.event || '');
  if (jobId && CHAT_EVENTS.has(event)) {
    return { pathname: '/chat', params: { jobId: String(jobId) } };
  }
  if (jobId) return { pathname: '/job', params: { id: String(jobId) } };
  const url = String(data?.url || '');
  const jobMatch = url.match(/^\/(?:job|jobs)\/([\w-]+)/);
  if (jobMatch) return { pathname: '/job', params: { id: jobMatch[1] } };
  const chatMatch = url.match(/^\/chat\/([\w-]+)/);
  if (chatMatch) return { pathname: '/chat', params: { jobId: chatMatch[1] } };
  if (url === '/wallet' || url.startsWith('/wallet')) return { pathname: '/(tabs)/wallet' };
  if (url === '/messages' || url.startsWith('/messages')) return { pathname: '/(tabs)/messages' };
  return { pathname: '/notifications' };
}

/** Badge count for the OS icon: unread capped at 99, never negative. */
export function badgeCount(unread: unknown): number {
  const n = Math.floor(Number(unread) || 0);
  return Math.max(0, Math.min(99, n));
}
