/**
 * Normalizes any Nigerian phone number input to strict E.164 international format (+234XXXXXXXXXX).
 * 
 * Handles:
 * - 08031234567 -> +2348031234567
 * - 8031234567  -> +2348031234567
 * - +2348031234567 -> +2348031234567
 * - 2348031234567 -> +2348031234567
 * - 070, 080, 081, 090, 091 prefixes
 */
export function formatNigerianPhoneNumber(rawPhone) {
  if (!rawPhone) {
    return { formatted: '', isValid: false, cleanDigits: '' };
  }

  // Strip all non-digit characters except leading +
  let cleaned = rawPhone.toString().trim().replace(/[^\d+]/g, '');

  if (cleaned.startsWith('+234')) {
    cleaned = cleaned.substring(4);
  } else if (cleaned.startsWith('234')) {
    cleaned = cleaned.substring(3);
  }

  // Remove leading 0 if present (e.g. 0803... -> 803...)
  if (cleaned.startsWith('0')) {
    cleaned = cleaned.substring(1);
  }

  // Valid Nigerian local phone numbers have 10 digits after removing leading 0 / +234
  const isValid = /^[789][01]\d{8}$/.test(cleaned);
  const formatted = `+234${cleaned}`;

  return {
    formatted,
    isValid,
    cleanDigits: cleaned
  };
}

/**
 * Formats Firebase authentication errors into clear, actionable messages for end users
 * without exposing provider internals or credentials to end users.
 */
export function formatAuthError(error) {
  if (!error) return 'An unexpected error occurred. Please try again.';

  const code = error.code || '';
  const message = error.message || '';

  if (import.meta.env.DEV) console.info('[Firebase Auth]', code || error.name || 'unknown');

  switch (code) {
    case 'auth/invalid-app-credential':
    case 'auth/missing-app-credential':
    case 'auth/app-not-authorized':
      return 'Authentication verification failed. Please ensure your domain is added to Firebase Authorized Domains or that test phone numbers are used during development.';

    case 'auth/invalid-verification-code':
    case 'auth/invalid-otp':
      return 'The verification code you entered is invalid. Please check the 6-digit code and try again.';

    case 'auth/code-expired':
      return 'This verification code has expired. Please request a new OTP.';

    case 'auth/invalid-phone-number':
      return 'Please enter a valid Nigerian mobile phone number (e.g. 0803 123 4567).';

    case 'auth/captcha-check-failed':
      return 'Security verification check failed. Please refresh the page and try again.';

    case 'auth/quota-exceeded':
      return 'SMS verification is temporarily unavailable. Please try again later.';

    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a bit and try again.';

    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead, if you originally joined with Google, use the Google button above.';

    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      // One message for all three: never reveal whether the email exists.
      return 'Email or password is incorrect. Please check both and try again.';

    case 'auth/weak-password':
      return 'That password is too weak. Use at least 6 characters.';

    case 'auth/invalid-email':
    case 'auth/missing-email':
      return 'Please enter a valid email address.';

    case 'auth/missing-password':
      return 'Please enter your password.';

    case 'auth/error-code:-39':
    case 'auth/billing-not-enabled':
      return 'SMS verification is temporarily unavailable. Please contact support if this continues.';

    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completion. Please try again.';

    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by the browser. Please allow popups for this site and retry.';

    case 'auth/unauthorized-domain':
      return 'This website is not authorized for sign-in. Please contact support.';

    case 'auth/operation-not-allowed':
      return 'This sign-in provider is not enabled in Firebase Authentication console.';

    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with the same email using a different sign-in method.';

    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact platform support.';

    case 'auth/network-request-failed':
      return 'Network connection error. Please check your internet connectivity and try again.';

    default: {
      // Strip generic Firebase internal prefixes
      const clean = message
        .replace(/^Firebase:\s*/i, '')
        .replace(/\s*\(auth\/[a-z0-9-]+\)\.?$/i, '')
        .trim();
      return clean || 'Authentication failed. Please try again.';
    }
  }
}

/**
 * Friendly, localized message for the custom phone-OTP backend's error
 * codes (POST /api/auth/phone/send-otp and /verify-otp). Returns null
 * when the error is not a phone-OTP error so callers can fall back to
 * formatAuthError. Status fallbacks cover responses without a code:
 * 410 is unambiguously an expired code and 503 unconfigured SMS.
 */
export function phoneOtpErrorMessage(error, t) {
  if (!error || typeof t !== 'function') return null;
  switch (error.code) {
    case 'OTP_INVALID': return t('auth.otpInvalid');
    case 'OTP_EXPIRED': return t('auth.otpExpired');
    case 'OTP_TOO_MANY_ATTEMPTS': return t('auth.otpTooManyAttempts');
    case 'OTP_COOLDOWN': return t('auth.otpCooldown');
    case 'OTP_RATE_LIMITED':
    case 'ACCOUNT_LOCKED':
    case 'OTP_PHONE_RATE_LIMIT': return t('auth.otpRateLimited');
    case 'SMS_NOT_CONFIGURED': return t('auth.smsNotConfigured');
    default: break;
  }
  if (error.status === 410) return t('auth.otpExpired');
  if (error.status === 503) return t('auth.smsNotConfigured');
  if (error.status === 429) return t('auth.otpRateLimited');
  return null;
}
