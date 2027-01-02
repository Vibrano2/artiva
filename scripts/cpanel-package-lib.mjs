/**
 * Shared rules for generating and verifying the cPanel deploy staging.
 *
 * `backend/` is the single source of truth. `deploy_cpanel/` is generated
 * output (gitignored, never committed): `npm run package:cpanel` stages it
 * The committed backend/.htaccess is a placeholder Passenger block
 * (/home/username/api) and is NEVER staged: extracting it over the live
 * app root overwrites the real Passenger config and 503s the API
 * (deploy incident 2026-12-31). The live .htaccess stays server-owned.
 * from `backend/` and then verifies the staged copy matches the source.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

export const EXCLUDED_DIRS = new Set(['node_modules', 'uploads', '.git']);

/** True when a backend path may be staged (no secrets, no runtime data). */
export function backendFilter(src) {
  const base = path.basename(src);
  if (EXCLUDED_DIRS.has(base)) return false;
  if (base === '.htaccess') return false; // placeholder Passenger block, server-owned live
  if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) return false;
  if (base === 'serviceAccountKey.json' || /serviceAccount.*\.json$/i.test(base)) return false;
  if (/-firebase-adminsdk-.*\.json$/.test(base)) return false;
  if (/\.(pem|key|log|p12|pfx|enc)$/.test(base)) return false;
  if (['credentials.json','.envrc','.backup-encryption-key'].includes(base)) return false;
  if (/^id_(rsa|ed25519|ecdsa)/.test(base)) return false;
  return true;
}

/** Relative file paths under dir, applying backendFilter to every entry. */
export function listBackendFiles(dir, base = dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (!backendFilter(full)) continue;
    if (entry.isDirectory()) files.push(...listBackendFiles(full, base));
    else if (entry.isFile()) files.push(path.relative(base, full));
  }
  return files.sort();
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/**
 * Verify stagedBackendDir is exactly backendDir minus excluded paths:
 * same file list, same contents, empty uploads/, no secrets staged.
 * Returns a list of problems (empty when the staging is exact).
 */
export function verifyStagedBackend(backendDir, stagedBackendDir) {
  const problems = [];
  if (!existsSync(stagedBackendDir)) {
    return [`staged backend missing: ${stagedBackendDir} (run npm run package:cpanel)`];
  }
  const expected = listBackendFiles(backendDir);
  const staged = listBackendFiles(stagedBackendDir);
  for (const rel of expected) {
    if (!staged.includes(rel)) problems.push(`missing from staging: ${rel}`);
  }
  for (const rel of staged) {
    // BUILD-INFO.json is a generated stamp written by package-cpanel.mjs
    // after verification; it is the only allowed non-backend file.
    if (rel === 'BUILD-INFO.json') continue;
    if (!expected.includes(rel)) problems.push(`unexpected in staging: ${rel}`);
  }
  const buildInfoPath = path.join(stagedBackendDir, 'BUILD-INFO.json');
  if (existsSync(buildInfoPath)) {
    try {
      const info = JSON.parse(readFileSync(buildInfoPath, 'utf8'));
      if (!info.gitSha) problems.push('BUILD-INFO.json missing gitSha');
    } catch {
      problems.push('BUILD-INFO.json is not valid JSON');
    }
  }
  for (const rel of expected) {
    if (!staged.includes(rel)) continue;
    if (sha256(path.join(backendDir, rel)) !== sha256(path.join(stagedBackendDir, rel))) {
      problems.push(`content differs from backend/: ${rel}`);
    }
  }
  // Excluded paths must not have leaked into the staging at all.
  for (const rel of ['.env', 'node_modules', '.htaccess']) {
    if (existsSync(path.join(stagedBackendDir, rel))) {
      problems.push(`excluded path staged: ${rel}`);
    }
  }
  const uploads = path.join(stagedBackendDir, 'uploads');
  if (!existsSync(uploads) || !statSync(uploads).isDirectory()) {
    problems.push('staged uploads/ directory missing');
  } else if (readdirSync(uploads).length > 0) {
    problems.push('staged uploads/ must be empty (runtime data is never packaged)');
  }
  return problems;
}
