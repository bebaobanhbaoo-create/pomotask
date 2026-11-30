/**
 * Human/AI-friendly JSON exchange format ("pomotask" v1).
 *
 * - Export: everything the user is working on, readable without the app
 *   (names instead of ids, local dates/times, a summary, focus history).
 * - Import: a plan written by a person or an AI. Projects and tags are
 *   referenced by name (created when missing); tasks carrying an "id" from an
 *   export are updated, other tasks are matched by title + project + due date
 *   (so importing the same plan twice does not duplicate it) or created.
 *
 * Pure functions: no I/O, fully unit-tested.
 */
import { addDays, dayKey, today as todayKey } from './dates';
import type { DayKey, Folder, Pomodoro, Priority, Project, RepeatRule, Settings, Subtask, Tag, Task } from './types';

export const FORMAT = 'pomotask';
export const VERSION = 1;

const PRIORITIES = ['none', 'low', 'medium', 'high'] as const;
type PriorityName = (typeof PRIORITIES)[number];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export interface XSubtask {
  title: string;
  done?: boolean;
}
export interface XRepeat {
  every?: number;
  unit: 'day' | 'week' | 'month' | 'year';
  weekdays?: (typeof WEEKDAYS)[number][];
}
export interface XTask {
  id?: string;
  title: string;
  project?: string;
  tags?: string[];
  priority?: PriorityName;
  /** YYYY-MM-DD, or "today" / "tomorrow". */
  due?: string | null;
  /** HH:MM – planned start on the due day (shown on the calendar timeline, reminder at that time). */
  start?: string | null;
  /** Estimated pomodoros. */
  pomodoros?: number;
  /** Per-task pomodoro length in minutes. */
  pomodoroMinutes?: number | null;
  /** YYYY-MM-DDTHH:MM local time; overrides start for the reminder. */
  reminder?: string | null;
  repeat?: XRepeat | null;
  note?: string;
  subtasks?: XSubtask[];
  /** Pinned to "Today". */
  today?: boolean;
  done?: boolean;
  // Export-only context:
  completedAt?: string;
  createdAt?: string;
  focusMinutes?: number;
}
export interface XFocus {
  taskId: string | null;
  task: string | null;
  start: string;
  minutes: number;
  type: 'pomodoro' | 'stopwatch';
  manual: boolean;
}
export interface XDoc {
  format: typeof FORMAT;
  version: number;
  exportedAt?: string;
  timezone?: string;
  about?: string;
  settings?: Record<string, unknown>;
  summary?: Record<string, unknown>;
  projects?: { name: string; color?: string; folder?: string | null; completed?: boolean }[];
  tags?: { name: string; color?: string }[];
  tasks: XTask[];
  focusSessions?: XFocus[];
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Dates and times here are the user's wall clock, which `dayKey` and friends
 * read from the host. That is right in the apps and wrong on the server, which
 * runs in UTC — so a caller there passes the account's offset and every
 * timestamp is shifted by the difference before it is formatted or parsed.
 */
const hostOffsetMinutes = () => -new Date().getTimezoneOffset();
export const tzShift = (tzOffsetMinutes?: number) => (tzOffsetMinutes === undefined ? 0 : (tzOffsetMinutes - hostOffsetMinutes()) * 60_000);
/** Local "YYYY-MM-DDTHH:MM". */
export function localDateTime(ms: number): string {
  const d = new Date(ms);
  return `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// ---------------------------------------------------------------- export

export interface ExportInput {
  /** The account's UTC offset in minutes; omit to use the host's own clock. */
  tzOffsetMinutes?: number;
  projects: Project[];
  folders: Folder[];
  tags: Tag[];
  tasks: Task[];
  subtasks: Subtask[];
  pomodoros: Pomodoro[];
  settings: Settings;
  defaultProjectName: string;
  now?: number;
}

export function buildExport(inp: ExportInput): XDoc {
  const shift = tzShift(inp.tzOffsetMinutes);
  const at = (ms: number) => ms + shift;
  const now = (inp.now ?? Date.now()) + shift;
  const live = <T extends { deleted: boolean }>(xs: T[]) => xs.filter((x) => !x.deleted);
  const projects = live(inp.projects).sort((a, b) => a.order - b.order);
  const pName = (p: Project | undefined) => (p ? (p.isDefault && !p.name ? inp.defaultProjectName : p.name) : inp.defaultProjectName);
  const projById = new Map(projects.map((p) => [p.id, p]));
  const folderById = new Map(live(inp.folders).map((f) => [f.id, f]));
  const tagById = new Map(live(inp.tags).map((t) => [t.id, t]));
  const subsByTask = new Map<string, Subtask[]>();
  for (const s of live(inp.subtasks)) subsByTask.set(s.taskId, [...(subsByTask.get(s.taskId) ?? []), s]);
  const focusByTask = new Map<string, number>();
  const pomos = live(inp.pomodoros).sort((a, b) => a.start - b.start);
  for (const p of pomos) if (p.taskId) focusByTask.set(p.taskId, (focusByTask.get(p.taskId) ?? 0) + p.duration);
  const tasks = live(inp.tasks);
  const taskById = new Map(tasks.map((t) => [t.id, t]));

  const xTasks: XTask[] = tasks
    .sort((a, b) => Number(a.completed) - Number(b.completed) || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.order - b.order)
    .map((t) => {
      const x: XTask = { id: t.id, title: t.name, project: pName(projById.get(t.projectId)) };
      const tags = t.tagIds.map((id) => tagById.get(id)?.name).filter((n): n is string => !!n);
      if (tags.length) x.tags = tags;
      if (t.priority) x.priority = PRIORITIES[t.priority];
      if (t.dueDate) x.due = t.dueDate;
      if (t.reminderAt) {
        if (t.dueDate && dayKey(at(t.reminderAt)) === t.dueDate) x.start = hhmm(at(t.reminderAt));
        else x.reminder = localDateTime(at(t.reminderAt));
      }
      if (t.estimatedPomodoros) x.pomodoros = t.estimatedPomodoros;
      if (t.pomodoroLength) x.pomodoroMinutes = t.pomodoroLength;
      if (t.repeat) x.repeat = { every: t.repeat.every, unit: t.repeat.unit, ...(t.repeat.unit === 'week' ? { weekdays: t.repeat.weekdays.map((d) => WEEKDAYS[d]) } : {}) };
      if (t.note) x.note = t.note;
      const subs = (subsByTask.get(t.id) ?? []).sort((a, b) => a.order - b.order);
      if (subs.length) x.subtasks = subs.map((s) => ({ title: s.name, ...(s.completed ? { done: true } : {}) }));
      if (t.isToday) x.today = true;
      if (t.completed) {
        x.done = true;
        if (t.completedAt) x.completedAt = localDateTime(at(t.completedAt));
      }
      x.createdAt = localDateTime(at(t.createdAt));
      const f = focusByTask.get(t.id);
      if (f) x.focusMinutes = Math.round(f / 60);
      return x;
    });

  const today = dayKey(now);
  const open = tasks.filter((t) => !t.completed);
  const focusToday = pomos.filter((p) => dayKey(at(p.end)) === today).reduce((a, p) => a + p.duration, 0);
  const weekAgo = addDays(today, -6);
  const focusWeek = pomos.filter((p) => dayKey(at(p.end)) >= weekAgo).reduce((a, p) => a + p.duration, 0);

  return {
    format: FORMAT,
    version: VERSION,
    exportedAt: localDateTime(now),
    timezone: inp.tzOffsetMinutes === undefined ? Intl.DateTimeFormat().resolvedOptions().timeZone : `UTC${inp.tzOffsetMinutes >= 0 ? '+' : '-'}${Math.abs(inp.tzOffsetMinutes) / 60}`,
    about:
      'Pomotask export: to-do list + Pomodoro focus history. "tasks" are the user\'s tasks (done=true means completed). ' +
      '"due" is the due date, "start" the planned start time that day, "pomodoros" the estimate (1 pomodoro = settings.pomodoroMinutes). ' +
      'To send a plan back, return JSON in the same format with only "format", "version" and "tasks" (keep "id" to update an existing task).',
    settings: {
      pomodoroMinutes: inp.settings.pomodoroLength,
      shortBreakMinutes: inp.settings.shortBreakLength,
      longBreakMinutes: inp.settings.longBreakLength,
      longBreakEvery: inp.settings.longBreakAfter,
      dailyGoalHours: inp.settings.dailyGoalHours,
    },
    summary: {
      openTasks: open.length,
      overdueTasks: open.filter((t) => t.dueDate && t.dueDate < today).length,
      dueToday: open.filter((t) => t.dueDate === today || t.isToday).length,
      completedTasks: tasks.length - open.length,
      focusMinutesToday: Math.round(focusToday / 60),
      focusMinutesLast7Days: Math.round(focusWeek / 60),
      totalFocusMinutes: Math.round(pomos.reduce((a, p) => a + p.duration, 0) / 60),
    },
    projects: projects.map((p) => ({
      name: pName(p),
      color: p.color,
      ...(p.folderId && folderById.get(p.folderId) ? { folder: folderById.get(p.folderId)!.name } : {}),
      ...(p.hidden ? { completed: true } : {}),
    })),
    tags: live(inp.tags).map((t) => ({ name: t.name, color: t.color })),
    tasks: xTasks,
    focusSessions: pomos.map((p) => ({
      taskId: p.taskId,
      task: p.taskId ? (taskById.get(p.taskId)?.name ?? null) : null,
      start: localDateTime(at(p.start)),
      minutes: Math.round(p.duration / 60),
      type: p.kind === 'countdown' ? 'pomodoro' : 'stopwatch',
      manual: p.manual,
    })),
  };
}

// ---------------------------------------------------------------- import

export interface TaskFields {
  name: string;
  projectName: string;
  tagNames: string[];
  priority: Priority;
  dueDate: DayKey | null;
  reminderAt: number | null;
  estimatedPomodoros: number;
  pomodoroLength: number | null;
  repeat: RepeatRule | null;
  note: string;
  isToday: boolean;
  completed: boolean;
  subtasks: XSubtask[] | null;
}

export type ImportOp = { kind: 'create'; fields: TaskFields } | { kind: 'update'; id: string; fields: Partial<TaskFields> };

export interface ImportPlan {
  ops: ImportOp[];
  newProjects: string[];
  newTags: string[];
  errors: string[];
  created: number;
  updated: number;
}

export interface ImportState {
  /** The account's UTC offset in minutes; omit to use the host's own clock. */
  tzOffsetMinutes?: number;
  tasks: Task[];
  projects: Project[];
  tags: Tag[];
  defaultProjectName: string;
  now?: number;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function parseDue(v: unknown, today: DayKey): DayKey | null | undefined | Error {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (typeof v !== 'string') return new Error('due');
  const s = v.trim().toLowerCase();
  if (s === 'today' || s === 'hôm nay') return today;
  if (s === 'tomorrow' || s === 'ngày mai') return addDays(today, 1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Error('due');
  const d = new Date(`${s}T00:00`);
  return isNaN(d.getTime()) || dayKey(d) !== s ? new Error('due') : s;
}

function parseTime(v: unknown): [number, number] | null | undefined | Error {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const m = typeof v === 'string' ? /^(\d{1,2}):(\d{2})$/.exec(v.trim()) : null;
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return new Error('time');
  return [Number(m[1]), Number(m[2])];
}

function parseLocal(v: unknown): number | null | undefined | Error {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}[T ]\d{1,2}:\d{2}/.test(v.trim())) return new Error('reminder');
  const t = new Date(v.trim().replace(' ', 'T')).getTime();
  return isNaN(t) ? new Error('reminder') : t;
}

function parseRepeat(v: unknown): RepeatRule | null | undefined | Error {
  if (v === undefined) return undefined;
  if (v === null || v === '' || v === 'none') return null;
  if (typeof v === 'string') {
    const map: Record<string, RepeatRule['unit']> = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };
    return map[v] ? { unit: map[v], every: 1, weekdays: [] } : new Error('repeat');
  }
  if (!isObj(v) || !['day', 'week', 'month', 'year'].includes(String(v.unit))) return new Error('repeat');
  const every = v.every === undefined ? 1 : Number(v.every);
  if (!Number.isInteger(every) || every < 1 || every > 365) return new Error('repeat');
  const wds = Array.isArray(v.weekdays) ? v.weekdays.map((d) => WEEKDAYS.indexOf(String(d).toLowerCase().slice(0, 3) as (typeof WEEKDAYS)[number])) : [];
  if (wds.some((d) => d < 0)) return new Error('repeat');
  return { unit: v.unit as RepeatRule['unit'], every, weekdays: v.unit === 'week' ? [...new Set(wds)] : [] };
}

/** Parse + validate a document and plan the changes, without touching any data. */
export function planImport(doc: unknown, state: ImportState): ImportPlan {
  const plan: ImportPlan = { ops: [], newProjects: [], newTags: [], errors: [], created: 0, updated: 0 };
  if (!isObj(doc)) {
    plan.errors.push('Nội dung không phải một đối tượng JSON');
    return plan;
  }
  if (doc.format !== undefined && doc.format !== FORMAT) plan.errors.push(`"format" phải là "${FORMAT}"`);
  if (typeof doc.version === 'number' && doc.version > VERSION) plan.errors.push(`Phiên bản ${doc.version} mới hơn phiên bản hỗ trợ (${VERSION})`);
  const rawTasks = Array.isArray(doc.tasks) ? doc.tasks : Array.isArray(doc) ? doc : null;
  if (!rawTasks) {
    plan.errors.push('Thiếu danh sách "tasks"');
    return plan;
  }
  const shift = tzShift(state.tzOffsetMinutes);
  const today = todayKey((state.now ?? Date.now()) + shift);
  const norm = (s: string) => s.trim().toLowerCase();
  const pName = (p: Project) => (p.isDefault && !p.name ? state.defaultProjectName : p.name);
  const liveProjects = state.projects.filter((p) => !p.deleted);
  const projectNames = new Set(liveProjects.map((p) => norm(pName(p))));
  const tagNames = new Set(state.tags.filter((t) => !t.deleted).map((t) => norm(t.name)));
  const byId = new Map(state.tasks.filter((t) => !t.deleted).map((t) => [t.id, t]));
  const projOf = (t: Task) => pName(liveProjects.find((p) => p.id === t.projectId) ?? liveProjects[0]);
  const matchKey = (title: string, project: string, due: string | null) => `${norm(title)}|${norm(project)}|${due ?? ''}`;
  const openByKey = new Map<string, Task>();
  for (const t of byId.values()) if (!t.completed) openByKey.set(matchKey(t.name, projOf(t), t.dueDate), t);

  // Declared projects/tags (optional sections) are created even if unused.
  for (const p of Array.isArray(doc.projects) ? doc.projects : []) {
    const n = isObj(p) && typeof p.name === 'string' ? p.name.trim() : '';
    if (n && !projectNames.has(norm(n))) {
      projectNames.add(norm(n));
      plan.newProjects.push(n);
    }
  }
  for (const t of Array.isArray(doc.tags) ? doc.tags : []) {
    const n = isObj(t) && typeof t.name === 'string' ? t.name.trim() : '';
    if (n && !tagNames.has(norm(n))) {
      tagNames.add(norm(n));
      plan.newTags.push(n);
    }
  }

  rawTasks.forEach((raw, i) => {
    const where = `tasks[${i}]`;
    if (!isObj(raw)) return void plan.errors.push(`${where}: không phải đối tượng`);
    const title = typeof raw.title === 'string' ? raw.title.trim() : typeof raw.name === 'string' ? raw.name.trim() : '';
    const existing = typeof raw.id === 'string' ? byId.get(raw.id) : undefined;
    if (!title && !existing) return void plan.errors.push(`${where}: thiếu "title"`);
    const errs: string[] = [];
    const due = parseDue(raw.due, today);
    if (due instanceof Error) errs.push('"due" phải là YYYY-MM-DD, "today" hoặc "tomorrow"');
    const start = parseTime(raw.start);
    if (start instanceof Error) errs.push('"start" phải là HH:MM');
    const reminder = parseLocal(raw.reminder);
    if (reminder instanceof Error) errs.push('"reminder" phải là YYYY-MM-DDTHH:MM');
    const repeat = parseRepeat(raw.repeat);
    if (repeat instanceof Error) errs.push('"repeat" không hợp lệ');
    if (raw.priority !== undefined && !PRIORITIES.includes(raw.priority as PriorityName)) errs.push('"priority" phải là none|low|medium|high');
    if (raw.pomodoros !== undefined && !(Number.isInteger(raw.pomodoros) && (raw.pomodoros as number) >= 0 && (raw.pomodoros as number) <= 100)) errs.push('"pomodoros" phải là số nguyên 0–100');
    if (raw.pomodoroMinutes !== undefined && raw.pomodoroMinutes !== null && !(Number.isInteger(raw.pomodoroMinutes) && (raw.pomodoroMinutes as number) >= 1 && (raw.pomodoroMinutes as number) <= 240)) errs.push('"pomodoroMinutes" phải từ 1 đến 240');
    if (raw.tags !== undefined && !(Array.isArray(raw.tags) && raw.tags.every((x) => typeof x === 'string'))) errs.push('"tags" phải là danh sách tên');
    if (raw.subtasks !== undefined && !(Array.isArray(raw.subtasks) && raw.subtasks.every((s) => typeof s === 'string' || (isObj(s) && typeof s.title === 'string')))) errs.push('"subtasks" phải là danh sách {title}');
    if (errs.length) return void plan.errors.push(`${where} (${title || raw.id}): ${errs.join('; ')}`);

    const project = typeof raw.project === 'string' && raw.project.trim() ? raw.project.trim() : existing ? projOf(existing) : state.defaultProjectName;
    if (!projectNames.has(norm(project))) {
      projectNames.add(norm(project));
      plan.newProjects.push(project);
    }
    const tags = (raw.tags as string[] | undefined)?.map((x) => x.trim()).filter(Boolean);
    for (const tg of tags ?? []) {
      if (!tagNames.has(norm(tg))) {
        tagNames.add(norm(tg));
        plan.newTags.push(tg);
      }
    }
    const dueVal = due as DayKey | null | undefined;
    const effectiveDue = dueVal === undefined ? (existing?.dueDate ?? null) : dueVal;
    let reminderAt: number | null | undefined = reminder as number | null | undefined;
    const st = start as [number, number] | null | undefined;
    // Times the plan gave as wall clock were parsed on the host's clock; move
    // them onto the account's.
    if (typeof reminderAt === 'number') reminderAt -= shift;
    if (reminderAt === undefined && st !== undefined) {
      if (st === null) reminderAt = null;
      else {
        const base = effectiveDue ?? today;
        const d = new Date(`${base}T00:00`);
        d.setHours(st[0], st[1], 0, 0);
        reminderAt = d.getTime() - shift;
      }
    }
    const subs = (raw.subtasks as (string | XSubtask)[] | undefined)?.map((s) => (typeof s === 'string' ? { title: s } : { title: s.title, done: !!s.done }));

    const fields: Partial<TaskFields> = {};
    if (title) fields.name = title;
    if (raw.project !== undefined || !existing) fields.projectName = project;
    if (tags) fields.tagNames = tags;
    if (raw.priority !== undefined) fields.priority = PRIORITIES.indexOf(raw.priority as PriorityName) as Priority;
    if (dueVal !== undefined) fields.dueDate = dueVal;
    if (reminderAt !== undefined) fields.reminderAt = reminderAt;
    if (raw.pomodoros !== undefined) fields.estimatedPomodoros = raw.pomodoros as number;
    if (raw.pomodoroMinutes !== undefined) fields.pomodoroLength = (raw.pomodoroMinutes as number | null) ?? null;
    if (repeat !== undefined) fields.repeat = repeat as RepeatRule | null;
    if (typeof raw.note === 'string') fields.note = raw.note;
    if (typeof raw.today === 'boolean') fields.isToday = raw.today;
    if (typeof raw.done === 'boolean') fields.completed = raw.done;
    if (subs) fields.subtasks = subs;

    const target = existing ?? openByKey.get(matchKey(title, project, effectiveDue));
    if (target) {
      plan.ops.push({ kind: 'update', id: target.id, fields });
      plan.updated++;
    } else {
      plan.ops.push({
        kind: 'create',
        fields: {
          name: title,
          projectName: project,
          tagNames: tags ?? [],
          priority: fields.priority ?? 0,
          dueDate: effectiveDue,
          reminderAt: reminderAt ?? null,
          estimatedPomodoros: fields.estimatedPomodoros ?? 0,
          pomodoroLength: fields.pomodoroLength ?? null,
          repeat: fields.repeat ?? null,
          note: fields.note ?? '',
          isToday: fields.isToday ?? false,
          completed: fields.completed ?? false,
          subtasks: subs ?? null,
        },
      });
      plan.created++;
      openByKey.set(matchKey(title, project, effectiveDue), { id: `pending-${i}` } as Task);
    }
  });
  return plan;
}

/** Instructions + example to give to a person or an AI who will plan for you. */
export function planningGuide(today: DayKey, pomodoroMinutes = 25): string {
  const example: XDoc = {
    format: FORMAT,
    version: VERSION,
    tasks: [
      { title: 'Viết báo cáo quý', project: 'Công việc', due: today, start: '09:00', pomodoros: 4, priority: 'high', subtasks: [{ title: 'Tổng hợp số liệu' }, { title: 'Vẽ biểu đồ' }] },
      { title: 'Ôn tiếng Anh', project: 'Học tập', due: addDays(today, 1), start: '20:00', pomodoros: 2, tags: ['Thói quen'], repeat: { unit: 'day', every: 1 } },
      { title: 'Đi siêu thị', project: 'Gia đình', due: addDays(today, 2) },
    ],
  };
  return `Hãy lên lịch giúp tôi và trả lời CHỈ bằng JSON theo đúng định dạng Pomotask dưới đây (không thêm chữ nào khác).

Quy tắc:
- "format": "pomotask", "version": 1, "tasks": danh sách nhiệm vụ.
- Mỗi nhiệm vụ: "title" (bắt buộc), "project" (tên dự án, tự tạo nếu chưa có), "due" (YYYY-MM-DD), "start" (HH:MM, giờ bắt đầu trong ngày đó), "pomodoros" (số Pomodoro ước tính, 1 Pomodoro = ${pomodoroMinutes} phút), "priority" (none|low|medium|high), "tags" (danh sách tên nhãn), "note", "subtasks" (danh sách {"title"}), "repeat" ({"unit": "day|week|month|year", "every": 1, "weekdays": ["mon","fri"]}).
- Muốn sửa một nhiệm vụ đã có trong file xuất của tôi thì giữ nguyên "id" của nó; nhiệm vụ mới thì bỏ "id".
- Hôm nay là ${today}.

Ví dụ:
${JSON.stringify(example, null, 2)}`;
}
