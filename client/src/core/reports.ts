import { addDays, addMonths, dayKey, startOfMonth, startOfWeek, startOfYear } from './dates';
import type { DayKey, ID, Pomodoro, Project, Tag, Task } from './types';

export type Period = 'day' | 'week' | 'month' | 'year';

export interface Range {
  from: DayKey; // inclusive
  to: DayKey; // inclusive
}

export function rangeFor(period: Period, anchor: DayKey): Range {
  switch (period) {
    case 'day':
      return { from: anchor, to: anchor };
    case 'week': {
      const s = startOfWeek(anchor);
      return { from: s, to: addDays(s, 6) };
    }
    case 'month': {
      const s = startOfMonth(anchor);
      return { from: s, to: addDays(addMonths(s, 1), -1) };
    }
    case 'year': {
      const s = startOfYear(anchor);
      return { from: s, to: addDays(addMonths(s, 12), -1) };
    }
  }
}

export function shiftAnchor(period: Period, anchor: DayKey, dir: -1 | 1): DayKey {
  switch (period) {
    case 'day':
      return addDays(anchor, dir);
    case 'week':
      return addDays(anchor, 7 * dir);
    case 'month':
      return addMonths(anchor, dir);
    case 'year':
      return addMonths(anchor, 12 * dir);
  }
}

const inRange = (k: DayKey, r: Range) => k >= r.from && k <= r.to;
const live = <T extends { deleted: boolean }>(xs: T[]) => xs.filter((x) => !x.deleted);

export interface Summary {
  pomoTotal: number;
  pomoWeek: number;
  pomoToday: number;
  timeTotal: number;
  timeWeek: number;
  timeToday: number;
  tasksTotal: number;
  tasksWeek: number;
  tasksToday: number;
}

export function summary(pomodoros: Pomodoro[], tasks: Task[], today: DayKey): Summary {
  const week = rangeFor('week', today);
  const s: Summary = { pomoTotal: 0, pomoWeek: 0, pomoToday: 0, timeTotal: 0, timeWeek: 0, timeToday: 0, tasksTotal: 0, tasksWeek: 0, tasksToday: 0 };
  for (const p of live(pomodoros)) {
    const k = dayKey(p.end);
    const isPomo = p.kind === 'countdown' ? 1 : 0;
    s.pomoTotal += isPomo;
    s.timeTotal += p.duration;
    if (inRange(k, week)) {
      s.pomoWeek += isPomo;
      s.timeWeek += p.duration;
    }
    if (k === today) {
      s.pomoToday += isPomo;
      s.timeToday += p.duration;
    }
  }
  for (const t of live(tasks)) {
    if (!t.completed || t.completedAt === null) continue;
    const k = dayKey(t.completedAt);
    s.tasksTotal++;
    if (inRange(k, week)) s.tasksWeek++;
    if (k === today) s.tasksToday++;
  }
  return s;
}

export interface Slice {
  key: string;
  label: string;
  color: string;
  seconds: number;
}

export type Breakdown = 'task' | 'project' | 'tag';

/** Focus time inside `range` grouped by task, project or tag. */
export function focusBreakdown(
  by: Breakdown,
  range: Range,
  pomodoros: Pomodoro[],
  tasks: Task[],
  projects: Project[],
  tags: Tag[],
  labels: { noTask: string; noProject: string; noTag: string },
): Slice[] {
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const projMap = new Map(projects.map((p) => [p.id, p]));
  const tagMap = new Map(tags.map((t) => [t.id, t]));
  const acc = new Map<string, Slice>();
  const add = (key: string, label: string, color: string, sec: number) => {
    const cur = acc.get(key);
    if (cur) cur.seconds += sec;
    else acc.set(key, { key, label, color, seconds: sec });
  };
  for (const p of live(pomodoros)) {
    if (!inRange(dayKey(p.end), range)) continue;
    const task = p.taskId ? taskMap.get(p.taskId) : undefined;
    if (by === 'task') {
      const proj = task ? projMap.get(task.projectId) : undefined;
      if (task) add(task.id, task.name, proj?.color ?? '#999', p.duration);
      else add('none', labels.noTask, '#bbb', p.duration);
    } else if (by === 'project') {
      const proj = task ? projMap.get(task.projectId) : undefined;
      if (proj) add(proj.id, proj.name, proj.color, p.duration);
      else add('none', labels.noProject, '#bbb', p.duration);
    } else {
      const ids = task?.tagIds.filter((id) => tagMap.has(id)) ?? [];
      if (ids.length === 0) add('none', labels.noTag, '#bbb', p.duration);
      for (const id of ids) {
        const tg = tagMap.get(id)!;
        add(id, tg.name, tg.color, p.duration);
      }
    }
  }
  return [...acc.values()].sort((a, b) => b.seconds - a.seconds);
}

export interface Bucket {
  label: string;
  from: DayKey;
  to: DayKey;
  value: number;
}

/** Buckets for the bar charts: days of week/month, months of year. Day period → 7 days ending at anchor. */
export function buckets(period: Period, anchor: DayKey): Bucket[] {
  const out: Bucket[] = [];
  if (period === 'year') {
    const s = startOfYear(anchor);
    for (let i = 0; i < 12; i++) {
      const from = addMonths(s, i);
      out.push({ label: String(i + 1), from, to: addDays(addMonths(from, 1), -1), value: 0 });
    }
    return out;
  }
  const r = period === 'day' ? { from: addDays(anchor, -6), to: anchor } : rangeFor(period, anchor);
  for (let k = r.from; k <= r.to; k = addDays(k, 1)) out.push({ label: k.slice(8), from: k, to: k, value: 0 });
  return out;
}

export function focusChart(period: Period, anchor: DayKey, pomodoros: Pomodoro[]): Bucket[] {
  const bs = buckets(period, anchor);
  for (const p of live(pomodoros)) {
    const k = dayKey(p.end);
    const b = bs.find((x) => k >= x.from && k <= x.to);
    if (b) b.value += p.duration;
  }
  return bs;
}

export function taskChart(period: Period, anchor: DayKey, tasks: Task[]): Bucket[] {
  const bs = buckets(period, anchor);
  for (const t of live(tasks)) {
    if (!t.completed || t.completedAt === null) continue;
    const k = dayKey(t.completedAt);
    const b = bs.find((x) => k >= x.from && k <= x.to);
    if (b) b.value += 1;
  }
  return bs;
}

/** Per-day focus seconds, used by the goal calendar. */
export function dailyFocus(pomodoros: Pomodoro[]): Map<DayKey, number> {
  const m = new Map<DayKey, number>();
  for (const p of live(pomodoros)) {
    const k = dayKey(p.end);
    m.set(k, (m.get(k) ?? 0) + p.duration);
  }
  return m;
}

export function goalStats(range: Range, daily: Map<DayKey, number>, goalHours: number) {
  let focusDays = 0;
  let goalDays = 0;
  for (let k = range.from; k <= range.to; k = addDays(k, 1)) {
    const s = daily.get(k) ?? 0;
    if (s > 0) focusDays++;
    if (s >= goalHours * 3600) goalDays++;
  }
  const rate = focusDays ? Math.round((goalDays / focusDays) * 100) : 0;
  return { focusDays, goalDays, rate };
}

/** Segments for the "Pomodoro records" timeline grid: per day, [startHourFraction, endHourFraction]. */
export function timeline(pomodoros: Pomodoro[], days: DayKey[]): Map<DayKey, { from: number; to: number; id: ID }[]> {
  const m = new Map<DayKey, { from: number; to: number; id: ID }[]>(days.map((d) => [d, []]));
  for (const p of live(pomodoros)) {
    const k = dayKey(p.start);
    const row = m.get(k);
    if (!row) continue;
    const s = new Date(p.start);
    const e = new Date(p.end);
    const from = s.getHours() + s.getMinutes() / 60;
    const to = dayKey(p.end) === k ? e.getHours() + e.getMinutes() / 60 : 24;
    row.push({ from, to: Math.max(to, from + 0.05), id: p.id });
  }
  return m;
}
