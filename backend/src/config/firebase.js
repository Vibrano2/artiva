const admin = require('firebase-admin');
const path = require('path');
const fs = require('fs');
const { Logger } = require('../utils/logger');

let initialized = false;

function initFirebase() {
  if (admin.apps.length) return admin.app();

  const projectId = process.env.FIREBASE_PROJECT_ID || 'artiva-f24a8';

  // 1. Check raw JSON key in environment variable
  if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    try {
      const credentials = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
      admin.initializeApp({
        credential: admin.credential.cert(credentials),
        projectId: credentials.project_id || projectId,
        storageBucket: `${projectId}.appspot.com`
      });
      Logger.info('Firebase Admin initialized from FIREBASE_SERVICE_ACCOUNT_KEY');
      initialized = true;
      return admin.app();
    } catch (err) {
      Logger.warn('Failed to parse FIREBASE_SERVICE_ACCOUNT_KEY:', err.message);
    }
  }

  // 2. Check JSON file path (e.g. for cPanel root or local testing)
  const relativeOrAbsPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || 'serviceAccountKey.json';
  const resolvedPath = path.isAbsolute(relativeOrAbsPath)
    ? relativeOrAbsPath
    : path.resolve(process.cwd(), relativeOrAbsPath);

  if (fs.existsSync(resolvedPath)) {
    try {
      const credentials = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
      admin.initializeApp({
        credential: admin.credential.cert(credentials),
        projectId: credentials.project_id || projectId,
        storageBucket: `${projectId}.appspot.com`
      });
      Logger.info(`Firebase Admin initialized from file: ${resolvedPath}`);
      initialized = true;
      return admin.app();
    } catch (err) {
      Logger.warn(`Failed reading service account file at ${resolvedPath}:`, err.message);
    }
  }

  // 3. Fallback to default application credentials
  try {
    admin.initializeApp({
      projectId,
      storageBucket: `${projectId}.appspot.com`
    });
    Logger.info('Firebase Admin initialized with default credentials');
  } catch (err) {
    Logger.error('Failed to initialize Firebase Admin:', err);
  }

  return admin.app();
}

initFirebase();

const db = admin.firestore();
const auth = admin.auth();
const { FieldValue, Timestamp } = admin.firestore;

module.exports = {
  admin,
  db,
  auth,
  FieldValue,
  Timestamp
};
