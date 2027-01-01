// Until google-services.json exists, Firebase Messaging has no config:
// FirebaseInitProvider can fail at cold start and FCM can never work.
// Strip both from the manifest; in-app notifications are unaffected.
// Once google-services.json is present (mobile/ root, or the path in
// android.googleServicesFile) this plugin is a no-op, so FCM is kept
// automatically with no manual plugin removal.
const fs = require('fs');
const path = require('path');
const { withAndroidManifest } = require('expo/config-plugins');
const REMOVE = [
  ['provider', 'com.google.firebase.provider.FirebaseInitProvider'],
  ['service', 'expo.modules.notifications.service.ExpoFirebaseMessagingService'],
  ['service', 'com.google.firebase.messaging.FirebaseMessagingService'],
  ['receiver', 'com.google.firebase.iid.FirebaseInstanceIdReceiver'],
];
function isFcmConfigured(config, projectRoot) {
  const root = projectRoot || config?._internal?.projectRoot || process.cwd();
  const candidates = [
    config?.android?.googleServicesFile,
    './google-services.json',
  ].filter(Boolean);
  return candidates.some((p) => {
    try { return fs.existsSync(path.resolve(root, p)); } catch { return false; }
  });
}
function withoutFcmUntilConfigured(config) {
  if (isFcmConfigured(config)) return config;
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application[0];
    for (const [tag, name] of REMOVE) {
      app[tag] = app[tag] || [];
      app[tag] = app[tag].filter((el) => el.$['android:name'] !== name);
      app[tag].push({ $: { 'android:name': name, 'tools:node': 'remove' } });
    }
    cfg.modResults.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    return cfg;
  });
}
module.exports = withoutFcmUntilConfigured;
module.exports.isFcmConfigured = isFcmConfigured;
module.exports.REMOVE = REMOVE;
