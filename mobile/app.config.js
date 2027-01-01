// Dynamic layer over app.json so push setup needs no manual config edits:
// - google-services.json present in mobile/ -> android.googleServicesFile
//   is set automatically (absent -> omitted, so prebuild never fails and
//   the without-fcm plugin strips FCM until it exists).
// - EAS_PROJECT_ID env (or extra.eas.projectId already in app.json after
//   `eas init`) -> extra.eas.projectId for Expo push tokens.
const fs = require('fs');
const path = require('path');
const base = require('./app.json').expo;

module.exports = () => {
  const config = JSON.parse(JSON.stringify(base));
  if (fs.existsSync(path.join(__dirname, 'google-services.json'))) {
    config.android = { ...config.android, googleServicesFile: './google-services.json' };
  }
  const projectId = process.env.EAS_PROJECT_ID || config.extra?.eas?.projectId;
  if (projectId) {
    config.extra = { ...config.extra, eas: { ...(config.extra?.eas || {}), projectId } };
  }
  return config;
};
