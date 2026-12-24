#!/usr/bin/env node
/**
 * Generate a VAPID keypair for web push (docs/PUSH_NOTIFICATIONS.md).
 *
 * Run ONCE, locally or on the server:
 *   node scripts/generate-vapid-keys.js
 *
 * Paste the two lines into the backend .env (cPanel api.myartiva.app/.env),
 * then restart the Node app. VAPID_PRIVATE_KEY is a secret: never commit it,
 * never paste it in chat. Rotating keys invalidates every existing browser
 * subscription (users must re-enable push), so keep the pair stable.
 */
const webpush = require('web-push');

const { publicKey, privateKey } = webpush.generateVAPIDKeys();
console.log('# Add to backend .env, then restart the Node app.');
console.log('# VAPID_PRIVATE_KEY is a secret — env only, never commit or share.');
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
console.log('# Optional; defaults to FRONTEND_URL. Must be an https URL or mailto:.');
console.log('# VAPID_SUBJECT=https://myartiva.app');
