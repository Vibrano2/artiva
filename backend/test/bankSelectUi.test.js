const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }
function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(jsx?|tsx?)$/.test(entry.name)) out.push(full);
  }
  return out;
}

// Owner rule 2026-12-29: Nigerians do not use bank codes. Users select
// their bank by name; the Paystack code stays an internal payload value.
test('no user-facing bank code label or input in web or mobile', () => {
  const files = [
    ...walk(path.join(root, 'src')),
    ...walk(path.join(root, 'mobile', 'app')),
    ...walk(path.join(root, 'mobile', 'src', 'locales')),
  ];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(!/Bank code|bank-code|withdrawBankCode/.test(text), `${path.relative(root, file)} exposes bank code to users`);
  }
});

test('bank picker selects by name and keeps code as internal value', () => {
  const picker = read('src/components/BankSelect.jsx');
  assert.match(picker, /option key=\{bank\.code[^}]*\} value=\{bank\.code\}>\{bank\.name\}/);
  for (const screen of ['src/screens/WalletScreen.jsx', 'src/screens/ArtisanSignupScreen.jsx', 'src/screens/AcademyScreen.jsx']) {
    assert.match(read(screen), /BankSelect/, `${screen} must use the bank-by-name picker`);
  }
  const mobileWallet = read('mobile/app/wallet.tsx');
  assert.match(mobileWallet, /Select your bank/);
  assert.match(mobileWallet, /\{b\.name\}/);
});
