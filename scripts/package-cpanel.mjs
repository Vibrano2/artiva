#!/usr/bin/env node
/**
 * Stage cPanel deployment artifacts (cross-platform; no zip library needed).
 *
 * Copies:
 *   backend/  -> <out>/backend   (incl. package-lock.json and .env.example;
 *                                 excl. node_modules, uploads contents, .env*,
 *                                 service-account keys, *.pem/*.key, logs)
 *   dist/     -> <out>/frontend  (only if a frontend build exists)
 *
 * Default <out> is deploy_cpanel/. Override with --out <dir> (e.g. for a
 * dry run: node scripts/package-cpanel.mjs --out /tmp/artiva-stage).
 *
 * This script only stages files locally. It does not zip, upload, or deploy:
 * zip each staged folder yourself (or upload the folders) and follow
 * CPANEL_DEPLOYMENT_GUIDE.md. The legacy Windows PowerShell equivalent is
 * scripts/package-cpanel.ps1 (`npm run package:cpanel:windows`); note it
 * does not copy package-lock.json, so prefer this script.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

const EXCLUDED_DIRS = new Set(['node_modules', 'uploads', '.git']);
function backendFilter(src) {
  const base = path.basename(src);
  if (EXCLUDED_DIRS.has(base)) return false;
  if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) return false;
  if (base === 'serviceAccountKey.json' || /serviceAccount.*\.json$/i.test(base)) return false;
  if (/-firebase-adminsdk-.*\.json$/.test(base)) return false;
  if (/\.(pem|key|log)$/.test(base)) return false;
  return true;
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

const distDir = path.join(rootDir, 'dist');
if (existsSync(path.join(distDir, 'index.html'))) {
  const frontendDest = path.join(outDir, 'frontend');
  stage(distDir, frontendDest);
  console.log(`Frontend staged: ${frontendDest}`);
} else {
  console.log('Frontend NOT staged: no dist/index.html — run `npm run build` first.');
}

console.log(`
Next steps (manual, see CPANEL_DEPLOYMENT_GUIDE.md):
  1. Zip the staged backend/ and frontend/ folders (or upload them as-is).
  2. Backend zip  -> extract into the cPanel Node.js app root, create .env
     from .env.example (real values only on the server), run NPM Install,
     restart the app.
  3. Frontend zip -> extract into the frontend document root (public_html
     or subdomain root), keeping .htaccess.
  4. Confirm uploads/ exists in the app root, is writable by the app user,
     and is not web-accessible.`);
