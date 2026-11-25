#!/usr/bin/env node
/**
 * One-command deploy of Pomotask to Cloudflare (free tier).
 *
 *   npx wrangler login      (once, opens the browser)
 *   npm run deploy
 *
 * What it does (idempotent – safe to run again for updates):
 *  1. creates the D1 database "pomotask" if missing and writes its id into worker/wrangler.toml
 *  2. generates secrets once (token signing key, VAPID keys for push) and uploads them
 *  3. applies database migrations
 *  4. builds the web app and deploys the Worker (API + app on one URL)
 *
 * Generated secrets are kept in worker/.deploy-secrets.json (git-ignored) so
 * updates keep users signed in and push subscriptions valid.
 */
import { execSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { webcrypto as crypto } from 'node:crypto';

const root = join(import.meta.dirname, '..');
const workerDir = join(root, 'worker');
const tomlPath = join(workerDir, 'wrangler.toml');
const secretsPath = join(workerDir, '.deploy-secrets.json');
const isWin = process.platform === 'win32';

const sh = (cmd, opts = {}) => execSync(cmd, { cwd: workerDir, stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8', ...opts });
const step = (s) => console.log(`\n▶ ${s}`);

function wrangler(args, { input, capture = true } = {}) {
  const r = spawnSync(isWin ? 'npx.cmd' : 'npx', ['wrangler', ...args], { cwd: workerDir, input, encoding: 'utf8', stdio: [input ? 'pipe' : 'inherit', capture ? 'pipe' : 'inherit', 'inherit'], shell: isWin });
  if (r.status !== 0) throw new Error(`wrangler ${args.join(' ')} failed`);
  return r.stdout ?? '';
}

const b64url = (u8) => Buffer.from(u8).toString('base64url');

async function makeSecrets() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return {
    TOKEN_SECRET: b64url(crypto.getRandomValues(new Uint8Array(32))),
    VAPID_PUBLIC_KEY: b64url(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))),
    VAPID_PRIVATE_JWK: JSON.stringify(await crypto.subtle.exportKey('jwk', kp.privateKey)),
  };
}

async function main() {
  step('Checking Cloudflare login');
  try {
    const who = wrangler(['whoami']);
    if (/not authenticated|You are not/i.test(who)) throw new Error();
    console.log(who.split('\n').find((l) => /account|email|logged/i.test(l)) ?? 'ok');
  } catch {
    console.error('\nPlease run:  npx wrangler login   (then run npm run deploy again)');
    process.exit(1);
  }

  step('D1 database');
  let toml = readFileSync(tomlPath, 'utf8');
  if (/database_id = "0{8}-/.test(toml)) {
    let id;
    const list = wrangler(['d1', 'list', '--json']);
    const existing = JSON.parse(list.slice(list.indexOf('['))).find((d) => d.name === 'pomotask');
    if (existing) id = existing.uuid;
    else {
      const out = wrangler(['d1', 'create', 'pomotask']);
      id = /database_id\s*=\s*"([0-9a-f-]{36})"/.exec(out)?.[1] ?? /"database_id":\s*"([0-9a-f-]{36})"/.exec(out)?.[1] ?? /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/.exec(out)?.[1];
    }
    if (!id) throw new Error('Could not determine the D1 database id');
    toml = toml.replace(/database_id = "[^"]*"/, `database_id = "${id}"`);
    writeFileSync(tomlPath, toml);
    console.log(`database_id = ${id}`);
  } else console.log('already configured');

  step('Secrets');
  const fresh = !existsSync(secretsPath);
  const secrets = fresh ? await makeSecrets() : JSON.parse(readFileSync(secretsPath, 'utf8'));
  if (fresh) writeFileSync(secretsPath, JSON.stringify(secrets, null, 2));
  // Upload on first run (and whenever the file is new); wrangler secret bulk reads JSON from a file.
  if (fresh || process.argv.includes('--secrets')) {
    const tmp = join(workerDir, '.secrets-upload.json');
    writeFileSync(tmp, JSON.stringify(secrets));
    try {
      // The Worker must exist before secrets can be attached; deploy a first version if needed.
      try {
        wrangler(['secret', 'bulk', tmp]);
      } catch {
        sh('npm run build -w client', { cwd: root, stdio: 'inherit' });
        wrangler(['deploy'], { capture: false });
        wrangler(['secret', 'bulk', tmp]);
      }
    } finally {
      rmSync(tmp, { force: true });
    }
    console.log('uploaded TOKEN_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_JWK');
  } else console.log('kept existing secrets (use --secrets to re-upload)');

  step('Database migrations');
  wrangler(['d1', 'migrations', 'apply', 'pomotask', '--remote'], { capture: false, input: 'y\n' });

  step('Building the web app');
  sh('npm run build -w client', { cwd: root, stdio: 'inherit' });

  step('Deploying the Worker');
  const out = wrangler(['deploy']);
  process.stdout.write(out);
  const url = /https:\/\/[a-z0-9.-]+\.workers\.dev/.exec(out)?.[0];
  console.log('\n✔ Done.');
  if (url) {
    console.log(`\n  App (iPhone: open in Safari → Share → Add to Home Screen):  ${url}`);
    console.log(`  Sync server for the Windows app:                           ${url}/api`);
    console.log(`\n  Windows installer pointing at it:  set VITE_SYNC_URL=${url}/api && npm run dist:win`);
  }
}

main().catch((e) => {
  console.error(`\n✖ ${e.message}`);
  process.exit(1);
});
