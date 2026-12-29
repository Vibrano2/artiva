import { getApp, getApps, initializeApp } from 'firebase/app';
import { browserLocalPersistence, connectAuthEmulator, getAuth, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
};

const requiredConfig = ['apiKey', 'authDomain', 'projectId', 'appId'];
const missingConfig = requiredConfig.filter((key) => !firebaseConfig[key]);
if (missingConfig.length > 0) {
  throw new Error(`Missing Firebase configuration: ${missingConfig.join(', ')}`);
}

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
let authInstance;
try {
  authInstance = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  });
} catch {
  authInstance = getAuth(app);
}
export const auth = authInstance;
auth.useDeviceLanguage();

// Analytics is non-essential tracking: it is dynamically imported and
// initialised ONLY after explicit analytics consent (and never under
// GPC). No consent = the analytics chunk is not even downloaded.
export let analytics = null;
let analyticsInitStarted = false;
export async function initAnalyticsIfConsented() {
  if (analytics || analyticsInitStarted) return analytics;
  if (typeof window === 'undefined' || !firebaseConfig.measurementId) return null;
  const { hasAnalyticsConsent } = await import('../utils/consent');
  if (!hasAnalyticsConsent()) return null;
  analyticsInitStarted = true;
  try {
    const { getAnalytics, isSupported } = await import('firebase/analytics');
    if (await isSupported()) analytics = getAnalytics(app);
  } catch { /* analytics is optional */ }
  return analytics;
}
if (typeof window !== 'undefined') {
  window.addEventListener('artiva:consent-changed', (event) => {
    if (event.detail?.analytics) void initAnalyticsIfConsented();
    else analytics = null; // withdrawn: stop logging immediately
  });
  void initAnalyticsIfConsented();
}

if (import.meta.env.VITE_USE_FIREBASE_EMULATOR === 'true') {
  try {
    connectAuthEmulator(auth, 'http://127.0.0.1:9095', { disableWarnings: true });
  } catch (error) {
    if (!String(error?.message || '').includes('already been called')) throw error;
  }
}
