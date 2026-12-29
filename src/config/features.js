// Feature flags.
//
// Public sign-in on myartiva.app is phone-number only (owner direction,
// 2026-12-29). Phone sign-in runs on Artiva's own Robase OTP backend
// (/api/auth/phone/*), not Firebase phone auth. Whether the phone form
// is offered is decided at runtime by GET /api/auth/phone/status (see
// hooks/usePhoneAuthStatus): it is enabled only when the backend reports
// SMS configured, otherwise an honest unavailable state shows. There is
// no public email, password, Google or Apple fallback. Email/password
// remains only on the admin and superadmin hosts.
//
// PHONE_AUTH_ENABLED is only a build-time kill switch on top of that:
// build with VITE_PHONE_AUTH_ENABLED=false to force the unavailable
// state (and skip the status fetch) regardless of the backend.
export const PHONE_AUTH_ENABLED = import.meta.env.VITE_PHONE_AUTH_ENABLED !== 'false';
