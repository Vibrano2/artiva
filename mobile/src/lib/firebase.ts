import { initializeApp, getApps, getApp } from 'firebase/app';
// @ts-ignore - RN persistence entry
import { initializeAuth, getAuth } from 'firebase/auth';
// @ts-ignore
import { getReactNativePersistence } from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
const cfg = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};
export const firebaseConfigured = !!(cfg.apiKey && cfg.projectId && cfg.appId);
let _app:any=null;
try { _app = firebaseConfigured ? (getApps().length ? getApp() : initializeApp(cfg as any)) : null; } catch { _app = null; }
export const app = _app;
let _auth:any = null;
if (app) { try { _auth = initializeAuth(app,{persistence:getReactNativePersistence(AsyncStorage)}); } catch { _auth = getAuth(app); } }
export const auth = _auth;
import { getFirestore } from 'firebase/firestore';
let _db:any=null;
try { _db = app ? getFirestore(app) : null; } catch { _db = null; }
export const db = _db;
