const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }

// Owner bug 2026-12-29: clicking Fund on the wallet landed on the
// Fixed-Price Services catalogue. Root cause: the wallet screen had
// no URL path, so the address bar kept the previous pathname (e.g.
// /catalogue) while the wallet was on screen, and the Fund/Withdraw
// hash anchors could reload the SPA onto that stale route.
test('wallet and dashboards have real URL paths', () => {
  const routes = read('src/utils/siteRoutes.js');
  assert.match(routes, /wallet: '\/wallet'/);
  assert.match(routes, /client_dash: '\/dashboard'/);
  assert.match(routes, /artisan_dash: '\/artisan-dashboard'/);
  // Authenticated routes stay out of the indexable set.
  const indexable = routes.match(/INDEXABLE_SCREENS = new Set\(\[([\s\S]*?)\]\)/)[1];
  assert.ok(!/'wallet'|'client_dash'|'artisan_dash'/.test(indexable));
});

test('wallet Fund/Withdraw are scroll buttons, not hash anchors', () => {
  const wallet = read('src/screens/WalletScreen.jsx');
  assert.ok(!/href="#(fund|withdraw)-wallet"/.test(wallet), 'hash anchor can reload SPA onto stale route');
  assert.match(wallet, /scrollToSection\('fund-wallet', 'fund-amount'\)/);
  assert.match(wallet, /scrollToSection\('withdraw-wallet'\)/);
});

test('wallet deposit callback returns to /wallet, verify failure stays there', () => {
  // backend/ is the only committed copy; the cPanel staging is generated
  // from it and verified by scripts/verify-cpanel-package.mjs.
  assert.match(
    read('backend/src/services/wallet.js'),
    /callbackUrl: `\$\{frontend\}\/wallet\?wallet_deposit=/,
  );
  const app = read('src/App.jsx');
  assert.match(app, /startsWith\('wallet_deposit_'\) \? 'wallet' : dashboard/);
});
