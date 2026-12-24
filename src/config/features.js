// Feature flags.
//
// Phone (SMS OTP) sign-in is OFF: users in Nigeria are not receiving the
// Firebase OTP codes (owner report, 2026-12-24), so the phone option is
// shown as "Coming soon" and email is the default method. The phone code
// paths are kept intact — flip this to true once SMS delivery works
// (check Firebase console: Phone provider enabled, SMS region policy
// allows Nigeria, quota/Blaze, test numbers) to restore phone sign-in
// and artisan phone verification everywhere.
export const PHONE_AUTH_ENABLED = false;
