import { describe, expect, it } from 'vitest';
import { addMonths, dayKey, formatClock, formatDuration, startOfWeek } from './dates';
import { nextOccurrence } from './repeat';
import { defaultsForNewTask, listStats, smartListMatches, sortTasks, tasksForList } from './lists';
import * as T from './timer';
import { summary, focusChart, goalStats, rangeFor } from './reports';
import { collectReady, DAY_MS, initialForest, registerLogin, treeStage, addDrop, mergeForest, normalizeForest } from './forest';
import type { Pomodoro, Project, Task } from './types';

const base = { updatedAt: 0, deleted: false, dirty: 0 as const };
const task = (p: Partial<Task>): Task => ({
  ...base, id: Math.random().toString(36), projectId: 'p1', name: 't', note: '', priority: 0, estimatedPomodoros: 0,
  pomodoroLength: null, dueDate: null, isToday: false, reminderAt: null, repeat: null, tagIds: [], order: 0,
  completed: false, completedAt: null, createdAt: 0, ...p,
});
const project = (p: Partial<Project>): Project => ({ ...base, id: 'p1', name: 'Tasks', color: '#f00', order: 0, folderId: null, hidden: false, isDefault: true, ...p });
const pomo = (p: Partial<Pomodoro>): Pomodoro => ({ ...base, id: Math.random().toString(36), taskId: null, subtaskId: null, start: 0, end: 0, duration: 1500, manual: false, kind: 'countdown', ...p });

describe('dates', () => {
  it('formats', () => {
    expect(formatDuration(0)).toBe('0m');
    expect(formatDuration(3600 + 25 * 60)).toBe('1h 25m');
    expect(formatDuration(7200)).toBe('2h');
    expect(formatClock(1499)).toBe('24:59');
    expect(formatClock(3661)).toBe('1:01:01');
  });
  it('week starts monday, months clamp', () => {
    expect(startOfWeek('2026-11-29')).toBe('2026-11-23'); // Sunday → Monday before
    expect(startOfWeek('2026-11-23')).toBe('2026-11-23');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
  });
});

describe('repeat', () => {
  it('days / months / years', () => {
    expect(nextOccurrence({ unit: 'day', every: 2, weekdays: [] }, '2026-11-25')).toBe('2026-11-27');
    expect(nextOccurrence({ unit: 'month', every: 1, weekdays: [] }, '2026-11-30')).toBe('2026-12-30');
    expect(nextOccurrence({ unit: 'year', every: 1, weekdays: [] }, '2024-02-29')).toBe('2025-02-28');
  });
  it('weekly on weekdays', () => {
    // 2026-11-25 is a Wednesday
    const r = { unit: 'week' as const, every: 1, weekdays: [1, 5] }; // Mon, Fri
    expect(nextOccurrence(r, '2026-11-25')).toBe('2026-11-27');
    expect(nextOccurrence(r, '2026-11-27')).toBe('2026-11-30');
    expect(nextOccurrence({ ...r, every: 2 }, '2026-11-27')).toBe('2026-12-07');
    expect(nextOccurrence({ unit: 'week', every: 1, weekdays: [0] }, '2026-11-25')).toBe('2026-11-29');
  });
});

describe('smart lists', () => {
  const today = '2026-11-25';
  it('today includes overdue and isToday', () => {
    expect(smartListMatches('today', task({ dueDate: '2026-11-20' }), today)).toBe(true);
    expect(smartListMatches('today', task({ isToday: true }), today)).toBe(true);
    expect(smartListMatches('today', task({ dueDate: '2026-11-26' }), today)).toBe(false);
    expect(smartListMatches('tomorrow', task({ dueDate: '2026-11-26' }), today)).toBe(true);
    expect(smartListMatches('week', task({ dueDate: '2026-11-29' }), today)).toBe(true);
    expect(smartListMatches('week', task({ dueDate: '2026-11-30' }), today)).toBe(false);
    expect(smartListMatches('someday', task({}), today)).toBe(true);
  });
  it('hides tasks of hidden projects and old completed tasks', () => {
    const now = new Date(2026, 10, 25, 12).getTime();
    const ts = [
      task({ dueDate: today }),
      task({ dueDate: today, projectId: 'p2' }),
      task({ dueDate: today, completed: true, completedAt: now - 1000 }),
      task({ dueDate: today, completed: true, completedAt: now - 3 * DAY_MS }),
    ];
    const ps = [project({}), project({ id: 'p2', hidden: true, isDefault: false })];
    expect(tasksForList({ kind: 'smart', id: 'today' }, ts, ps, today, now)).toHaveLength(2);
    expect(tasksForList({ kind: 'smart', id: 'completed' }, ts, ps, today, now)).toHaveLength(2);
    expect(tasksForList({ kind: 'search', query: 'T' }, ts, ps, today, now)).toHaveLength(4);
  });
  it('stats', () => {
    const t1 = task({ id: 'a', estimatedPomodoros: 3 });
    const t2 = task({ id: 'b', completed: true, completedAt: 1 });
    const end = new Date(2026, 10, 25, 10).getTime();
    const s = listStats([t1, t2], [pomo({ taskId: 'a', end })], { pomodoroLength: 25 }, '2026-11-25');
    expect(s).toEqual({ estimatedSeconds: 2 * 1500, remainingCount: 1, elapsedSeconds: 1500, completedCount: 1 });
  });
  it('sorts and defaults', () => {
    const a = task({ priority: 1, order: 2, dueDate: '2026-12-01' });
    const b = task({ priority: 3, order: 1 });
    expect(sortTasks([a, b], 'priority', [])[0]).toBe(b);
    expect(sortTasks([a, b], 'deadline', [])[0]).toBe(a);
    expect(sortTasks([a, b], 'custom', [])[0]).toBe(b);
    expect(defaultsForNewTask({ kind: 'smart', id: 'tomorrow' }, '2026-11-25').dueDate).toBe('2026-11-26');
    expect(defaultsForNewTask({ kind: 'project', id: 'p' }, '2026-11-25').dueDate).toBeNull();
    expect(defaultsForNewTask({ kind: 'project', id: 'p' }, '2026-11-25', 'tomorrow').dueDate).toBe('2026-11-26');
    expect(defaultsForNewTask({ kind: 'smart', id: 'someday' }, '2026-11-25', 'today').dueDate).toBeNull();
  });
  it('search matches subtasks; today can hide completed', () => {
    const now = new Date(2026, 10, 25, 12).getTime();
    const a = task({ id: 'a', name: 'Alpha', dueDate: '2026-11-25' });
    const b = task({ id: 'b', name: 'Beta', dueDate: '2026-11-25', completed: true, completedAt: now - 1000 });
    const sub = { ...base, id: 's', taskId: 'a', name: 'buy milk', completed: false, order: 0 };
    expect(tasksForList({ kind: 'search', query: 'milk' }, [a, b], [project({})], '2026-11-25', now, { subtasks: [sub] }).map((x) => x.id)).toEqual(['a']);
    expect(tasksForList({ kind: 'smart', id: 'today' }, [a, b], [project({})], '2026-11-25', now, { showCompletedInToday: false }).map((x) => x.id)).toEqual(['a']);
    expect(smartListMatches('calendar', a, '2026-11-25')).toBe(true);
  });
});

describe('field-level merge', () => {
  it('keeps concurrent edits to different fields', async () => {
    const { mergeRecords, stampFields, isNewer } = await import('./merge');
    const base = { id: 't', updatedAt: 100, name: 'A', note: '' };
    const a = { ...base, name: 'Renamed', updatedAt: 200 };
    const aT = { ...a, _ft: stampFields(base, a, 200) };
    const b = { ...base, note: 'hello', updatedAt: 150 };
    const bT = { ...b, _ft: stampFields(base, b, 150) };
    const m = mergeRecords(aT, bT);
    expect(m).toMatchObject({ name: 'Renamed', note: 'hello', updatedAt: 200 });
    expect(mergeRecords(bT, aT)).toMatchObject({ name: 'Renamed', note: 'hello' });
    expect(isNewer(m, aT)).toBe(true);
    expect(isNewer(mergeRecords(m, aT), m)).toBe(false);
    // Same field: the later write wins.
    const c = { ...base, name: 'Later', updatedAt: 300, _ft: { name: 300, note: 100 } };
    expect(mergeRecords(m, c).name).toBe('Later');
  });
});

describe('reorder', () => {
  it('moves down after target, up before target', async () => {
    const { moveId } = await import('@/ui/touch');
    expect(moveId(['a', 'b', 'c'], 'a', 'b')).toEqual(['b', 'a', 'c']);
    expect(moveId(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
    expect(moveId(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a']);
    expect(moveId(['a', 'b'], 'a', 'a')).toEqual(['a', 'b']);
  });
});

describe('timer', () => {
  const cfg: T.TimerSettings = { pomodoroLength: 25, shortBreakLength: 5, longBreakLength: 15, longBreakAfter: 2, autoStartPomodoro: false, autoStartBreak: true, disableBreak: false, timerMode: 'countdown' };
  const t0 = 1_000_000;
  it('counts down with pauses and records on finish', () => {
    let s = T.startWork(T.initialTimer(), { taskId: 'x', lengthMin: 25, mode: 'countdown', now: t0 });
    expect(T.remaining(s, t0 + 60_000)).toBe(24 * 60);
    s = T.pause(s, t0 + 60_000);
    expect(T.remaining(s, t0 + 600_000)).toBe(24 * 60);
    s = T.resume(s, t0 + 600_000);
    const r = T.tick(s, cfg, t0 + 600_000 + 24 * 60_000 + 10);
    expect(r.events[0]).toMatchObject({ type: 'workFinished', record: { taskId: 'x', duration: 1500 } });
    expect(r.state.phase).toBe('shortBreak');
    expect(r.state.cycleCount).toBe(1);
  });
  it('long break after N, then idle; catches up after suspension', () => {
    let s = T.startWork({ ...T.initialTimer(), cycleCount: 1 }, { taskId: null, lengthMin: 25, mode: 'countdown', now: t0 });
    const r = T.tick(s, cfg, t0 + (25 + 15) * 60_000 + 5);
    expect(r.events.map((e) => e.type)).toEqual(['workFinished', 'breakFinished']);
    expect(r.state.phase).toBe('idle');
    expect(r.state.cycleCount).toBe(0);
    s = r.state;
  });
  it('workDone when auto break off; disableBreak skips break', () => {
    const s = T.startWork(T.initialTimer(), { taskId: null, lengthMin: 1, mode: 'countdown', now: t0 });
    expect(T.tick(s, { ...cfg, autoStartBreak: false }, t0 + 61_000).state.phase).toBe('workDone');
    expect(T.tick(s, { ...cfg, disableBreak: true }, t0 + 61_000).state.phase).toBe('idle');
    expect(T.tick(s, { ...cfg, disableBreak: true, autoStartPomodoro: true }, t0 + 61_000).state.phase).toBe('work');
  });
  it('stopwatch milestones and finish', () => {
    const s = T.startWork(T.initialTimer(), { taskId: 'y', lengthMin: 25, mode: 'stopwatch', now: t0 });
    const r = T.tick(s, cfg, t0 + 26 * 60_000);
    expect(r.events).toEqual([{ type: 'milestone', seconds: 1500 }]);
    const f = T.finishStopwatch(r.state, cfg, t0 + 30 * 60_000);
    expect(f.record?.duration).toBe(1800);
    expect(f.state.phase).toBe('idle');
    expect(T.finishStopwatch(s, cfg, t0 + 30_000).record).toBeNull();
  });
});

describe('reports', () => {
  it('summary and charts', () => {
    const now = new Date(2026, 10, 25, 10).getTime();
    const ps = [pomo({ end: now }), pomo({ end: now - 30 * DAY_MS, kind: 'stopwatch', duration: 600 })];
    const ts = [task({ completed: true, completedAt: now })];
    const s = summary(ps, ts, dayKey(now));
    expect(s).toMatchObject({ pomoTotal: 1, pomoToday: 1, timeTotal: 2100, timeToday: 1500, tasksToday: 1 });
    const c = focusChart('week', dayKey(now), ps);
    expect(c).toHaveLength(7);
    expect(c[2].value).toBe(1500);
    expect(focusChart('year', dayKey(now), ps)).toHaveLength(12);
    const g = goalStats(rangeFor('month', dayKey(now)), new Map([[dayKey(now), 7200]]), 2);
    expect(g).toEqual({ focusDays: 1, goalDays: 1, rate: 100 });
  });
});

describe('forest', () => {
  it('login streak, ripening, cap', () => {
    const t = new Date(2026, 10, 25, 9).getTime();
    let f = registerLogin(initialForest(), t);
    f = registerLogin(f, t + 1000); // same day no-op
    expect(f.drops.map((d) => d.grams)).toEqual([30, 6]);
    f = registerLogin(f, t + DAY_MS);
    expect(f.streak).toBe(2);
    expect(collectReady(f, t + 1000).grams).toBe(0);
    const r = collectReady(f, t + DAY_MS + 1);
    expect(r.grams).toBe(36);
    f = addDrop(r.state, 'pomodoro', 900, t);
    expect(collectReady(f, t + DAY_MS + 2).grams).toBe(0); // above remaining cap
    expect(treeStage(0)).toBe(0);
    expect(treeStage(1000)).toBe(4);
  });
  it('merges two devices without double counting', () => {
    const t = new Date(2026, 10, 25, 9).getTime();
    // Both devices log in the same day and generate the same pomodoro drop.
    let a = registerLogin(initialForest(), t);
    let b = registerLogin(initialForest(), t + 5000);
    a = addDrop(a, 'pomodoro', 25, t, 'pomo-1');
    b = addDrop(b, 'pomodoro', 25, t + 10, 'pomo-1');
    b = addDrop(b, 'task', 5, t, 'task-x');
    expect(mergeForest(a, b).drops).toHaveLength(4); // login, streak, pomo-1, task-x
    // Each collects on its own device, offline.
    const ra = collectReady(a, t + DAY_MS + 1).state; // 30+6+25
    const rb = collectReady(b, t + DAY_MS + 2).state; // 30+6+25+5
    const m = mergeForest(ra, rb);
    expect(m.collected).toBe(66);
    expect(mergeForest(m, ra).collected).toBe(66);
    expect(m.drops.every((d) => d.collectedAt !== null)).toBe(true);
    // Legacy state without ledger keeps its total.
    expect(normalizeForest({ collected: 120 } as never).collected).toBe(120);
    expect(addDrop(m, 'pomodoro', 25, t, 'pomo-1')).toBe(m);
  });
});
