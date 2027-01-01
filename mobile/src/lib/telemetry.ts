// Crash/analytics, fail-closed and env-gated (Batch 11).
// Nothing is sent anywhere unless EXPO_PUBLIC_TELEMETRY_URL is set at
// build time to an https endpoint the owner controls. No third-party
// SDK, no device identifiers, no personal data: event name, app
// version and a coarse screen name only. Failures are swallowed so
// telemetry can never break the app or fake a success state.
import Constants from 'expo-constants';

const ENDPOINT = String(process.env.EXPO_PUBLIC_TELEMETRY_URL || '').trim();
export const telemetryEnabled = /^https:\/\//.test(ENDPOINT);

export function track(event: string, screen?: string) {
  if (!telemetryEnabled) return;
  const safeEvent = String(event || '').replace(/[^a-z0-9_.-]/gi, '').slice(0, 64);
  if (!safeEvent) return;
  const body = JSON.stringify({
    event: safeEvent,
    screen: screen ? String(screen).replace(/[^a-z0-9_/-]/gi, '').slice(0, 64) : null,
    app_version: Constants.expoConfig?.version || null,
    at: new Date().toISOString(),
  });
  fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
    .catch(() => {});
}

export function reportCrash(error: unknown, screen?: string) {
  const name = error instanceof Error ? error.name : 'UnknownError';
  track(`crash.${name}`, screen);
}
