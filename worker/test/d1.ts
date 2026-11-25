/**
 * Minimal Cloudflare D1 stand-in on Node's built-in SQLite, for tests.
 * Implements the subset used by the Worker: prepare/bind/first/all/run/batch.
 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const plain = <T>(row: unknown): T => (row ? ({ ...(row as object) } as T) : (null as T));

class Stmt {
  constructor(
    private db: DatabaseSync,
    private sql: string,
    private args: unknown[] = [],
  ) {}
  bind(...args: unknown[]) {
    return new Stmt(this.db, this.sql, args.map((a) => (a === undefined ? null : typeof a === 'boolean' ? Number(a) : a)));
  }
  async first<T>(): Promise<T | null> {
    return plain<T>(this.db.prepare(this.sql).get(...(this.args as never[])));
  }
  async all<T>(): Promise<{ results: T[]; success: true }> {
    return { results: this.db.prepare(this.sql).all(...(this.args as never[])).map((r) => plain<T>(r)), success: true };
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...(this.args as never[]));
    return { success: true, meta: { changes: Number(r.changes) } };
  }
  /** Used by batch (synchronous inside a transaction). */
  exec() {
    const st = this.db.prepare(this.sql);
    return /^\s*(select|with)/i.test(this.sql) ? { results: st.all(...(this.args as never[])) } : { meta: { changes: Number(st.run(...(this.args as never[])).changes) } };
  }
}

export class FakeD1 {
  db = new DatabaseSync(':memory:');
  constructor() {
    this.db.exec('PRAGMA foreign_keys = ON');
    const dir = join(import.meta.dirname, '..', 'migrations');
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) this.db.exec(readFileSync(join(dir, f), 'utf8'));
  }
  prepare(sql: string) {
    return new Stmt(this.db, sql);
  }
  async batch(stmts: Stmt[]) {
    this.db.exec('BEGIN');
    try {
      const out = stmts.map((s) => s.exec());
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
}
