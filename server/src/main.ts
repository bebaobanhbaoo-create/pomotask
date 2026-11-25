import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from './db.ts';
import { createApp } from './app.ts';
import { createMailer } from './mail.ts';
import { backup, purgeTombstones } from './maintenance.ts';

const dataDir = process.env.DATA_DIR ?? join(import.meta.dirname, '..', 'data');
mkdirSync(dataDir, { recursive: true });

// Persist a random signing secret on first start unless one is provided.
const secretFile = join(dataDir, 'secret');
const secret = process.env.TOKEN_SECRET ?? (existsSync(secretFile) ? readFileSync(secretFile, 'utf8').trim() : (() => {
  const s = randomBytes(32).toString('hex');
  writeFileSync(secretFile, s, { mode: 0o600 });
  return s;
})());

const db = openDb(join(dataDir, 'pomotask.db'));
const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '0.0.0.0';

// Daily maintenance: purge old tombstones and keep 7 daily backups.
const backupDir = process.env.BACKUP_DIR ?? join(dataDir, 'backups');
const daily = () => {
  try {
    const n = purgeTombstones(db);
    const file = backup(db, backupDir);
    console.log(`[maintenance] purged ${n} tombstones, backup ${file}`);
  } catch (e) {
    console.error('[maintenance] failed', e);
  }
};
setTimeout(daily, 60_000).unref();
setInterval(daily, 86_400_000).unref();

createServer(createApp({ db, secret, sendMail: createMailer(), publicUrl: process.env.PUBLIC_URL })).listen(port, host, () => {
  console.log(`Pomotask sync server listening on http://${host}:${port}`);
});
