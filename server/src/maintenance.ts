import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { DB } from './db.ts';

export const TOMBSTONE_TTL_MS = 180 * 86_400_000;

/**
 * Remove tombstones older than `ttl`. Each user's `purged_before` is raised to
 * the cutoff so that a long-offline device pushing an old copy of a purged
 * record cannot bring it back (see /sync).
 */
export function purgeTombstones(db: DB, now = Date.now(), ttl = TOMBSTONE_TTL_MS): number {
  const cutoff = now - ttl;
  const r = db.prepare(`DELETE FROM records WHERE json_extract(data, '$.deleted') = 1 AND updated_at < ?`).run(cutoff);
  db.prepare('UPDATE users SET purged_before = ? WHERE purged_before < ?').run(cutoff, cutoff);
  return Number(r.changes);
}

/** Consistent online copy of the database (`VACUUM INTO`), keeping the newest `keep` files. */
export function backup(db: DB, dir: string, keep = 7, now = new Date()): string {
  mkdirSync(dir, { recursive: true });
  const name = `pomotask-${now.toISOString().slice(0, 19).replace(/[:T]/g, '-')}.db`;
  const file = join(dir, name);
  db.prepare('VACUUM INTO ?').run(file);
  const old = readdirSync(dir)
    .filter((f) => /^pomotask-.*\.db$/.test(f))
    .sort()
    .reverse()
    .slice(keep);
  for (const f of old) rmSync(join(dir, f), { force: true });
  return file;
}
