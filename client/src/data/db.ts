import Dexie, { type Table } from 'dexie';
import type { Folder, Pomodoro, Project, Settings, Subtask, Tag, Task } from '@/core/types';
import type { MediaRow } from './media';

/** Local-only key/value rows (auth, sync cursor, timer, pet...). */
export interface MetaRow {
  key: string;
  value: unknown;
}

export class PomotaskDB extends Dexie {
  folders!: Table<Folder, string>;
  projects!: Table<Project, string>;
  tags!: Table<Tag, string>;
  tasks!: Table<Task, string>;
  subtasks!: Table<Subtask, string>;
  pomodoros!: Table<Pomodoro, string>;
  settings!: Table<Settings, string>;
  meta!: Table<MetaRow, string>;
  /** Uploaded wallpapers and alarms. Device-local; see data/media.ts. */
  media!: Table<MediaRow, string>;

  constructor(name = 'pomotask') {
    super(name);
    this.version(1).stores({
      folders: 'id, dirty',
      projects: 'id, dirty, folderId',
      tags: 'id, dirty',
      tasks: 'id, dirty, projectId, dueDate, completed',
      subtasks: 'id, dirty, taskId',
      pomodoros: 'id, dirty, taskId, end',
      settings: 'id, dirty',
      meta: 'key',
    });
    this.version(2).stores({ media: 'id, kind' });
  }
}

export let db = new PomotaskDB();

/** Tests use isolated databases. */
export function useDatabase(name: string) {
  db = new PomotaskDB(name);
  return db;
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value });
}
