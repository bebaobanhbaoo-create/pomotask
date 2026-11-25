import { addDays, dayKey, startOfWeek } from './dates';
import type { DayKey, ID, Pomodoro, Project, Settings, SmartListId, SortMode, Subtask, Task } from './types';

/** What the main pane is showing. */
export type ListRef =
  | { kind: 'smart'; id: SmartListId }
  | { kind: 'project'; id: ID }
  | { kind: 'tag'; id: ID }
  | { kind: 'search'; query: string };

export const ALL_SMART_LISTS: SmartListId[] = [
  'today', 'tomorrow', 'week', 'next7', 'overdue', 'planned', 'calendar', 'someday', 'high', 'medium', 'low', 'all', 'completed',
];
/** Default visible lists, same as the reference app. */
export const DEFAULT_SMART_LISTS: SmartListId[] = ['today', 'tomorrow', 'week', 'planned', 'completed'];

export function smartListMatches(id: SmartListId, t: Task, today: DayKey): boolean {
  if (id === 'completed') return t.completed;
  const due = t.dueDate;
  switch (id) {
    case 'today':
      return t.isToday || (due !== null && due <= today);
    case 'tomorrow':
      return due === addDays(today, 1);
    case 'week': {
      const start = startOfWeek(today);
      return due !== null && due >= start && due <= addDays(start, 6);
    }
    case 'next7':
      return due !== null && due >= today && due < addDays(today, 7);
    case 'overdue':
      return due !== null && due < today;
    case 'planned':
    case 'calendar':
      return due !== null;
    case 'someday':
      return due === null;
    case 'high':
      return t.priority === 3;
    case 'medium':
      return t.priority === 2;
    case 'low':
      return t.priority === 1;
    case 'all':
      return true;
  }
}

/**
 * Tasks of a list. For non-"completed" lists, completed tasks are included
 * only when they were completed today (they show under the "completed" fold),
 * matching the reference behaviour of keeping today's finished items visible.
 */
export interface ListOptions {
  /** Keep tasks completed today in the Today list (default true). */
  showCompletedInToday?: boolean;
  /** Subtasks, so search also matches subtask names. */
  subtasks?: Subtask[];
}

export function tasksForList(ref: ListRef, tasks: Task[], projects: Project[], today: DayKey, now = Date.now(), opts: ListOptions = {}): Task[] {
  const hiddenProjects = new Set(projects.filter((p) => p.hidden || p.deleted).map((p) => p.id));
  const live = tasks.filter((t) => !t.deleted);
  const todayKey = dayKey(now);
  const recentDone = (t: Task) => t.completed && t.completedAt !== null && dayKey(t.completedAt) === todayKey;

  switch (ref.kind) {
    case 'project':
      return live.filter((t) => t.projectId === ref.id);
    case 'tag':
      return live.filter((t) => t.tagIds.includes(ref.id) && !hiddenProjects.has(t.projectId));
    case 'search': {
      const q = ref.query.trim().toLowerCase();
      if (!q) return [];
      const subHit = new Set((opts.subtasks ?? []).filter((s) => !s.deleted && s.name.toLowerCase().includes(q)).map((s) => s.taskId));
      return live.filter((t) => t.name.toLowerCase().includes(q) || t.note.toLowerCase().includes(q) || subHit.has(t.id));
    }
    case 'smart': {
      const visible = live.filter((t) => !hiddenProjects.has(t.projectId));
      if (ref.id === 'completed') return visible.filter((t) => t.completed);
      return visible.filter((t) => {
        if (t.completed) {
          // A completed task stays in a date list on the day it was finished.
          if (!recentDone(t)) return false;
          if (ref.id === 'today') return opts.showCompletedInToday !== false;
          return smartListMatches(ref.id, { ...t, completed: false }, today);
        }
        return smartListMatches(ref.id, t, today);
      });
    }
  }
}

export function pomodoroSecondsOf(t: Task, settings: Pick<Settings, 'pomodoroLength'>): number {
  return (t.pomodoroLength ?? settings.pomodoroLength) * 60;
}

export interface ListStats {
  estimatedSeconds: number;
  remainingCount: number;
  elapsedSeconds: number;
  completedCount: number;
}

/**
 * Header stats. Estimated time = remaining (estimate - done) pomodoros of open tasks;
 * elapsed = focus time recorded today on the tasks of the list.
 */
export function listStats(tasks: Task[], pomodoros: Pomodoro[], settings: Pick<Settings, 'pomodoroLength'>, today: DayKey): ListStats {
  const ids = new Set(tasks.map((t) => t.id));
  const doneCount = new Map<ID, number>();
  let elapsed = 0;
  for (const p of pomodoros) {
    if (p.deleted || !p.taskId || !ids.has(p.taskId)) continue;
    if (p.kind === 'countdown') doneCount.set(p.taskId, (doneCount.get(p.taskId) ?? 0) + 1);
    if (dayKey(p.end) === today) elapsed += p.duration;
  }
  let est = 0;
  let open = 0;
  let done = 0;
  for (const t of tasks) {
    if (t.completed) {
      done++;
      continue;
    }
    open++;
    const left = Math.max(0, t.estimatedPomodoros - (doneCount.get(t.id) ?? 0));
    est += left * pomodoroSecondsOf(t, settings);
  }
  return { estimatedSeconds: est, remainingCount: open, elapsedSeconds: elapsed, completedCount: done };
}

const PRIORITY_RANK = (t: Task) => -t.priority;
const DUE_RANK = (t: Task) => t.dueDate ?? '9999-99-99';

export function sortTasks(tasks: Task[], mode: SortMode, projects: Project[]): Task[] {
  const pOrder = new Map(projects.map((p) => [p.id, p.order]));
  const byOrder = (a: Task, b: Task) => a.order - b.order || a.createdAt - b.createdAt;
  const arr = [...tasks];
  switch (mode) {
    case 'priority':
      return arr.sort((a, b) => PRIORITY_RANK(a) - PRIORITY_RANK(b) || byOrder(a, b));
    case 'deadline':
      return arr.sort((a, b) => DUE_RANK(a).localeCompare(DUE_RANK(b)) || byOrder(a, b));
    case 'project':
      return arr.sort((a, b) => (pOrder.get(a.projectId) ?? 0) - (pOrder.get(b.projectId) ?? 0) || byOrder(a, b));
    case 'custom':
      return arr.sort(byOrder);
  }
}

/** Default due date for a task created while viewing a list. */
export function defaultsForNewTask(
  ref: ListRef,
  today: DayKey,
  defaultDue: 'none' | 'today' | 'tomorrow' = 'none',
): { dueDate: DayKey | null; priority?: 0 | 1 | 2 | 3; isToday?: boolean } {
  // Lists without an implied date use the "default due date" setting.
  const fallback = defaultDue === 'today' ? today : defaultDue === 'tomorrow' ? addDays(today, 1) : null;
  if (ref.kind !== 'smart') return { dueDate: fallback };
  switch (ref.id) {
    case 'today':
      return { dueDate: today };
    case 'tomorrow':
      return { dueDate: addDays(today, 1) };
    case 'week':
    case 'next7':
    case 'planned':
    case 'calendar':
      return { dueDate: today };
    case 'someday':
      return { dueDate: null };
    case 'high':
      return { dueDate: fallback, priority: 3 };
    case 'medium':
      return { dueDate: fallback, priority: 2 };
    case 'low':
      return { dueDate: fallback, priority: 1 };
    default:
      return { dueDate: fallback };
  }
}
