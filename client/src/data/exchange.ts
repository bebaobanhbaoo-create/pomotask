/** JSON export / import wired to the local store (format: core/exchange.ts). */
import { buildExport, planImport, type ImportPlan, type TaskFields, type XDoc } from '@/core/exchange';
import { dayKey } from '@/core/dates';
import type { Task } from '@/core/types';
import { t } from '@/i18n';
import { createProject, createSubtask, createTag, createTask, defaultProject, updateSubtask, updateTask } from './actions';
import { remove, settings, useData } from './store';

const live = <T extends { deleted: boolean }>(m: Record<string, T>) => Object.values(m).filter((x) => !x.deleted);
const norm = (s: string) => s.trim().toLowerCase();

export function exportAll(): XDoc {
  const s = useData.getState();
  return buildExport({
    projects: Object.values(s.projects),
    folders: Object.values(s.folders),
    tags: Object.values(s.tags),
    tasks: Object.values(s.tasks),
    subtasks: Object.values(s.subtasks),
    pomodoros: Object.values(s.pomodoros),
    settings: settings(),
    defaultProjectName: t('default_project'),
  });
}

export function exportJson(): string {
  return JSON.stringify(exportAll(), null, 2);
}

export function exportFileName(): string {
  return `pomotask-${dayKey(Date.now())}.json`;
}

/** Parse text into a plan. JSON syntax errors become plan errors. Accepts ```json fences pasted from a chat. */
export function previewImport(text: string): ImportPlan {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  let doc: unknown;
  try {
    doc = JSON.parse(cleaned);
  } catch (e) {
    return { ops: [], newProjects: [], newTags: [], errors: [`JSON không hợp lệ (${(e as Error).message})`], created: 0, updated: 0 };
  }
  const s = useData.getState();
  return planImport(doc, {
    tasks: Object.values(s.tasks),
    projects: Object.values(s.projects),
    tags: Object.values(s.tags),
    defaultProjectName: t('default_project'),
  });
}

/** Apply a plan produced by previewImport. Returns the ids of created tasks. */
export async function applyImport(plan: ImportPlan): Promise<string[]> {
  const projectId = new Map<string, string>();
  const pName = (p: { isDefault: boolean; name: string }) => (p.isDefault && !p.name ? t('default_project') : p.name);
  for (const p of live(useData.getState().projects)) projectId.set(norm(pName(p)), p.id);
  const tagId = new Map<string, string>();
  for (const tg of live(useData.getState().tags)) tagId.set(norm(tg.name), tg.id);

  for (const n of plan.newProjects) if (!projectId.has(norm(n))) projectId.set(norm(n), (await createProject(n)).id);
  for (const n of plan.newTags) if (!tagId.has(norm(n))) tagId.set(norm(n), (await createTag(n)).id);

  const toTask = (f: Partial<TaskFields>): Partial<Task> => {
    const c: Partial<Task> = {};
    if (f.name !== undefined) c.name = f.name;
    if (f.projectName !== undefined) c.projectId = projectId.get(norm(f.projectName)) ?? defaultProject().id;
    if (f.tagNames !== undefined) c.tagIds = f.tagNames.map((n) => tagId.get(norm(n))).filter((x): x is string => !!x);
    if (f.priority !== undefined) c.priority = f.priority;
    if (f.dueDate !== undefined) c.dueDate = f.dueDate;
    if (f.reminderAt !== undefined) c.reminderAt = f.reminderAt;
    if (f.estimatedPomodoros !== undefined) c.estimatedPomodoros = f.estimatedPomodoros;
    if (f.pomodoroLength !== undefined) c.pomodoroLength = f.pomodoroLength;
    if (f.repeat !== undefined) c.repeat = f.repeat;
    if (f.note !== undefined) c.note = f.note;
    if (f.isToday !== undefined) c.isToday = f.isToday;
    if (f.completed !== undefined) {
      c.completed = f.completed;
      c.completedAt = f.completed ? Date.now() : null;
    }
    return c;
  };

  const created: string[] = [];
  for (const op of plan.ops) {
    const changes = toTask(op.fields);
    let id: string;
    if (op.kind === 'create') {
      const task = await createTask({ name: op.fields.name });
      id = task.id;
      created.push(id);
      await updateTask(id, changes);
    } else {
      id = op.id;
      const cur = useData.getState().tasks[id];
      if (!cur) continue;
      if (changes.completed !== undefined && changes.completed === cur.completed) {
        delete changes.completed;
        delete changes.completedAt;
      }
      if (Object.keys(changes).length) await updateTask(id, changes);
    }
    const subs = op.fields.subtasks;
    if (subs) {
      // Replace the subtask list, keeping existing records whose title matches (keeps focus history).
      const existing = live(useData.getState().subtasks).filter((x) => x.taskId === id);
      const byName = new Map(existing.map((x) => [norm(x.name), x]));
      const keep = new Set<string>();
      for (const st of subs) {
        const hit = byName.get(norm(st.title));
        if (hit && !keep.has(hit.id)) {
          keep.add(hit.id);
          if (st.done !== undefined && !!st.done !== hit.completed) await updateSubtask(hit.id, { completed: !!st.done });
        } else {
          const n = await createSubtask(id, st.title);
          keep.add(n.id);
          if (st.done) await updateSubtask(n.id, { completed: true });
        }
      }
      const drop = existing.filter((x) => !keep.has(x.id)).map((x) => x.id);
      if (drop.length) await remove('subtasks', ...drop);
    }
  }
  return created;
}
