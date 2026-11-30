/**
 * Shared ground for the MCP tools: reading the account out of D1, writing
 * records back the way /sync does, and the account's wall clock.
 */
import { buildExport, planImport, tzShift, type ImportPlan, type XDoc } from '../../client/src/core/exchange';
import { dayKey } from '../../client/src/core/dates';
import type { Folder, Pomodoro, Project, Settings, Subtask, Tag, Task } from '../../client/src/core/types';
import { uuid } from './crypto';
import type { Env } from './app';

/**
 * The account's wall clock. The worker runs in UTC, so without this a plan
 * saying "today" or "09:00" would land on the wrong day and seven hours late.
 */
export const TZ_OFFSET_MINUTES = 7 * 60;
export const TZ_NAME = 'Asia/Ho_Chi_Minh';
/** Now, as the account's calendar sees it. */
export const localNow = () => Date.now() + tzShift(TZ_OFFSET_MINUTES);
export const today = () => dayKey(localNow());

export const DEFAULT_PROJECT = 'Nhiệm vụ';
export const projectName = (p: Project) => (p.isDefault && !p.name ? DEFAULT_PROJECT : p.name);
export const live = <T extends { deleted: boolean }>(xs: T[]) => xs.filter((x) => !x.deleted);
export const norm = (s: string) => s.trim().toLowerCase();

export interface Tables {
  folders: Folder[];
  projects: Project[];
  tags: Tag[];
  tasks: Task[];
  subtasks: Subtask[];
  pomodoros: Pomodoro[];
  settings: Settings[];
}

export type Entity = keyof Tables;
/** Anything carrying the sync envelope. */
export type Synced = Folder | Project | Tag | Task | Subtask | Pomodoro | Settings;

const q = (env: Env, sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args);
const all = async <T>(env: Env, sql: string, ...args: unknown[]) => (await q(env, sql, ...args).all<T>()).results;

export async function loadTables(env: Env, uid: string): Promise<Tables> {
  const out: Tables = { folders: [], projects: [], tags: [], tasks: [], subtasks: [], pomodoros: [], settings: [] };
  for (const r of await all<{ entity: string; data: string }>(env, 'SELECT entity, data FROM records WHERE user_id = ?', uid)) {
    const list = (out as unknown as Record<string, unknown[]>)[r.entity];
    if (list) list.push(JSON.parse(r.data));
  }
  return out;
}

/** Write records the way /sync does, so the apps pick them up on their next sync. */
export async function writeRecords(env: Env, uid: string, entity: Entity, records: Synced[]) {
  if (!records.length) return;
  const writes = [];
  for (const r of records) {
    writes.push(q(env, 'UPDATE users SET seq = seq + 1 WHERE id = ?', uid));
    writes.push(
      q(
        env,
        `INSERT INTO records (user_id, entity, id, updated_at, seq, data) VALUES (?, ?, ?, ?, (SELECT seq FROM users WHERE id = ?), ?)
         ON CONFLICT(user_id, entity, id) DO UPDATE SET updated_at = excluded.updated_at, seq = excluded.seq, data = excluded.data`,
        uid,
        entity,
        r.id,
        r.updatedAt,
        uid,
        JSON.stringify(r),
      ),
    );
  }
  await env.DB.batch(writes);
}

/** Several entities in one go, in the order given. */
export async function writeAll(env: Env, uid: string, groups: Partial<Record<Entity, Synced[]>>) {
  for (const [entity, records] of Object.entries(groups)) {
    if (records?.length) await writeRecords(env, uid, entity as Entity, records);
  }
}

export const stamp = <T extends Synced>(r: T, now = Date.now()): T => ({ ...r, updatedAt: now, dirty: 0 });
export const tombstone = <T extends Synced>(r: T, now = Date.now()): T => ({ ...r, deleted: true, updatedAt: now, dirty: 0 });

export const meta = (now = Date.now()) => ({ id: uuid(), updatedAt: now, deleted: false, dirty: 0 as const });

export function exportDoc(t: Tables): XDoc {
  return buildExport({
    projects: t.projects,
    folders: t.folders,
    tags: t.tags,
    tasks: t.tasks,
    subtasks: t.subtasks,
    pomodoros: t.pomodoros,
    settings: (t.settings[0] ?? {}) as Settings,
    defaultProjectName: DEFAULT_PROJECT,
    tzOffsetMinutes: TZ_OFFSET_MINUTES,
  });
}

export function planFor(items: unknown[], t: Tables): ImportPlan {
  return planImport({ tasks: items }, { tasks: t.tasks, projects: t.projects, tags: t.tags, defaultProjectName: DEFAULT_PROJECT, tzOffsetMinutes: TZ_OFFSET_MINUTES });
}

/** Find a project by name, case-insensitively. */
export const findProject = (t: Tables, name: string) => live(t.projects).find((p) => norm(projectName(p)) === norm(name));
export const findFolder = (t: Tables, name: string) => live(t.folders).find((f) => norm(f.name) === norm(name));
export const findTag = (t: Tables, name: string) => live(t.tags).find((x) => norm(x.name) === norm(name));

/** Delete tasks and everything hanging off them, as the app does. */
export function cascadeTasks(t: Tables, ids: string[], now: number) {
  const set = new Set(ids);
  const tasks = live(t.tasks).filter((x) => set.has(x.id));
  const subtasks = live(t.subtasks).filter((s) => set.has(s.taskId));
  const pomodoros = live(t.pomodoros).filter((p) => p.taskId && set.has(p.taskId));
  return {
    tasks: tasks.map((x) => tombstone(x, now)),
    subtasks: subtasks.map((x) => tombstone(x, now)),
    pomodoros: pomodoros.map((x) => tombstone(x, now)),
  };
}
