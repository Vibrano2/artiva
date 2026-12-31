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
  assert.match(picker, /onClick=\{\(\) => choose\(bank\)\}/);
  assert.match(picker, /<span>\{bank\.name\}<\/span>/);
  assert.match(picker, /onChange\(bank\.code\)/);
  for (const screen of ['src/screens/WalletScreen.jsx', 'src/screens/ArtisanSignupScreen.jsx', 'src/screens/AcademyScreen.jsx']) {
    assert.match(read(screen), /BankAccountFields/, `${screen} must use the bank-by-name fields`);
  }
  const mobileWallet = read('mobile/app/(tabs)/wallet.tsx');
  assert.match(mobileWallet, /Search bank name/);
  assert.match(mobileWallet, /\{b\.name\}/);
});

// Owner rule 2026-12-29: Nigeria withdrawal fields are account number,
// account name, bank. Account name auto-fills from resolve and must be
// confirmed; a failed resolve never saves an unverified name.
test('bank form order is account number, account name, bank', () => {
  const fields = read('src/components/BankAccountFields.jsx');
  const numberAt = fields.indexOf('labels.accountNumber');
  const nameAt = fields.indexOf('labels.accountName');
  const bankAt = fields.indexOf('<BankSelect');
  assert.ok(numberAt > -1 && nameAt > numberAt && bankAt > nameAt, 'web field order');
  assert.match(fields, /resolveBankAccount\(accountNumber, bankCode\)/);
  assert.match(fields, /readOnly/);
  assert.match(fields, /confirmed === true/);
  for (const screen of ['src/screens/WalletScreen.jsx', 'src/screens/ArtisanSignupScreen.jsx', 'src/screens/AcademyScreen.jsx']) {
    assert.match(read(screen), /BankAccountFields/, `${screen} must use Nigeria bank fields`);
    assert.match(read(screen), /bankFieldsReady/, `${screen} must gate save on confirmed name`);
  }
  const mobileWallet = read('mobile/app/(tabs)/wallet.tsx');
  const mNumber = mobileWallet.indexOf('Account number (10 digits)');
  const mName = mobileWallet.indexOf('label="Account name"');
  const mBank = mobileWallet.indexOf('label="Bank"');
  assert.ok(mNumber > -1 && mName > mNumber && mBank > mName, 'mobile field order');
  assert.match(mobileWallet, /resolve-account/);
  assert.match(mobileWallet, /bankConfirmed/);
});

test('resolve-account is open to signed-in wallet users, save re-resolves', () => {
  const payments = read('backend/src/routes/payments.js');
  assert.ok(!payments.includes('ARTISAN_ONLY'), 'clients must resolve withdrawal account name');
  assert.match(payments, /resolveLimiter/);
  const wallet = read('backend/src/services/wallet.js');
  assert.match(wallet, /resolveAccount\(\{ accountNumber, bankCode \}\)/);
  assert.match(wallet, /bank_name: bank\.bankName/);
  assert.ok(!wallet.includes('bank_code: bank.bankCode'), 'bank code not exposed in bank view');
});
