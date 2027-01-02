#!/usr/bin/env node
/**
 * Stage cPanel deployment artifacts (cross-platform; no zip library needed).
 *
 * Copies:
 *   backend/  -> <out>/backend   (incl. package-lock.json and .env.example;
 *                                 excl. node_modules, uploads contents, .env*, .htaccess (placeholder
 *                                 Passenger block; live one is server-owned),
 *                                 service-account keys, *.pem/*.key, logs)
 *   dist/     -> <out>/frontend  (only if a frontend build exists)
 *
 * Default <out> is deploy_cpanel/. Override with --out <dir> (e.g. for a
 * dry run: node scripts/package-cpanel.mjs --out /tmp/artiva-stage).
 * The staging is generated output: gitignored, never committed. backend/
 * is the only committed copy; after staging, this script verifies the
 * staged backend matches backend/ exactly and fails if it does not.
 *
 * This script only stages files locally. It does not zip, upload, or deploy:
 * zip each staged folder yourself (or upload the folders) and follow
 * DEPLOY.md.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backendFilter, verifyStagedBackend } from './cpanel-package-lib.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const outFlag = args.indexOf('--out');
const outDir = path.resolve(
  rootDir,
  outFlag >= 0 && args[outFlag + 1] ? args[outFlag + 1] : 'deploy_cpanel',
);

if (outDir === rootDir || outDir === path.parse(outDir).root) {
  console.error(`Refusing to stage into ${outDir}`);
  process.exit(1);
}

// Never stage a real credential: if backend/.env.example still contains a
// full-length Paystack secret, stop instead of copying it into the package.
const envExample = path.join(rootDir, 'backend', '.env.example');
if (existsSync(envExample)) {
  const text = readFileSync(envExample, 'utf8');
  if (/\b[sp]k_(test|live)_[A-Za-z0-9]{20,}/.test(text)) {
    console.error(
      'backend/.env.example appears to contain a real Paystack key. ' +
        'Replace it with a placeholder and rotate that key before packaging.',
    );
    process.exit(1);
  }
}

function stage(srcDir, destDir, filter) {
  rmSync(destDir, { recursive: true, force: true });
  mkdirSync(destDir, { recursive: true });
  cpSync(srcDir, destDir, { recursive: true, filter });
}

const backendDest = path.join(outDir, 'backend');
stage(path.join(rootDir, 'backend'), backendDest, backendFilter);
// The backend expects an uploads/ directory to exist and be writable on the
// server; stage it empty (contents are runtime data, never packaged).
mkdirSync(path.join(backendDest, 'uploads'), { recursive: true });
console.log(`Backend staged:  ${backendDest}`);

const problems = verifyStagedBackend(path.join(rootDir, 'backend'), backendDest);
if (problems.length > 0) {
  console.error('Staged backend does not match backend/:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log('Backend verified: staged copy matches backend/ exactly.');

const distDir = path.join(rootDir, 'dist');
if (existsSync(path.join(distDir, 'index.html'))) {
  // Refuse a stale frontend: dist older than the newest frontend source
  // silently ships old UI with a new backend.
  const newestSource = (dir) => readdirSync(dir, { withFileTypes: true }).reduce((max, e) => {
    const full = path.join(dir, e.name);
    return Math.max(max, e.isDirectory() ? newestSource(full) : statSync(full).mtimeMs);
  }, 0);
  const sourceMtime = Math.max(
    newestSource(path.join(rootDir, 'src')),
    statSync(path.join(rootDir, 'index.html')).mtimeMs,
  );
  if (statSync(path.join(distDir, 'index.html')).mtimeMs < sourceMtime) {
    console.error('dist/ is older than src/: run `npm run build` before packaging.');
    process.exit(1);
  }
  const frontendDest = path.join(outDir, 'frontend');
  stage(distDir, frontendDest);
  let gitSha = 'unknown'; let dirtyCount = 0;
  try {
    gitSha = execSync('git rev-parse HEAD', { cwd: rootDir }).toString().trim();
    dirtyCount = execSync('git status --porcelain', { cwd: rootDir }).toString().split('\n').filter(Boolean).length;
  } catch { /* stamp only */ }
  if (dirtyCount && process.env.ALLOW_DIRTY_PACKAGE !== '1') {
    throw new Error(`Refusing to package dirty tree (${dirtyCount} paths). Commit first or ALLOW_DIRTY_PACKAGE=1 for local preview only.`);
  }
  const buildInfo = JSON.stringify({ gitSha, dirty: dirtyCount > 0, dirtyCount, packagedAt: new Date().toISOString() }, null, 2);
  writeFileSync(path.join(frontendDest, 'BUILD-INFO.json'), buildInfo);
  writeFileSync(path.join(backendDest, 'BUILD-INFO.json'), buildInfo);
  console.log(`Frontend staged: ${frontendDest} (git ${gitSha.slice(0, 7)})`);
} else {
  console.log('Frontend NOT staged: no dist/index.html — run `npm run build` first.');
}

console.log(`
Next steps (manual, see DEPLOY.md):
  1. Zip the staged backend/ and frontend/ folders (or upload them as-is).
  2. Backend zip  -> extract into the cPanel Node.js app root, create .env
     from .env.example (real values only on the server), run NPM Install,
     restart the app. Keep the live .htaccess (Passenger block): the
     package deliberately contains none.
  3. Frontend zip -> extract into the frontend document root (public_html
     or subdomain root), keeping .htaccess.
  4. Confirm uploads/ exists in the app root, is writable by the app user,
     and is not web-accessible.`);
