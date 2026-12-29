import { app } from './firebase';

let dbPromise = null;

/**
 * Firestore is loaded on demand only. Keeping it out of the initial
 * bundle saves roughly 450 KB for signed-out visitors on slow networks;
 * notifications are the only web feature that needs it.
 */
export function getDb() {
  if (!dbPromise) {
    dbPromise = import('firebase/firestore').then((firestore) => {
      const db = firestore.getFirestore(app);
      if (import.meta.env.VITE_USE_FIREBASE_EMULATOR === 'true') {
        try {
          firestore.connectFirestoreEmulator(db, '127.0.0.1', 8085);
        } catch (error) {
          if (!String(error?.message || '').includes('already been called')) throw error;
        }
      }
      return { db, ...firestore };
    });
  }
  return dbPromise;
}
