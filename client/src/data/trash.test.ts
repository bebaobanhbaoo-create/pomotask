/**
 * Deleting a folder takes everything inside it, and the trash gives it back.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useDatabase } from './db';
import { loadAll, useData } from './store';
import { createFolder, createProject, createTask, deleteFolder, deleteTask, folderTreeIds, purgeRecords, restoreRecords, updateFolder, updateProject, wouldLoop } from './actions';
import { TRASH_DAYS, byEntity, trashEntries } from '@/core/trash';

const tables = () => {
  const s = useData.getState();
  return { folders: Object.values(s.folders), projects: Object.values(s.projects), tasks: Object.values(s.tasks), subtasks: Object.values(s.subtasks), tags: Object.values(s.tags), pomodoros: Object.values(s.pomodoros) };
};
const live = <T extends { deleted: boolean }>(xs: T[]) => xs.filter((x) => !x.deleted);
const liveNames = (k: 'folders' | 'projects' | 'tasks') => (tables()[k] as { name: string; deleted: boolean }[]).filter((x) => !x.deleted).map((x) => x.name).sort();

let n = 0;
beforeEach(async () => {
  useDatabase(`trash-${++n}`);
  await loadAll();
});

describe('nested folders and the trash', () => {
  it('deleting a folder takes its subfolders, their projects and those projects’ tasks', async () => {
    const outer = await createFolder('Việc công ty');
    const inner = await createFolder('Báo cáo', outer.id);
    const loose = await createFolder('Riêng tư');
    const p = await createProject('Quý 4', undefined, inner.id);
    await createTask({ name: 'Viết báo cáo', projectId: p.id });
    await createProject('Không liên quan', undefined, loose.id);

    expect(folderTreeIds(outer.id).sort()).toEqual([outer.id, inner.id].sort());

    const r = await deleteFolder(outer.id);
    expect(r).toEqual({ folders: 2, projects: 1, tasks: 1 });
    expect(liveNames('folders')).toEqual(['Riêng tư']);
    expect(liveNames('projects')).not.toContain('Quý 4');
    expect(liveNames('tasks')).not.toContain('Viết báo cáo');

    // One deletion, one entry, and restoring brings the whole branch back.
    const entries = trashEntries(tables());
    expect(entries).toHaveLength(1);
    expect(entries[0].head.name).toBe('Việc công ty');
    expect(entries[0].counts).toMatchObject({ folders: 2, projects: 1, tasks: 1 });

    for (const [entity, ids] of Object.entries(byEntity(entries[0]))) await restoreRecords(entity as never, ids);
    expect(liveNames('folders')).toEqual(['Báo cáo', 'Riêng tư', 'Việc công ty']);
    expect(liveNames('tasks')).toContain('Viết báo cáo');
    expect(useData.getState().projects[p.id].folderId).toBe(inner.id);
    expect(trashEntries(tables())).toHaveLength(0);
  });

  it('refuses to put a folder inside its own subfolder', async () => {
    const outer = await createFolder('Ngoài');
    const inner = await createFolder('Trong', outer.id);
    expect(wouldLoop(outer.id, inner.id)).toBe(true);
    expect(wouldLoop(inner.id, outer.id)).toBe(false);
    await updateFolder(inner.id, { parentId: null });
    expect(wouldLoop(outer.id, inner.id)).toBe(false);
  });

  it('keeps the account usable: the last project survives a folder delete', async () => {
    const f = await createFolder('Mọi thứ');
    for (const p of live(tables().projects)) await updateProject(p.id, { folderId: f.id });
    expect(await deleteFolder(f.id)).toBe(null);
    expect(live(tables().projects).length).toBeGreaterThan(0);
  });

  it('emptying the trash keeps the deletion but drops the way back', async () => {
    const t = await createTask({ name: 'Sẽ mất hẳn' });
    await deleteTask(t.id);
    const entry = trashEntries(tables())[0];
    expect(entry.head.name).toBe('Sẽ mất hẳn');
    for (const [entity, ids] of Object.entries(byEntity(entry))) await purgeRecords(entity as never, ids);
    expect(trashEntries(tables())).toHaveLength(0);
    // The tombstone stays, so other devices still learn about the deletion.
    expect(useData.getState().tasks[t.id].deleted).toBe(true);
  });

  it('forgets entries older than the window', async () => {
    const t = await createTask({ name: 'Cũ' });
    await deleteTask(t.id);
    const old = Date.now() + (TRASH_DAYS + 1) * 86_400_000;
    expect(trashEntries(tables(), old)).toHaveLength(0);
  });
});
