process.env.FILE_LINK_SECRET = 'unit-test-file-link-secret';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { signFilePath, verifyFileLink } = require('../src/utils/fileLinks');
const { serveUpload } = require('../src/middleware/upload');

function reqFor(url) {
  const [pathname, query] = url.split('?');
  const parts = pathname.split('/').filter(Boolean);
  return {
    baseUrl: `/${parts.slice(0, 2).join('/')}`,
    path: `/${parts.slice(2).join('/')}`,
    query: Object.fromEntries(new URLSearchParams(query || '')),
  };
}

test('signed file link verifies, tampered/expired/other-path links do not', () => {
  const url = signFilePath('/api/admin/proforma/p1/invoice');
  assert.equal(verifyFileLink(reqFor(url)), true);
  assert.equal(verifyFileLink(reqFor(url.replace('p1', 'p2'))), false);
  const expired = url.replace(/exp=\d+/, `exp=${Date.now() - 1000}`);
  assert.equal(verifyFileLink(reqFor(expired)), false);
  assert.equal(verifyFileLink(reqFor('/api/admin/proforma/p1/invoice')), false);
});

test('serveUpload rejects traversal and wrong-kind paths', () => {
  const res = { setHeader() {}, sendFile() { throw new Error('should not serve'); } };
  assert.throws(() => serveUpload(res, 'uploads/id-documents/../../server.js', ['id-documents']), /File not found/);
  assert.throws(() => serveUpload(res, 'uploads/id-documents/abcdef0123456789.jpg', ['proforma']), /File not found/);
  assert.throws(() => serveUpload(res, null, ['proforma']), /File not found/);
});
