#!/usr/bin/env node
/**
 * Verify the generated cPanel staging matches backend/ exactly.
 *
 * Usage: node scripts/verify-cpanel-package.mjs [--out <dir>]
 * Default staging dir is deploy_cpanel/ (generated, gitignored).
 * Exits non-zero and lists every mismatch, missing file, unexpected
 * file, or leaked excluded path (.env, keys, node_modules, uploads
 * contents). `npm run package:cpanel` runs this check itself; this
 * entry point re-checks an existing staging without regenerating it.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyStagedBackend } from './cpanel-package-lib.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const outFlag = args.indexOf('--out');
const outDir = path.resolve(
  rootDir,
  outFlag >= 0 && args[outFlag + 1] ? args[outFlag + 1] : 'deploy_cpanel',
);

const problems = verifyStagedBackend(
  path.join(rootDir, 'backend'),
  path.join(outDir, 'backend'),
);
if (problems.length > 0) {
  console.error(`cPanel staging verification FAILED (${outDir}/backend):`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`cPanel staging verified: ${path.join(outDir, 'backend')} matches backend/`);
