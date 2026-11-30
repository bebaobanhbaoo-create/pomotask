/**
 * The focus report, as an assistant sees it: how much focus was actually
 * spent, when, and on what. Same arithmetic the Report screen uses — the
 * functions in core/reports.ts — so a question asked here and a glance at the
 * app agree.
 *
 * Those functions read day boundaries off the host clock, and the worker runs
 * in UTC. Every record is therefore shifted into the account's wall clock
 * before it reaches them, and any time sent back out is shifted the same way.
 */
import { addDays, dayKey, formatDuration } from '../../client/src/core/dates';
import { focusBreakdown, goalStats, rangeFor, type Period, type Range } from '../../client/src/core/reports';
import { tzShift } from '../../client/src/core/exchange';
import type { Pomodoro, Task } from '../../client/src/core/types';
import { TZ_NAME, TZ_OFFSET_MINUTES, live, loadTables, localNow, meta, projectName, today, tombstone, writeAll, type Tables } from './mcp-data';
import { asString, enumOf, fail, int, obj, str, type ToolDef } from './mcp-schema';

const SHIFT = tzShift(TZ_OFFSET_MINUTES);
/** A record as the account's calendar sees it. */
const localPomo = (p: Pomodoro): Pomodoro => ({ ...p, start: p.start + SHIFT, end: p.end + SHIFT });
const localTask = (t: Task): Task => (t.completedAt === null ? t : { ...t, completedAt: t.completedAt + SHIFT });

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (s: string) => DAY.test(s);

/** "2026-11-29 14:00" or "2026-11-29T14:00" in the account's clock to epoch ms. */
function parseLocal(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const n = m.slice(1).map(Number);
  return Date.UTC(n[0], n[1] - 1, n[2], n[3], n[4]) - TZ_OFFSET_MINUTES * 60_000;
}
/**
 * Epoch ms to "2026-11-29 14:00" in the account's clock. This one is absolute,
 * not host-relative: toISOString always renders UTC, so the account's offset
 * goes in directly rather than through SHIFT.
 */
const showLocal = (ms: number) => new Date(ms + TZ_OFFSET_MINUTES * 60_000).toISOString().slice(0, 16).replace('T', ' ');

const inRange = (k: string, r: Range) => k >= r.from && k <= r.to;

/** The window a call asks about: an explicit from/to, or a named period around a date. */
function windowFor(a: Record<string, unknown>): Range | { error: string } {
  const from = asString(a.from);
  const to = asString(a.to);
  if (from || to) {
    if (!isDay(from) || !isDay(to)) return { error: 'from and to must both be days like 2026-11-29' };
    if (from > to) return { error: 'from is after to' };
    return { from, to };
  }
  const date = asString(a.date) || today();
  if (!isDay(date)) return { error: 'date must be a day like 2026-11-29' };
  const period = (asString(a.period) || 'week') as Period;
  return rangeFor(period, date);
}

/** The window of the same length ending right before `r`, for "versus last time". */
function previous(r: Range): Range {
  const days = Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000) + 1;
  return { from: addDays(r.from, -days), to: addDays(r.to, -days) };
}

function totals(t: Tables, r: Range) {
  const pomos = live(t.pomodoros).map(localPomo).filter((p) => inRange(dayKey(p.end), r));
  const done = live(t.tasks)
    .map(localTask)
    .filter((x) => x.completed && x.completedAt !== null && inRange(dayKey(x.completedAt), r));
  const seconds = pomos.reduce((n, p) => n + p.duration, 0);
  return { seconds, pomodoros: pomos.filter((p) => p.kind === 'countdown').length, sessions: pomos.length, tasksDone: done.length };
}

const LABELS = { noTask: 'Không gắn nhiệm vụ', noProject: 'Không thuộc dự án', noTag: 'Không có nhãn' };

export const reportTools: ToolDef[] = [
  {
    name: 'focus_report',
    title: 'Báo cáo tập trung',
    description:
      'How much focus time was spent in a period, which days it fell on, and what it went to — by project, and on request by tag or by task. Also how many tasks were finished, how the period compares with the one before it, and how often the daily goal was met. This is the Report screen, read out.',
    inputSchema: obj({
      period: enumOf(['day', 'week', 'month', 'year'], 'Which period around "date" (default week). "day" is that one day.'),
      date: str('Any day inside the period, YYYY-MM-DD (default today)'),
      from: str('Start of an explicit range, YYYY-MM-DD. Use with "to" instead of period/date.'),
      to: str('End of an explicit range, YYYY-MM-DD, inclusive'),
      breakdown: enumOf(['project', 'tag', 'task'], 'Group the time by this as well as by project (default project)'),
      perDay: int('How many days of the per-day list to return, oldest first. 0 leaves it out.', 0, 400),
    }),
    readOnly: true,
    run: async (a, env, uid) => {
      const r = windowFor(a);
      if ('error' in r) return fail(r.error);
      const t = await loadTables(env, uid);
      const pomos = live(t.pomodoros).map(localPomo);
      const tasks = live(t.tasks).map(localTask);
      const now = totals(t, r);
      const before = totals(t, previous(r));
      const goalHours = t.settings[0]?.dailyGoalHours ?? 0;
      // The inbox project stores an empty name; show the one people see.
      const named = live(t.projects).map((p) => ({ ...p, name: projectName(p) }));

      const perDay: { day: string; seconds: number; time: string }[] = [];
      for (let k = r.from; k <= r.to; k = addDays(k, 1)) {
        const seconds = pomos.filter((p) => dayKey(p.end) === k).reduce((n, p) => n + p.duration, 0);
        perDay.push({ day: k, seconds, time: formatDuration(seconds) });
      }
      const wanted = a.perDay === undefined ? 31 : Math.max(0, Math.min(400, Number(a.perDay) || 0));
      const daily = new Map<string, number>(perDay.map((d) => [d.day, d.seconds]));
      const goal = goalHours > 0 ? goalStats(r, daily, goalHours) : null;
      const busiest = perDay.filter((d) => d.seconds > 0).sort((x, y) => y.seconds - x.seconds)[0] ?? null;

      const slices = (kind: 'project' | 'tag' | 'task') =>
        focusBreakdown(kind, r, pomos, tasks, named, live(t.tags), LABELS).map((s) => ({
          name: s.label,
          seconds: s.seconds,
          time: formatDuration(s.seconds),
          share: now.seconds ? Math.round((s.seconds / now.seconds) * 100) : 0,
        }));
      const by = (asString(a.breakdown) || 'project') as 'project' | 'tag' | 'task';

      return {
        timezone: TZ_NAME,
        range: r,
        focus: { seconds: now.seconds, time: formatDuration(now.seconds), pomodoros: now.pomodoros, sessions: now.sessions },
        tasksDone: now.tasksDone,
        comparedWithPrevious: {
          range: previous(r),
          focusSeconds: before.seconds,
          focusTime: formatDuration(before.seconds),
          changeSeconds: now.seconds - before.seconds,
          tasksDone: before.tasksDone,
        },
        dailyGoalHours: goalHours || null,
        goal,
        busiestDay: busiest,
        ...(wanted ? { perDay: perDay.slice(-wanted) } : {}),
        byProject: slices('project'),
        ...(by === 'tag' ? { byTag: slices('tag') } : by === 'task' ? { byTask: slices('task') } : {}),
      };
    },
  },
  {
    name: 'focus_sessions',
    title: 'Các phiên tập trung',
    description: 'The individual focus records in a range — when each one started, how long it ran, and which task it was on. Use it to see the shape of a day, or to find a record to remove with delete_focus.',
    inputSchema: obj({
      date: str('One day, YYYY-MM-DD (default today)'),
      from: str('Start of a range, YYYY-MM-DD. Use with "to" instead of date.'),
      to: str('End of a range, YYYY-MM-DD, inclusive'),
      limit: int('How many to return, newest first, up to 200 (default 50)', 1, 200),
    }),
    readOnly: true,
    run: async (a, env, uid) => {
      let r: Range | { error: string };
      if (asString(a.from) || asString(a.to)) r = windowFor(a);
      else {
        const d = asString(a.date) || today();
        r = isDay(d) ? { from: d, to: d } : { error: 'date must be a day like 2026-11-29' };
      }
      if ('error' in r) return fail(r.error);
      const t = await loadTables(env, uid);
      const tasks = new Map(live(t.tasks).map((x) => [x.id, x]));
      const projects = new Map(live(t.projects).map((p) => [p.id, p]));
      const limit = Math.min(200, Math.max(1, Number(a.limit) || 50));
      const all = live(t.pomodoros)
        .map(localPomo)
        .filter((p) => inRange(dayKey(p.end), r as Range))
        .sort((x, y) => y.start - x.start);
      const rows = all.slice(0, limit).map((p) => {
        const task = p.taskId ? tasks.get(p.taskId) : undefined;
        const proj = task ? projects.get(task.projectId) : undefined;
        return {
          id: p.id,
          day: dayKey(p.end),
          start: showLocal(p.start - SHIFT),
          end: showLocal(p.end - SHIFT),
          minutes: Math.round(p.duration / 60),
          task: task?.name ?? null,
          project: proj ? projectName(proj) : null,
          kind: p.kind,
          loggedByHand: p.manual,
        };
      });
      return { timezone: TZ_NAME, range: r, count: all.length, sessions: rows };
    },
  },
  {
    name: 'log_focus',
    title: 'Ghi một phiên tập trung',
    description:
      'Record focus time that happened away from the timer, the way the app adds a record by hand. Times are the account own clock. It does not start or stop the live timer; that stays on the device.',
    inputSchema: obj(
      {
        start: str('When it began, "2026-11-29 14:00" in the account clock'),
        minutes: int('How long it ran, in minutes', 1, 1440),
        task: str('Task name or id to credit it to. Leave it out for focus not tied to a task.'),
      },
      ['start', 'minutes'],
    ),
    readOnly: false,
    run: async (a, env, uid) => {
      const start = parseLocal(asString(a.start));
      if (start === null) return fail('start must look like "2026-11-29 14:00"');
      const minutes = Math.round(Number(a.minutes));
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) return fail('minutes must be between 1 and 1440');
      if (start + SHIFT > localNow() + 60_000) return fail('that is in the future; only focus that already happened can be logged');
      const t = await loadTables(env, uid);
      const wanted = asString(a.task);
      let task: Task | undefined;
      if (wanted) {
        task = live(t.tasks).find((x) => x.id === wanted) ?? live(t.tasks).find((x) => x.name.trim().toLowerCase() === wanted.toLowerCase());
        if (!task) return fail(`no task named "${wanted}"`);
      }
      const rec: Pomodoro = { ...meta(), taskId: task?.id ?? null, subtaskId: null, start, end: start + minutes * 60_000, duration: minutes * 60, manual: true, kind: 'countdown' };
      await writeAll(env, uid, { pomodoros: [rec] });
      return { ok: true, id: rec.id, day: dayKey(start + SHIFT), start: showLocal(start), minutes, task: task?.name ?? null };
    },
  },
  {
    name: 'delete_focus',
    title: 'Xoá một phiên tập trung',
    description: 'Remove one focus record — a mistake, or a session logged twice. The id comes from focus_sessions. It goes to the trash like anything else.',
    inputSchema: obj({ id: str('Record id from focus_sessions') }, ['id']),
    readOnly: false,
    destructive: true,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const rec = live(t.pomodoros).find((p) => p.id === asString(a.id));
      if (!rec) return fail('no such focus record');
      await writeAll(env, uid, { pomodoros: [tombstone(rec)] });
      return { ok: true, removed: { day: dayKey(rec.end + SHIFT), minutes: Math.round(rec.duration / 60) } };
    },
  },
];
