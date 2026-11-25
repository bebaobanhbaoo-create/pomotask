/** User-level operations. UI components call these, never the DB directly. */
import { today as todayKey } from '@/core/dates';
import { nextOccurrence } from '@/core/repeat';
import type { DayKey, Folder, ID, Pomodoro, Priority, Project, RepeatRule, Subtask, Tag, Task } from '@/core/types';
import { PROJECT_COLORS } from './defaults';
import { uuid } from './id';
import { patch, put, remove, settings, useData } from './store';

const meta = () => ({ id: uuid(), updatedAt: 0, deleted: false, dirty: 1 as const });
const live = <T extends { deleted: boolean }>(m: Record<string, T>) => Object.values(m).filter((x) => !x.deleted);

// ---------- projects / folders / tags ----------

export function defaultProject(): Project {
  const ps = live(useData.getState().projects);
  return ps.find((p) => p.isDefault) ?? ps.sort((a, b) => a.order - b.order)[0];
}

export async function createProject(name: string, color?: string, folderId: ID | null = null): Promise<Project> {
  const ps = live(useData.getState().projects);
  const p: Project = {
    ...meta(),
    name: name.trim(),
    color: color ?? PROJECT_COLORS[ps.length % PROJECT_COLORS.length],
    order: Math.max(0, ...ps.map((x) => x.order)) + 1,
    folderId,
    hidden: false,
    isDefault: false,
  };
  await put('projects', p);
  return p;
}

export const updateProject = (id: ID, changes: Partial<Project>) => patch('projects', id, changes);

/** Deleting a project removes its tasks, subtasks and focus records (reference behaviour). */
export async function deleteProject(id: ID): Promise<boolean> {
  const s = useData.getState();
  if (live(s.projects).length <= 1) return false;
  const taskIds = live(s.tasks).filter((t) => t.projectId === id).map((t) => t.id);
  await deleteTasksCascade(taskIds);
  const wasDefault = s.projects[id]?.isDefault;
  await remove('projects', id);
  if (wasDefault) {
    const next = live(useData.getState().projects).sort((a, b) => a.order - b.order)[0];
    if (next) await patch('projects', next.id, { isDefault: true });
  }
  return true;
}

export async function createFolder(name: string): Promise<Folder> {
  const fs = live(useData.getState().folders);
  const f: Folder = { ...meta(), name: name.trim(), order: Math.max(0, ...fs.map((x) => x.order)) + 1, collapsed: false };
  await put('folders', f);
  return f;
}

export const updateFolder = (id: ID, changes: Partial<Folder>) => patch('folders', id, changes);

export async function deleteFolder(id: ID) {
  const ps = live(useData.getState().projects).filter((p) => p.folderId === id);
  await put('projects', ...ps.map((p) => ({ ...p, folderId: null })));
  await remove('folders', id);
}

export async function createTag(name: string, color?: string): Promise<Tag> {
  const ts = live(useData.getState().tags);
  const t: Tag = { ...meta(), name: name.trim(), color: color ?? PROJECT_COLORS[(ts.length + 3) % PROJECT_COLORS.length], order: ts.length };
  await put('tags', t);
  return t;
}

export const updateTag = (id: ID, changes: Partial<Tag>) => patch('tags', id, changes);

export async function deleteTag(id: ID) {
  const tasks = live(useData.getState().tasks).filter((t) => t.tagIds.includes(id));
  await put('tasks', ...tasks.map((t) => ({ ...t, tagIds: t.tagIds.filter((x) => x !== id) })));
  await remove('tags', id);
}

/** Reorder by assigning sequential `order` values in the given id order. */
export async function reorder(entity: 'projects' | 'tasks' | 'folders' | 'tags' | 'subtasks', ids: ID[]) {
  const map = useData.getState()[entity] as Record<string, { order: number }>;
  const recs = ids
    .map((id, i) => ({ rec: map[id], i }))
    .filter(({ rec, i }) => rec && rec.order !== i)
    .map(({ rec, i }) => ({ ...rec, order: i }));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await put(entity, ...(recs as any[]));
}

// ---------- tasks ----------

export interface NewTask {
  name: string;
  projectId?: ID;
  dueDate?: DayKey | null;
  estimatedPomodoros?: number;
  priority?: Priority;
  isToday?: boolean;
  tagIds?: ID[];
}

export async function createTask(input: NewTask): Promise<Task> {
  const s = useData.getState();
  const projectId = input.projectId ?? defaultProject().id;
  const siblings = live(s.tasks).filter((t) => t.projectId === projectId);
  const onTop = settings().newTaskOnTop;
  const order = onTop ? Math.min(0, ...siblings.map((t) => t.order)) - 1 : Math.max(0, ...siblings.map((t) => t.order)) + 1;
  const now = Date.now();
  const t: Task = {
    ...meta(),
    projectId,
    name: input.name.trim(),
    note: '',
    priority: input.priority ?? 0,
    estimatedPomodoros: input.estimatedPomodoros ?? 0,
    pomodoroLength: null,
    dueDate: input.dueDate ?? null,
    isToday: input.isToday ?? false,
    reminderAt: null,
    repeat: null,
    tagIds: input.tagIds ?? [],
    order,
    completed: false,
    completedAt: null,
    createdAt: now,
  };
  await put('tasks', t);
  return t;
}

export const updateTask = (id: ID, changes: Partial<Task>) => patch('tasks', id, changes);

/**
 * Complete a task. A repeating task spawns its next occurrence (with fresh,
 * uncompleted copies of its subtasks); the completed one keeps its history.
 */
export async function completeTask(id: ID): Promise<Task | null> {
  const s = useData.getState();
  const t = s.tasks[id];
  if (!t || t.completed) return null;
  await put('tasks', { ...t, completed: true, completedAt: Date.now() });
  if (!t.repeat) return null;
  return spawnNext(t);
}

async function spawnNext(t: Task): Promise<Task> {
  const rule = t.repeat as RepeatRule;
  const due = nextOccurrence(rule, t.dueDate ?? todayKey());
  const next: Task = {
    ...t,
    ...meta(),
    dueDate: due,
    isToday: false,
    completed: false,
    completedAt: null,
    createdAt: Date.now(),
    reminderAt: t.reminderAt ? shiftReminder(t.reminderAt, t.dueDate ?? todayKey(), due) : null,
  };
  await put('tasks', next);
  const subs = live(useData.getState().subtasks).filter((x) => x.taskId === t.id);
  await put('subtasks', ...subs.map((x) => ({ ...x, ...meta(), taskId: next.id, completed: false })));
  return next;
}

function shiftReminder(at: number, fromDay: DayKey, toDay: DayKey): number {
  const d = new Date(at);
  const [y, m, dd] = toDay.split('-').map(Number);
  const [fy, fm, fd] = fromDay.split('-').map(Number);
  const deltaDays = Math.round((new Date(y, m - 1, dd).getTime() - new Date(fy, fm - 1, fd).getTime()) / 86400000);
  d.setDate(d.getDate() + deltaDays);
  return d.getTime();
}

export async function uncompleteTask(id: ID) {
  await patch('tasks', id, { completed: false, completedAt: null });
}

async function deleteTasksCascade(ids: ID[]) {
  if (!ids.length) return;
  const s = useData.getState();
  const set = new Set(ids);
  const subs = live(s.subtasks).filter((x) => set.has(x.taskId)).map((x) => x.id);
  const pomos = live(s.pomodoros).filter((p) => p.taskId && set.has(p.taskId)).map((p) => p.id);
  await remove('subtasks', ...subs);
  await remove('pomodoros', ...pomos);
  await remove('tasks', ...ids);
}

/**
 * Delete a task. For repeating tasks, mode 'current' deletes this occurrence
 * and generates the next one; 'series' deletes it with no successor.
 */
export async function deleteTask(id: ID, mode: 'current' | 'series' = 'series') {
  const t = useData.getState().tasks[id];
  if (!t) return;
  if (t.repeat && !t.completed && mode === 'current') await spawnNext(t);
  await deleteTasksCascade([id]);
}

export async function moveTaskToProject(id: ID, projectId: ID) {
  await patch('tasks', id, { projectId });
}

export async function setToday(id: ID, on: boolean) {
  await patch('tasks', id, { isToday: on });
}

// ---------- subtasks ----------

export async function createSubtask(taskId: ID, name: string): Promise<Subtask> {
  const subs = live(useData.getState().subtasks).filter((x) => x.taskId === taskId);
  const st: Subtask = { ...meta(), taskId, name: name.trim(), completed: false, order: Math.max(0, ...subs.map((x) => x.order)) + 1 };
  await put('subtasks', st);
  return st;
}
export const updateSubtask = (id: ID, changes: Partial<Subtask>) => patch('subtasks', id, changes);
export async function deleteSubtask(id: ID) {
  const pomos = live(useData.getState().pomodoros).filter((p) => p.subtaskId === id).map((p) => p.id);
  await remove('pomodoros', ...pomos);
  await remove('subtasks', id);
}

// ---------- focus records ----------

/** `id` may be deterministic so two devices recording the same session produce one record. */
export async function addPomodoro(rec: Omit<Pomodoro, 'id' | 'updatedAt' | 'deleted' | 'dirty'>, id?: string): Promise<Pomodoro> {
  const existing = id ? useData.getState().pomodoros[id] : undefined;
  if (existing && !existing.deleted) return existing;
  const p: Pomodoro = { ...meta(), ...(id ? { id } : {}), ...rec };
  await put('pomodoros', p);
  return p;
}
export const updatePomodoro = (id: ID, changes: Partial<Pomodoro>) => patch('pomodoros', id, changes);
export const deletePomodoro = (id: ID) => remove('pomodoros', id);

// ---------- selectors ----------

export function liveTasks(): Task[] {
  return live(useData.getState().tasks);
}

export function actualPomodoros(taskId: ID): number {
  return live(useData.getState().pomodoros).filter((p) => p.taskId === taskId && p.kind === 'countdown').length;
}
