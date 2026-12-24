// Feature flags.
//
// Phone (SMS OTP) sign-in runs on Artiva's own OTP backend
// (/api/auth/phone/*), not Firebase phone auth — Firebase OTP codes were
// not reaching Nigerian numbers (owner report, 2026-12-24). Whether the
// phone form is actually offered is decided at runtime by
// GET /api/auth/phone/status (see hooks/usePhoneAuthStatus): the form is
// enabled only when the backend reports SMS configured, otherwise the
// "Coming soon" state shows and email stays the default method.
//
// PHONE_AUTH_ENABLED is only a build-time kill switch on top of that:
// build with VITE_PHONE_AUTH_ENABLED=false to force the "Coming soon"
// state (and skip the status fetch) regardless of the backend.
export const PHONE_AUTH_ENABLED = import.meta.env.VITE_PHONE_AUTH_ENABLED !== 'false';
