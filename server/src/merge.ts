/**
 * Field-level last-writer-wins merge.
 *
 * Every synced record may carry `_ft`: a map field → timestamp of the last
 * change to that field. Merging two versions keeps, per field, the value with
 * the newer timestamp, so concurrent offline edits to *different* fields of the
 * same record (name on one device, note on another) are both kept.
 * Records without `_ft` (older data) count every field as changed at `updatedAt`.
 *
 * Copy of client/src/core/merge.ts — keep both in sync (tests on both sides).
 */
export type FieldTimes = Record<string, number>;
export interface Versioned {
  id: string;
  updatedAt: number;
  _ft?: FieldTimes;
  [k: string]: unknown;
}

/** Keys that are bookkeeping, not data. */
const META = new Set(['id', 'updatedAt', '_ft', 'dirty']);

const fieldTime = (r: Versioned, k: string) => r._ft?.[k] ?? r.updatedAt;

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Field times for a local edit: fields whose value changed get `now`. */
export function stampFields(prev: Versioned | undefined, next: Versioned, now: number): FieldTimes {
  const ft: FieldTimes = {};
  const keys = new Set([...Object.keys(next), ...(prev ? Object.keys(prev) : [])]);
  for (const k of keys) {
    if (META.has(k)) continue;
    ft[k] = prev && same(prev[k], next[k]) ? fieldTime(prev, k) : now;
  }
  return ft;
}

/** Merge two versions of the same record. Ties keep `a`. */
export function mergeRecords<T extends Versioned>(a: T, b: T): T {
  const out: Versioned = { id: a.id, updatedAt: Math.max(a.updatedAt, b.updatedAt) };
  const ft: FieldTimes = {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (META.has(k)) continue;
    const ta = k in a ? fieldTime(a, k) : -1;
    const tb = k in b ? fieldTime(b, k) : -1;
    if (tb > ta) {
      out[k] = b[k];
      ft[k] = tb;
    } else {
      out[k] = a[k];
      ft[k] = ta;
    }
  }
  out._ft = ft;
  return out as T;
}

/** True if `merged` carries data newer than `base` (so `base`'s holder must update). */
export function isNewer(merged: Versioned, base: Versioned): boolean {
  for (const k of Object.keys(merged)) {
    if (META.has(k)) continue;
    if (fieldTime(merged, k) > fieldTime(base, k) || !same(merged[k], base[k])) return true;
  }
  return false;
}
