import { useEffect, useState } from 'react';
import { AuthService } from '../services/authService';

/**
 * Runtime phone-auth gate for a screen: fetches GET /api/auth/phone/status
 * once per mount. State is null while checking, then true only when the
 * backend confirms SMS is configured; any error fails closed to false.
 * The setter lets a screen fail closed locally too, e.g. when send-otp
 * answers SMS_NOT_CONFIGURED after the status check passed.
 */
export function usePhoneAuthStatus() {
  const [phoneAuthEnabled, setPhoneAuthEnabled] = useState(null);

  useEffect(() => {
    let cancelled = false;
    AuthService.getPhoneAuthStatus()
      .then((status) => { if (!cancelled) setPhoneAuthEnabled(status.enabled === true); })
      .catch(() => { if (!cancelled) setPhoneAuthEnabled(false); });
    return () => { cancelled = true; };
  }, []);

  return [phoneAuthEnabled, setPhoneAuthEnabled];
}
