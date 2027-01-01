// Until google-services.json + EAS project exist, Firebase Messaging has
// no config: FirebaseInitProvider fails at cold start and the FCM service
// can never work. Strip both from the manifest; in-app notifications are
// unaffected. Remove this plugin when FCM is configured.
const { withAndroidManifest } = require('expo/config-plugins');
const REMOVE = [
  ['provider', 'com.google.firebase.provider.FirebaseInitProvider'],
  ['service', 'expo.modules.notifications.service.ExpoFirebaseMessagingService'],
  ['service', 'com.google.firebase.messaging.FirebaseMessagingService'],
  ['receiver', 'com.google.firebase.iid.FirebaseInstanceIdReceiver'],
];
module.exports = function withoutFcmUntilConfigured(config) {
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
};
