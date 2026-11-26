import { describe, expect, it } from 'vitest';
import { buildExport, planImport, planningGuide } from './exchange';
import type { Pomodoro, Project, Settings, Subtask, Tag, Task } from './types';

const meta = (id: string) => ({ id, updatedAt: 1, deleted: false, dirty: 0 as const });
const NOW = new Date('2026-11-26T10:00').getTime();

const inbox: Project = { ...meta('p0'), name: '', color: '#f00', order: 0, folderId: null, hidden: false, isDefault: true };
const work: Project = { ...meta('p1'), name: 'Công việc', color: '#0f0', order: 1, folderId: null, hidden: false, isDefault: false };
const tag: Tag = { ...meta('t1'), name: 'Gấp', color: '#00f', order: 0 };
const task = (id: string, o: Partial<Task> = {}): Task => ({
  ...meta(id),
  projectId: 'p1',
  name: id,
  note: '',
  priority: 0,
  estimatedPomodoros: 0,
  pomodoroLength: null,
  dueDate: null,
  isToday: false,
  reminderAt: null,
  repeat: null,
  tagIds: [],
  order: 0,
  completed: false,
  completedAt: null,
  createdAt: NOW - 86400000,
  ...o,
});
const settings = { pomodoroLength: 25, shortBreakLength: 5, longBreakLength: 15, longBreakAfter: 4, dailyGoalHours: 4 } as Settings;
const state = (tasks: Task[]) => ({ tasks, projects: [inbox, work], tags: [tag], defaultProjectName: 'Hộp thư', now: NOW });

describe('export', () => {
  it('produces readable names, local times and focus totals', () => {
    const t1 = task('a', { name: 'Báo cáo', dueDate: '2026-11-26', reminderAt: new Date('2026-11-26T09:30').getTime(), tagIds: ['t1'], priority: 3, estimatedPomodoros: 4, repeat: { unit: 'week', every: 1, weekdays: [1, 5] } });
    const t2 = task('b', { projectId: 'p0', completed: true, completedAt: NOW - 3600000 });
    const sub: Subtask = { ...meta('s1'), taskId: 'a', name: 'Số liệu', completed: true, order: 0 };
    const pomo: Pomodoro = { ...meta('r1'), taskId: 'a', subtaskId: null, start: NOW - 1500000, end: NOW, duration: 1500, manual: false, kind: 'countdown' };
    const doc = buildExport({ projects: [inbox, work], folders: [], tags: [tag], tasks: [t1, t2], subtasks: [sub], pomodoros: [pomo], settings, defaultProjectName: 'Hộp thư', now: NOW });
    expect(doc.format).toBe('pomotask');
    expect(doc.projects!.map((p) => p.name)).toEqual(['Hộp thư', 'Công việc']);
    const a = doc.tasks[0];
    expect(a).toMatchObject({ id: 'a', title: 'Báo cáo', project: 'Công việc', tags: ['Gấp'], priority: 'high', due: '2026-11-26', start: '09:30', pomodoros: 4, focusMinutes: 25, subtasks: [{ title: 'Số liệu', done: true }] });
    expect(a.repeat).toEqual({ every: 1, unit: 'week', weekdays: ['mon', 'fri'] });
    expect(doc.tasks[1]).toMatchObject({ project: 'Hộp thư', done: true });
    expect(doc.summary).toMatchObject({ openTasks: 1, dueToday: 1, completedTasks: 1, focusMinutesToday: 25 });
    expect(doc.focusSessions![0]).toMatchObject({ task: 'Báo cáo', minutes: 25, type: 'pomodoro' });
  });

  it('round-trips: importing an export changes nothing new', () => {
    const t1 = task('a', { dueDate: '2026-11-27', estimatedPomodoros: 2 });
    const doc = buildExport({ projects: [inbox, work], folders: [], tags: [tag], tasks: [t1], subtasks: [], pomodoros: [], settings, defaultProjectName: 'Hộp thư', now: NOW });
    const plan = planImport(JSON.parse(JSON.stringify(doc)), state([t1]));
    expect(plan.errors).toEqual([]);
    expect(plan.created).toBe(0);
    expect(plan.updated).toBe(1);
    expect(plan.newProjects).toEqual([]);
  });
});

describe('import', () => {
  it('creates tasks, new projects and tags; computes reminder from due + start', () => {
    const plan = planImport(
      { format: 'pomotask', version: 1, tasks: [{ title: 'Học', project: 'Học tập', due: 'tomorrow', start: '20:00', pomodoros: 2, tags: ['Gấp', 'Mới'], repeat: 'daily', subtasks: ['Từ vựng'] }] },
      state([]),
    );
    expect(plan.errors).toEqual([]);
    expect(plan.newProjects).toEqual(['Học tập']);
    expect(plan.newTags).toEqual(['Mới']);
    const op = plan.ops[0];
    expect(op.kind).toBe('create');
    if (op.kind !== 'create') return;
    expect(op.fields).toMatchObject({ name: 'Học', dueDate: '2026-11-27', estimatedPomodoros: 2, repeat: { unit: 'day', every: 1, weekdays: [] }, subtasks: [{ title: 'Từ vựng' }] });
    expect(op.fields.reminderAt).toBe(new Date('2026-11-27T20:00').getTime());
  });

  it('matches existing open tasks by title + project + due instead of duplicating', () => {
    const plan = planImport({ tasks: [{ title: 'viết  ', project: 'công việc', due: '2026-11-26', pomodoros: 3 }] }, state([task('w', { name: 'Viết', dueDate: '2026-11-26' })]));
    expect(plan.updated).toBe(1);
    expect(plan.ops[0]).toEqual({ kind: 'update', id: 'w', fields: { name: 'viết', projectName: 'công việc', dueDate: '2026-11-26', estimatedPomodoros: 3 } });
  });

  it('updates by id with only the given fields', () => {
    const plan = planImport({ tasks: [{ id: 'x', done: true }] }, state([task('x')]));
    expect(plan.ops[0]).toEqual({ kind: 'update', id: 'x', fields: { completed: true } });
  });

  it('does not duplicate within one document', () => {
    const plan = planImport({ tasks: [{ title: 'A' }, { title: 'A' }] }, state([]));
    expect(plan.created).toBe(1);
  });

  it('reports invalid fields with their position and skips them', () => {
    const plan = planImport({ tasks: [{ title: 'ok' }, { title: 'x', due: '26/11/2026', start: '25:00', priority: 'urgent' }, { note: 'no title' }, 5] }, state([]));
    expect(plan.created).toBe(1);
    expect(plan.errors).toHaveLength(3);
    expect(plan.errors[0]).toMatch(/tasks\[1\].*due.*start.*priority/);
    expect(plan.errors[1]).toMatch(/tasks\[2\].*title/);
  });

  it('rejects non-objects and missing tasks', () => {
    expect(planImport('hi', state([])).errors).toHaveLength(1);
    expect(planImport({ format: 'pomotask' }, state([])).errors[0]).toMatch(/tasks/);
    expect(planImport({ format: 'other', tasks: [] }, state([])).errors[0]).toMatch(/format/);
  });

  it('guide example is itself a valid import', () => {
    const guide = planningGuide('2026-11-26');
    const json = guide.slice(guide.indexOf('Ví dụ:') + 6);
    const plan = planImport(JSON.parse(json), state([]));
    expect(plan.errors).toEqual([]);
    expect(plan.created).toBe(3);
  });
});
