const express = require('express');
const router = express.Router();

/**
 * Public mobile app config (force-update + maintenance gate).
 * GET /api/app/config — no auth, no user data, env-driven, fail-open:
 * unset/invalid env means no forced update and no maintenance, so a
 * config mistake can never lock every installed app out.
 *   APP_MIN_VERSION          e.g. 1.2.0 (older builds must update)
 *   APP_LATEST_VERSION       e.g. 1.3.0 (informational)
 *   APP_MAINTENANCE          "true" shows the maintenance screen
 *   APP_MAINTENANCE_MESSAGE  shown on that screen (plain text)
 *   APP_ANDROID_STORE_URL / APP_IOS_STORE_URL  update buttons (optional)
 */
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const cleanVersion = (v) => (VERSION_RE.test(String(v || '').trim()) ? String(v).trim() : null);
const cleanUrl = (v) => {
  try {
    const u = new URL(String(v || ''));
    return u.protocol === 'https:' ? u.toString() : null;
  } catch { return null; }
};

function appConfig(env = process.env) {
  return {
    min_version: cleanVersion(env.APP_MIN_VERSION) || '0.0.0',
    latest_version: cleanVersion(env.APP_LATEST_VERSION),
    maintenance: String(env.APP_MAINTENANCE || '').toLowerCase() === 'true',
    message: String(env.APP_MAINTENANCE_MESSAGE || '').slice(0, 300) || null,
    android_store_url: cleanUrl(env.APP_ANDROID_STORE_URL),
    ios_store_url: cleanUrl(env.APP_IOS_STORE_URL),
  };
}

router.get('/config', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=60');
  return res.json({ success: true, data: appConfig() });
});

module.exports = router;
module.exports.appConfig = appConfig;
