/**
 * The trash. Deleting anything leaves a tombstone so the deletion reaches every
 * device; while that tombstone still carries `deletedAt` the record is only in
 * the trash and can come back. Emptying the trash clears `deletedAt`, and the
 * tombstone becomes final.
 *
 * Everything removed by one action shares a `deleteGroup`, so the trash shows
 * one entry per action — "Thư mục A, kèm 2 dự án và 9 nhiệm vụ" — and restoring
 * brings the whole branch back at once.
 */
import type { EntityName, SyncMeta } from './types';

/** How long something stays recoverable. */
export const TRASH_DAYS = 30;

export interface TrashMember {
  entity: EntityName;
  id: string;
  name: string;
}

export interface TrashEntry {
  group: string;
  at: number;
  /** What the user actually deleted; the rest came with it. */
  head: TrashMember;
  members: TrashMember[];
  counts: Partial<Record<EntityName, number>>;
}

type Named = SyncMeta & { name?: string };

/** Which entity a restore should lead with, most containing first. */
const HEAD_ORDER: EntityName[] = ['folders', 'projects', 'tasks', 'subtasks', 'tags', 'pomodoros', 'settings'];

export function trashEntries(tables: Partial<Record<EntityName, Named[]>>, now = Date.now()): TrashEntry[] {
  const cutoff = now - TRASH_DAYS * 86_400_000;
  const byGroup = new Map<string, TrashEntry>();
  for (const [entity, rows] of Object.entries(tables) as [EntityName, Named[] | undefined][]) {
    for (const r of rows ?? []) {
      if (!r.deleted || !r.deletedAt || r.deletedAt < cutoff) continue;
      const group = r.deleteGroup || r.id;
      const member: TrashMember = { entity, id: r.id, name: r.name ?? '' };
      const cur = byGroup.get(group);
      if (!cur) {
        byGroup.set(group, { group, at: r.deletedAt, head: member, members: [member], counts: { [entity]: 1 } });
        continue;
      }
      cur.members.push(member);
      cur.counts[entity] = (cur.counts[entity] ?? 0) + 1;
      cur.at = Math.min(cur.at, r.deletedAt);
      if (HEAD_ORDER.indexOf(entity) < HEAD_ORDER.indexOf(cur.head.entity)) cur.head = member;
    }
  }
  return [...byGroup.values()].sort((a, b) => b.at - a.at);
}

/** Members grouped by entity, ready to hand to the store. */
export function byEntity(entry: TrashEntry): Partial<Record<EntityName, string[]>> {
  const out: Partial<Record<EntityName, string[]>> = {};
  for (const m of entry.members) (out[m.entity] ??= []).push(m.id);
  return out;
}
