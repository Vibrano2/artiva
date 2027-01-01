import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const plugin = require('../../plugins/without-fcm-until-configured.js');

test('FCM stripped only until google-services.json exists', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artiva-fcm-'));
  try {
    assert.equal(plugin.isFcmConfigured({}, dir), false);
    fs.writeFileSync(path.join(dir, 'google-services.json'), '{}');
    assert.equal(plugin.isFcmConfigured({}, dir), true);
    assert.equal(
      plugin.isFcmConfigured({ android: { googleServicesFile: './google-services.json' } }, dir),
      true,
    );
    // Configured: plugin returns config untouched (no manifest strip).
    const cfg = { _internal: { projectRoot: dir }, android: {} };
    assert.equal(plugin(cfg), cfg);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('app.config adds googleServicesFile + projectId only when supplied', () => {
  const mobile = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const gs = path.join(mobile, 'google-services.json');
  assert.equal(fs.existsSync(gs), false, 'real google-services.json must not be in repo');
  delete require.cache[require.resolve('../../app.config.js')];
  const load = require('../../app.config.js');
  const before = load();
  assert.equal(before.android.googleServicesFile, undefined);
  // Owner EAS project (eas init --id ...) is committed in app.json.
  assert.equal(before.extra?.eas?.projectId, 'd1837444-686a-46ef-a38a-606a7e58458b');
  assert.equal(before.slug, 'artiva');
  process.env.EAS_PROJECT_ID = 'test-project-id';
  try {
    fs.writeFileSync(gs, '{}');
    const after = load();
    assert.equal(after.android.googleServicesFile, './google-services.json');
    assert.equal(after.extra.eas.projectId, 'test-project-id');
  } finally {
    delete process.env.EAS_PROJECT_ID;
    fs.rmSync(gs, { force: true });
  }
});
