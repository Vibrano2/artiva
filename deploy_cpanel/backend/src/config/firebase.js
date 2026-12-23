const admin = require('firebase-admin');
const path = require('path');
const fs = require('fs');
const { Logger } = require('../utils/logger');

let testOverride = null;
let initAttempted = false;
let initError = null;

function initFirebase() {
  if (admin.apps.length) return admin.app();
  if (initAttempted) return null;
  initAttempted = true;

  const projectId = process.env.FIREBASE_PROJECT_ID || null; // no hardcoded fallback
  let credentials = null;

  if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    try { credentials = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY); }
    catch (err) { initError = new Error('FIREBASE_SERVICE_ACCOUNT_KEY is not valid JSON'); Logger.error(initError.message); return null; }
  } else {
    const p = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (p) {
      const resolved = path.isAbsolute(p) ? p : path.resolve(process.cwd(), p);
      if (fs.existsSync(resolved)) {
        try { credentials = JSON.parse(fs.readFileSync(resolved, 'utf8')); }
        catch (err) { initError = new Error(`Failed reading service account file at ${resolved}`); Logger.error(initError.message); return null; }
      } else {
        initError = new Error(`Firebase service account file not found at ${resolved}`);
      }
    }
  }

  if (!credentials) {
    if (!initError) initError = new Error('Firebase credentials are not configured (set FIREBASE_SERVICE_ACCOUNT_KEY or FIREBASE_SERVICE_ACCOUNT_PATH)');
    if (process.env.NODE_ENV === 'production') throw initError;
    Logger.warn(`${initError.message}; Firebase-backed routes will return 503 until configured.`);
    return null;
  }

  const effectiveProject = credentials.project_id || projectId;
  if (!effectiveProject) {
    initError = new Error('FIREBASE_PROJECT_ID is not configured and credentials carry no project_id');
    if (process.env.NODE_ENV === 'production') throw initError;
    Logger.warn(initError.message);
    return null;
  }

  admin.initializeApp({
    credential: admin.credential.cert(credentials),
    projectId: effectiveProject,
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || `${effectiveProject}.appspot.com`,
  });
  Logger.info('Firebase Admin initialized');
  return admin.app();
}

function requireApp() {
  const app = initFirebase();
  if (!app) {
    const err = new Error(initError ? initError.message : 'Firebase is not configured');
    err.status = 503; err.code = 'FIREBASE_NOT_CONFIGURED';
    throw err;
  }
  return app;
}

module.exports = {
  admin,
  get db() { return testOverride?.db || requireApp().firestore(); },
  get auth() { return testOverride?.auth || requireApp().auth(); },
  get FieldValue() { return testOverride?.FieldValue || admin.firestore.FieldValue; },
  Timestamp: admin.firestore.Timestamp,
  isConfigured: () => Boolean(testOverride || admin.apps.length || (() => { try { return Boolean(initFirebase()); } catch { return false; } })()),
  _setForTests(override) { testOverride = override; },
};
