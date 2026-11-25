#!/usr/bin/env node
// Create worker/.dev.vars (local secrets for `wrangler dev`) if it doesn't exist.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { webcrypto as crypto } from 'node:crypto';

const file = join(import.meta.dirname, '..', 'worker', '.dev.vars');
if (existsSync(file)) process.exit(0);
const b64url = (u8) => Buffer.from(u8).toString('base64url');
const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const vars = {
  TOKEN_SECRET: b64url(crypto.getRandomValues(new Uint8Array(32))),
  VAPID_PUBLIC_KEY: b64url(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))),
  VAPID_PRIVATE_JWK: JSON.stringify(await crypto.subtle.exportKey('jwk', kp.privateKey)),
};
writeFileSync(file, Object.entries(vars).map(([k, v]) => `${k}='${v}'`).join('\n') + '\n');
console.log('created worker/.dev.vars');
