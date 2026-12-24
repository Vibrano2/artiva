import { useEffect, useState } from 'react';
import { AuthService } from '../services/authService';

/**
 * Runtime phone-auth gate for a screen: fetches GET /api/auth/phone/status
 * once per mount and reports whether the phone form may be enabled.
 * Starts (and stays, on any error) disabled — fail closed, so the
 * "Coming soon" state shows until the backend confirms SMS is configured.
 * The setter lets a screen fail closed locally too, e.g. when send-otp
 * answers SMS_NOT_CONFIGURED after the status check passed.
 */
export function usePhoneAuthStatus() {
  const [phoneAuthEnabled, setPhoneAuthEnabled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    AuthService.getPhoneAuthStatus()
      .then((status) => { if (!cancelled) setPhoneAuthEnabled(status.enabled === true); })
      .catch(() => { if (!cancelled) setPhoneAuthEnabled(false); });
    return () => { cancelled = true; };
  }, []);

  return [phoneAuthEnabled, setPhoneAuthEnabled];
}
