// Native splash timing (pure, unit-tested). The native splash is held
// from JS bundle start until fonts and the auth/session bootstrap are
// ready, for at least SPLASH_MIN_MS so it never flashes, and never
// longer than SPLASH_MAX_MS so a hung bootstrap cannot trap the user
// on the splash. Hiding fades over SPLASH_FADE_MS where supported.
export const SPLASH_MIN_MS = 1050;
export const SPLASH_MAX_MS = 4000;
export const SPLASH_FADE_MS = 250;

export type SplashTiming = { startedAt: number; now: number; ready: boolean };

/** Milliseconds to wait before hiding the native splash. */
export function splashHideDelayMs({ startedAt, now, ready }: SplashTiming): number {
  const elapsed = Math.max(0, now - startedAt);
  const target = ready ? SPLASH_MIN_MS : SPLASH_MAX_MS;
  return Math.max(0, target - elapsed);
}

/** True when the splash may hide now: ready and minimum shown, or deadline hit. */
export function shouldHideSplash({ startedAt, now, ready }: SplashTiming): boolean {
  const elapsed = Math.max(0, now - startedAt);
  return elapsed >= SPLASH_MAX_MS || (ready && elapsed >= SPLASH_MIN_MS);
}
