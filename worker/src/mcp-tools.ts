/**
 * What an assistant can do in this account. The aim is parity with the app for
 * organising work: tasks, subtasks, projects, folders, tags and settings.
 *
 * Writes mirror the app's own rules — deleting a project takes its tasks with
 * it, deleting a tag removes it from every task, the last project cannot be
 * deleted — so an assistant cannot leave the account in a state the apps would
 * never produce.
 */
import { nextOccurrence } from '../../client/src/core/repeat';
import { TRASH_DAYS, byEntity, trashEntries } from '../../client/src/core/trash';
import { SETTINGS_ID, type Folder, type Project, type Settings, type Subtask, type Tag, type Task } from '../../client/src/core/types';
import {
  TZ_NAME,
  cascadeTasks,
  exportDoc,
  findFolder,
  findProject,
  findTag,
  folderPath,
  folderTree,
  live,
  loadTables,
  meta,
  norm,
  planFor,
  projectName,
  stamp,
  purge,
  today,
  tombstone,
  untomb,
  writeAll,
  type Entity,
  type Synced,
  type Tables,
} from './mcp-data';
import { uuid } from './crypto';
import type { Env } from './app';

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
  destructive?: boolean;
  run: (args: Args, env: Env, uid: string) => Promise<unknown>;
}

type Args = Record<string, unknown>;

const str = (d: string) => ({ type: 'string', description: d });
const bool = (d: string) => ({ type: 'boolean', description: d });
const int = (d: string, min?: number, max?: number) => ({ type: 'integer', description: d, ...(min === undefined ? {} : { minimum: min }), ...(max === undefined ? {} : { maximum: max }) });
const enumOf = (values: string[], d: string) => ({ type: 'string', enum: values, description: d });
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });

const MAX_TASKS_PER_CALL = 60;
const COLORS = ['#f05b4b', '#f2a65a', '#f4c430', '#4bb573', '#3d9df3', '#8a63d2', '#e05297', '#6b7280'];
const asString = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const fail = (message: string) => ({ error: message });

/** Colour given by name or hex; anything else picks one from the palette. */
const pickColour = (v: unknown, n: number) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim() : COLORS[n % COLORS.length]);

// ---------------------------------------------------------------- reading

const readTools: ToolDef[] = [
  {
    name: 'get_context',
    title: 'Xem ngữ cảnh',
    description:
      "The user's current workload: open tasks, what is overdue or due today, their projects, folders and tags, focus statistics and timer settings. Call this before planning so the plan fits what they already have.",
    inputSchema: obj({}),
    readOnly: true,
    run: async (_a, env, uid) => {
      const t = await loadTables(env, uid);
      const doc = exportDoc(t);
      return {
        today: today(),
        timezone: TZ_NAME,
        settings: doc.settings,
        summary: doc.summary,
        projects: doc.projects,
        folders: live(t.folders).map((f) => f.name),
        tags: doc.tags,
        openTasks: doc.tasks.filter((x) => !x.done).slice(0, 60),
      };
    },
  },
  {
    name: 'list_tasks',
    title: 'Liệt kê nhiệm vụ',
    description: 'List tasks, filtered. Every task carries its id, which the editing tools need.',
    inputSchema: obj({
      project: str('Project name'),
      tag: str('Tag name'),
      due: str('Due on this day, YYYY-MM-DD'),
      dueBefore: str('Due on or before this day, YYYY-MM-DD'),
      overdue: bool('Only tasks whose due date has passed'),
      search: str('Match this text in the title or note'),
      includeCompleted: bool('Include finished tasks (default false)'),
      limit: int('How many to return, up to 200', 1, 200),
    }),
    readOnly: true,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const doc = exportDoc(t);
      const byId = new Map(live(t.tasks).map((x) => [x.id, x]));
      const tagName = asString(a.tag);
      const search = norm(asString(a.search));
      const limit = Math.min(200, Math.max(1, Number(a.limit) || 50));
      const now = today();
      const out = doc.tasks
        .filter((x) => (a.includeCompleted ? true : !x.done))
        .filter((x) => (a.project ? norm(x.project ?? '') === norm(asString(a.project)) : true))
        .filter((x) => (tagName ? (x.tags ?? []).some((n) => norm(n) === norm(tagName)) : true))
        .filter((x) => (a.due ? x.due === a.due : true))
        .filter((x) => (a.dueBefore ? !!x.due && x.due <= String(a.dueBefore) : true))
        .filter((x) => (a.overdue ? !!x.due && x.due < now && !x.done : true))
        .filter((x) => (search ? norm(x.title).includes(search) || norm(x.note ?? '').includes(search) : true))
        .slice(0, limit)
        .map((x) => ({ ...x, subtaskIds: live(t.subtasks).filter((s) => s.taskId === x.id).map((s) => s.id) }));
      return { count: out.length, total: byId.size, tasks: out };
    },
  },
  {
    name: 'get_settings',
    title: 'Xem cài đặt',
    description: 'Every setting this account has, with the ones update_settings can change marked.',
    inputSchema: obj({}),
    readOnly: true,
    run: async (_a, env, uid) => {
      const t = await loadTables(env, uid);
      const s = t.settings[0];
      if (!s) return fail('settings not synced yet — open the app once on any device');
      const { id, updatedAt, deleted, dirty, _ft, ...rest } = s as Settings & { _ft?: unknown };
      void id, updatedAt, deleted, dirty, _ft;
      return { settings: rest, editable: Object.keys(EDITABLE) };
    },
  },
];

// ---------------------------------------------------------------- tasks

const taskTools: ToolDef[] = [
  {
    name: 'create_tasks',
    title: 'Tạo nhiệm vụ',
    description:
      'Add or update tasks from a plan, in the Pomotask JSON format. Projects and tags named here are created when missing. To change an existing task, include its "id" and only the fields you want changed. Without an id, a task matching an open one by title + project + due date is updated rather than duplicated, so re-sending a plan is safe.',
    inputSchema: obj(
      {
        tasks: {
          type: 'array',
          description:
            'Each item: title (required), id, project, due (YYYY-MM-DD | today | tomorrow), start (HH:MM), pomodoros, priority (none|low|medium|high), tags, note, subtasks, repeat, today (pin to the Today list), done.',
          items: { type: 'object' },
          maxItems: MAX_TASKS_PER_CALL,
        },
      },
      ['tasks'],
    ),
    readOnly: false,
    run: async (a, env, uid) => {
      const items = Array.isArray(a.tasks) ? a.tasks : [];
      if (!items.length) return fail('tasks is empty');
      if (items.length > MAX_TASKS_PER_CALL) return fail(`at most ${MAX_TASKS_PER_CALL} tasks per call`);
      const t = await loadTables(env, uid);
      const plan = planFor(items, t);
      if (!plan.ops.length) return { applied: false, created: 0, updated: 0, newProjects: [], newTags: [], skipped: plan.errors, tasks: [] };

      const now = Date.now();
      const projects = live(t.projects);
      const tags = live(t.tags);
      const projectId = new Map(projects.map((p) => [norm(projectName(p)), p.id]));
      const tagId = new Map(tags.map((x) => [norm(x.name), x.id]));
      const newProjects: Project[] = [];
      const newTags: Tag[] = [];
      let order = Math.max(0, ...projects.map((p) => p.order)) + 1;
      for (const name of plan.newProjects) {
        if (projectId.has(norm(name))) continue;
        const p: Project = { ...meta(now), name, color: pickColour(null, projects.length + newProjects.length), order: order++, folderId: null, hidden: false, isDefault: false };
        projectId.set(norm(name), p.id);
        newProjects.push(p);
      }
      let tagOrder = Math.max(0, ...tags.map((x) => x.order)) + 1;
      for (const name of plan.newTags) {
        if (tagId.has(norm(name))) continue;
        const x: Tag = { ...meta(now), name, color: pickColour(null, tags.length + newTags.length + 3), order: tagOrder++ };
        tagId.set(norm(name), x.id);
        newTags.push(x);
      }

      const fallback = projects.find((p) => p.isDefault)?.id ?? projects[0]?.id ?? newProjects[0]?.id;
      if (!fallback) return fail('no project to put tasks in');
      const byId = new Map(t.tasks.map((x) => [x.id, x]));
      const tasksOut: Task[] = [];
      const subtasksOut: Subtask[] = [];
      const droppedSubs: Subtask[] = [];
      let taskOrder = Math.max(0, ...live(t.tasks).map((x) => x.order)) + 1;

      for (const op of plan.ops) {
        const f = op.fields;
        const pid = f.projectName ? (projectId.get(norm(f.projectName)) ?? fallback) : fallback;
        const tids = (f.tagNames ?? []).map((n) => tagId.get(norm(n))).filter((x): x is string => !!x);
        let task: Task;
        if (op.kind === 'create') {
          task = {
            ...meta(now),
            projectId: pid,
            name: f.name ?? '',
            note: f.note ?? '',
            priority: f.priority ?? 0,
            estimatedPomodoros: f.estimatedPomodoros ?? 0,
            pomodoroLength: f.pomodoroLength ?? null,
            dueDate: f.dueDate ?? null,
            isToday: f.isToday ?? false,
            reminderAt: f.reminderAt ?? null,
            repeat: f.repeat ?? null,
            tagIds: tids,
            order: taskOrder++,
            completed: f.completed ?? false,
            completedAt: f.completed ? now : null,
            createdAt: now,
          };
        } else {
          const cur = byId.get(op.id);
          if (!cur) continue;
          task = {
            ...cur,
            updatedAt: now,
            dirty: 0,
            ...(f.name !== undefined ? { name: f.name } : {}),
            ...(f.projectName !== undefined ? { projectId: pid } : {}),
            ...(f.tagNames !== undefined ? { tagIds: tids } : {}),
            ...(f.priority !== undefined ? { priority: f.priority } : {}),
            ...(f.dueDate !== undefined ? { dueDate: f.dueDate } : {}),
            ...(f.reminderAt !== undefined ? { reminderAt: f.reminderAt } : {}),
            ...(f.estimatedPomodoros !== undefined ? { estimatedPomodoros: f.estimatedPomodoros } : {}),
            ...(f.pomodoroLength !== undefined ? { pomodoroLength: f.pomodoroLength } : {}),
            ...(f.repeat !== undefined ? { repeat: f.repeat } : {}),
            ...(f.note !== undefined ? { note: f.note } : {}),
            ...(f.isToday !== undefined ? { isToday: f.isToday } : {}),
            ...(f.completed !== undefined ? { completed: f.completed, completedAt: f.completed ? now : null } : {}),
          };
        }
        tasksOut.push(task);
        if (f.subtasks) {
          // The plan's subtask list replaces what the task had.
          for (const old of live(t.subtasks).filter((s) => s.taskId === task.id)) droppedSubs.push(tombstone(old, now));
          let subOrder = 0;
          for (const s of f.subtasks) subtasksOut.push({ ...meta(now), taskId: task.id, name: s.title, completed: !!s.done, order: subOrder++ });
        }
      }

      await writeAll(env, uid, { projects: newProjects, tags: newTags, tasks: tasksOut, subtasks: [...droppedSubs, ...subtasksOut] });
      return {
        applied: true,
        created: plan.created,
        updated: plan.updated,
        newProjects: plan.newProjects,
        newTags: plan.newTags,
        skipped: plan.errors,
        tasks: tasksOut.map((x) => ({ id: x.id, title: x.name, due: x.dueDate })),
      };
    },
  },
  {
    name: 'update_task',
    title: 'Sửa nhiệm vụ',
    description: 'Change one task by id. Only the fields given are touched. Use this to move a task between projects, pin it to Today, change its priority, due date or estimate.',
    inputSchema: obj(
      {
        id: str('Task id'),
        title: str('New title'),
        note: str('Note; empty string clears it'),
        project: str('Move to this project (created if missing)'),
        due: str('YYYY-MM-DD, "today", "tomorrow", or "none" to clear'),
        start: str('HH:MM on the due day, or "none" to clear the reminder'),
        pomodoros: int('Estimated pomodoros', 0, 100),
        priority: enumOf(['none', 'low', 'medium', 'high'], 'Priority'),
        tags: { type: 'array', items: { type: 'string' }, description: 'Replaces the task tags (created if missing)' },
        today: bool('Pin to, or unpin from, the Today list'),
        done: bool('Mark finished or unfinished'),
      },
      ['id'],
    ),
    readOnly: false,
    run: async (a, env, uid) => {
      const id = asString(a.id);
      const t = await loadTables(env, uid);
      const cur = live(t.tasks).find((x) => x.id === id);
      if (!cur) return fail('task not found');
      // Reuse the plan's own parsing and validation for dates, times and priority.
      const patch: Record<string, unknown> = { id };
      if (a.title !== undefined) patch.title = a.title;
      if (a.note !== undefined) patch.note = a.note;
      if (a.project !== undefined) patch.project = a.project;
      if (a.due !== undefined) patch.due = a.due === 'none' ? null : a.due;
      if (a.start !== undefined) patch.start = a.start === 'none' ? null : a.start;
      if (a.pomodoros !== undefined) patch.pomodoros = a.pomodoros;
      if (a.priority !== undefined) patch.priority = a.priority;
      if (a.tags !== undefined) patch.tags = a.tags;
      if (a.today !== undefined) patch.today = a.today;
      if (a.done !== undefined) patch.done = a.done;
      const plan = planFor([patch], t);
      if (plan.errors.length) return { error: plan.errors.join('; ') };
      const res = (await taskTools[0].run({ tasks: [patch] }, env, uid)) as { updated?: number };
      return { ok: (res.updated ?? 0) > 0, id, title: asString(a.title) || cur.name };
    },
  },
  {
    name: 'complete_task',
    title: 'Hoàn thành nhiệm vụ',
    description: 'Mark one task finished. A repeating task also gets its next occurrence.',
    inputSchema: obj({ id: str('Task id') }, ['id']),
    readOnly: false,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const task = live(t.tasks).find((x) => x.id === a.id);
      if (!task) return fail('task not found');
      if (task.completed) return { ok: true, title: task.name, already: true };
      const now = Date.now();
      const out: Task[] = [stamp({ ...task, completed: true, completedAt: now }, now)];
      const subs: Subtask[] = [];
      if (task.repeat) {
        const due = nextOccurrence(task.repeat, task.dueDate ?? today());
        const next: Task = { ...task, ...meta(now), dueDate: due, isToday: false, completed: false, completedAt: null, createdAt: now, reminderAt: null };
        out.push(next);
        for (const s of live(t.subtasks).filter((s) => s.taskId === task.id)) subs.push({ ...s, ...meta(now), taskId: next.id, completed: false });
      }
      await writeAll(env, uid, { tasks: out, subtasks: subs });
      return { ok: true, title: task.name, nextOccurrence: out[1]?.dueDate ?? null };
    },
  },
  {
    name: 'reopen_task',
    title: 'Mở lại nhiệm vụ',
    description: 'Mark a finished task unfinished again, by its id.',
    inputSchema: obj({ id: str('Task id') }, ['id']),
    readOnly: false,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const task = live(t.tasks).find((x) => x.id === a.id);
      if (!task) return fail('task not found');
      await writeAll(env, uid, { tasks: [stamp({ ...task, completed: false, completedAt: null })] });
      return { ok: true, title: task.name };
    },
  },
  {
    name: 'delete_tasks',
    title: 'Xoá nhiệm vụ',
    description: 'Delete tasks by id, with their subtasks and focus records. For a repeating task, mode "current" deletes this occurrence and creates the next one; "series" (the default) ends the series.',
    inputSchema: obj(
      {
        ids: { type: 'array', items: { type: 'string' }, description: 'Task ids', maxItems: MAX_TASKS_PER_CALL },
        mode: enumOf(['series', 'current'], 'How to treat a repeating task'),
      },
      ['ids'],
    ),
    readOnly: false,
    destructive: true,
    run: async (a, env, uid) => {
      const ids = (Array.isArray(a.ids) ? a.ids : []).map(asString).filter(Boolean);
      if (!ids.length) return fail('ids is empty');
      const t = await loadTables(env, uid);
      const found = live(t.tasks).filter((x) => ids.includes(x.id));
      if (!found.length) return fail('no such task');
      const now = Date.now();
      const spawned: Task[] = [];
      if (a.mode === 'current') {
        for (const task of found) {
          if (!task.repeat || task.completed) continue;
          spawned.push({ ...task, ...meta(now), dueDate: nextOccurrence(task.repeat, task.dueDate ?? today()), isToday: false, createdAt: now, reminderAt: null });
        }
      }
      const dead = cascadeTasks(t, found.map((x) => x.id), now);  // one trash entry for the lot
      await writeAll(env, uid, { tasks: [...dead.tasks, ...spawned], subtasks: dead.subtasks, pomodoros: dead.pomodoros });
      return { ok: true, deleted: found.map((x) => x.name), nextOccurrences: spawned.map((x) => x.dueDate) };
    },
  },
  {
    name: 'manage_subtask',
    title: 'Nhiệm vụ con',
    description: 'Add, rename, tick, untick or delete one subtask of a task. Subtask ids come from list_tasks.',
    inputSchema: obj(
      {
        action: enumOf(['add', 'rename', 'toggle', 'delete'], 'What to do'),
        taskId: str('Task id; required for "add"'),
        id: str('Subtask id; required for rename, toggle and delete'),
        title: str('Title, for "add" and "rename"'),
        done: bool('For "toggle": true to tick, false to untick'),
      },
      ['action'],
    ),
    readOnly: false,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const action = asString(a.action);
      if (action === 'add') {
        const task = live(t.tasks).find((x) => x.id === a.taskId);
        if (!task) return fail('task not found');
        const title = asString(a.title);
        if (!title) return fail('title is required');
        const siblings = live(t.subtasks).filter((s) => s.taskId === task.id);
        const sub: Subtask = { ...meta(), taskId: task.id, name: title, completed: false, order: Math.max(0, ...siblings.map((s) => s.order)) + 1 };
        await writeAll(env, uid, { subtasks: [sub] });
        return { ok: true, id: sub.id, title };
      }
      const sub = live(t.subtasks).find((s) => s.id === a.id);
      if (!sub) return fail('subtask not found');
      if (action === 'delete') {
        await writeAll(env, uid, { subtasks: [tombstone(sub)] });
        return { ok: true, deleted: sub.name };
      }
      if (action === 'rename') {
        const title = asString(a.title);
        if (!title) return fail('title is required');
        await writeAll(env, uid, { subtasks: [stamp({ ...sub, name: title })] });
        return { ok: true, title };
      }
      const done = a.done === undefined ? !sub.completed : !!a.done;
      await writeAll(env, uid, { subtasks: [stamp({ ...sub, completed: done })] });
      return { ok: true, title: sub.name, done };
    },
  },
];

// ---------------------------------------------------------------- structure

const structureTools: ToolDef[] = [
  {
    name: 'list_structure',
    title: 'Xem dự án và thư mục',
    description: 'Projects (with their folder and how many open tasks each holds), folders, and tags — with the ids the editing tools need.',
    inputSchema: obj({ includeHidden: bool('Include projects marked finished (default false)') }),
    readOnly: true,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const open = live(t.tasks).filter((x) => !x.completed);
      const folders = live(t.folders);
      return {
        projects: live(t.projects)
          .filter((p) => (a.includeHidden ? true : !p.hidden))
          .sort((x, y) => x.order - y.order)
          .map((p) => ({
            id: p.id,
            name: projectName(p),
            color: p.color,
            folder: folders.find((f) => f.id === p.folderId)?.name ?? null,
            folderPath: (() => {
              const f = folders.find((x) => x.id === p.folderId);
              return f ? folderPath(t, f) : null;
            })(),
            isDefault: p.isDefault,
            hidden: p.hidden,
            openTasks: open.filter((x) => x.projectId === p.id).length,
          })),
        folders: folders
          .sort((x, y) => x.order - y.order)
          .map((f) => ({ id: f.id, name: f.name, parent: folders.find((p) => p.id === f.parentId)?.name ?? null, path: folderPath(t, f) })),
        tags: live(t.tags).map((x) => ({ id: x.id, name: x.name, color: x.color, tasks: open.filter((o) => o.tagIds.includes(x.id)).length })),
      };
    },
  },
  {
    name: 'manage_project',
    title: 'Quản lý dự án',
    description:
      'Create, rename, recolour, move into a folder, mark finished (hidden from the sidebar), restore, or delete a project. Deleting takes its tasks with it, and the last remaining project cannot be deleted.',
    inputSchema: obj(
      {
        action: enumOf(['create', 'rename', 'recolor', 'move', 'hide', 'show', 'delete'], 'What to do'),
        name: str('Project name: the new name for "create" and "rename", otherwise which project to act on'),
        id: str('Project id, instead of name'),
        newName: str('New name, for "rename"'),
        color: str('Hex colour like #f05b4b, for "create" and "recolor"'),
        folder: str('Folder name for "move" and "create"; "none" takes it out of its folder'),
      },
      ['action'],
    ),
    readOnly: false,
    destructive: true,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const action = asString(a.action);
      const projects = live(t.projects);
      const pick = () => (a.id ? projects.find((p) => p.id === a.id) : findProject(t, asString(a.name)));

      const folderFor = (v: unknown): { id: string | null; created?: Folder } | null => {
        const name = asString(v);
        if (!name || name === 'none') return { id: null };
        const found = findFolder(t, name);
        if (found) return { id: found.id };
        const f: Folder = { ...meta(), name, order: Math.max(0, ...live(t.folders).map((x) => x.order)) + 1, collapsed: false };
        return { id: f.id, created: f };
      };

      if (action === 'create') {
        const name = asString(a.name);
        if (!name) return fail('name is required');
        if (findProject(t, name)) return fail('a project with that name already exists');
        const folder = a.folder === undefined ? { id: null } : folderFor(a.folder);
        const p: Project = { ...meta(), name, color: pickColour(a.color, projects.length), order: Math.max(0, ...projects.map((x) => x.order)) + 1, folderId: folder?.id ?? null, hidden: false, isDefault: false };
        await writeAll(env, uid, { folders: folder?.created ? [folder.created] : [], projects: [p] });
        return { ok: true, id: p.id, name };
      }

      const p = pick();
      if (!p) return fail('project not found');

      if (action === 'delete') {
        if (projects.length <= 1) return fail('this is the only project; the app always keeps one');
        const now = Date.now();
        const group = uuid();
        const dead = cascadeTasks(t, live(t.tasks).filter((x) => x.projectId === p.id).map((x) => x.id), now, group);
        const out: Project[] = [tombstone(p, now, group)];
        if (p.isDefault) {
          // The inbox must keep existing: hand the role to the next project.
          const next = projects.filter((x) => x.id !== p.id).sort((x, y) => x.order - y.order)[0];
          if (next) out.push(stamp({ ...next, isDefault: true }, now));
        }
        await writeAll(env, uid, { projects: out, tasks: dead.tasks, subtasks: dead.subtasks, pomodoros: dead.pomodoros });
        return { ok: true, deleted: projectName(p), tasksDeleted: dead.tasks.length };
      }

      let next: Project = { ...p };
      if (action === 'rename') {
        const newName = asString(a.newName) || asString(a.name);
        if (!newName) return fail('newName is required');
        next = { ...next, name: newName };
      } else if (action === 'recolor') {
        next = { ...next, color: pickColour(a.color, projects.length) };
      } else if (action === 'move') {
        const folder = folderFor(a.folder);
        next = { ...next, folderId: folder?.id ?? null };
        await writeAll(env, uid, { folders: folder?.created ? [folder.created] : [] });
      } else if (action === 'hide' || action === 'show') {
        next = { ...next, hidden: action === 'hide' };
      }
      await writeAll(env, uid, { projects: [stamp(next)] });
      return { ok: true, id: next.id, name: projectName(next) };
    },
  },
  {
    name: 'manage_folder',
    title: 'Quản lý thư mục',
    description:
      'Create, rename, move or delete a folder. A folder can sit inside another one. Deleting takes everything inside with it — nested folders, their projects and those projects’ tasks — all to the trash, where one restore brings the branch back.',
    inputSchema: obj(
      {
        action: enumOf(['create', 'rename', 'move', 'delete'], 'What to do'),
        name: str('Folder name'),
        newName: str('New name, for "rename"'),
        parent: str('Name of the folder it goes inside, for "create" and "move". Empty string moves it to the top level.'),
      },
      ['action', 'name'],
    ),
    readOnly: false,
    destructive: true,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const action = asString(a.action);
      const name = asString(a.name);
      if (!name) return fail('name is required');
      const found = findFolder(t, name);
      /** Resolve the `parent` argument: undefined means "leave it alone", '' means the top level. */
      const parentOf = (): { id: string | null } | { error: string } => {
        if (a.parent === undefined) return { id: null };
        const pn = asString(a.parent);
        if (!pn) return { id: null };
        const p = findFolder(t, pn);
        return p ? { id: p.id } : { error: `no folder named "${pn}"` };
      };

      if (action === 'create') {
        if (found) return fail('a folder with that name already exists');
        const parent = parentOf();
        if ('error' in parent) return fail(parent.error);
        const siblings = live(t.folders).filter((x) => (x.parentId ?? null) === parent.id);
        const f: Folder = { ...meta(), name, order: Math.max(0, ...siblings.map((x) => x.order)) + 1, collapsed: false, parentId: parent.id };
        await writeAll(env, uid, { folders: [f] });
        return { ok: true, id: f.id, name, parent: parent.id ? live(t.folders).find((x) => x.id === parent.id)?.name ?? null : null };
      }

      if (!found) return fail('folder not found');

      if (action === 'rename') {
        const newName = asString(a.newName);
        if (!newName) return fail('newName is required');
        await writeAll(env, uid, { folders: [stamp({ ...found, name: newName })] });
        return { ok: true, name: newName };
      }

      if (action === 'move') {
        const parent = parentOf();
        if ('error' in parent) return fail(parent.error);
        // A folder cannot end up inside itself.
        if (parent.id && folderTree(t, found.id).includes(parent.id)) return fail('a folder cannot move inside itself or one of its own subfolders');
        const moved = stamp({ ...found, parentId: parent.id });
        await writeAll(env, uid, { folders: [moved] });
        return { ok: true, name: found.name, parent: parent.id ? live(t.folders).find((x) => x.id === parent.id)?.name ?? null : null };
      }

      // Delete: the folder, its subfolders, their projects, and those projects' tasks.
      const now = Date.now();
      const ids = folderTree(t, found.id);
      const projects = live(t.projects).filter((p) => p.folderId && ids.includes(p.folderId));
      if (projects.length && live(t.projects).length <= projects.length) return fail('that would delete every project; the app always keeps one');
      const group = uuid();
      const dead = cascadeTasks(t, live(t.tasks).filter((x) => projects.some((p) => p.id === x.projectId)).map((x) => x.id), now, group);
      const out: Project[] = projects.map((p) => tombstone(p, now, group));
      if (projects.some((p) => p.isDefault)) {
        // The inbox must keep existing: hand the role to a surviving project.
        const next = live(t.projects).filter((p) => !projects.some((x) => x.id === p.id)).sort((x, y) => x.order - y.order)[0];
        if (next) out.push(stamp({ ...next, isDefault: true }, now));
      }
      const folders = live(t.folders).filter((f) => ids.includes(f.id)).map((f) => tombstone(f, now, group));
      await writeAll(env, uid, { tasks: dead.tasks, subtasks: dead.subtasks, pomodoros: dead.pomodoros, projects: out, folders });
      return {
        ok: true,
        deleted: found.name,
        foldersDeleted: folders.length,
        projectsDeleted: projects.length,
        tasksDeleted: dead.tasks.length,
        trash: `Everything above is in the trash for ${TRASH_DAYS} days; restore it with restore_trash.`,
      };
    },
  },
  {
    name: 'manage_tag',
    title: 'Quản lý nhãn',
    description: 'Create, rename, recolour or delete a tag. Deleting a tag removes it from every task but keeps the tasks.',
    inputSchema: obj(
      { action: enumOf(['create', 'rename', 'recolor', 'delete'], 'What to do'), name: str('Tag name'), newName: str('New name, for "rename"'), color: str('Hex colour like #3d9df3') },
      ['action', 'name'],
    ),
    readOnly: false,
    destructive: true,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const action = asString(a.action);
      const name = asString(a.name);
      if (!name) return fail('name is required');
      const found = findTag(t, name);
      if (action === 'create') {
        if (found) return fail('a tag with that name already exists');
        const x: Tag = { ...meta(), name, color: pickColour(a.color, live(t.tags).length + 3), order: live(t.tags).length };
        await writeAll(env, uid, { tags: [x] });
        return { ok: true, id: x.id, name };
      }
      if (!found) return fail('tag not found');
      if (action === 'delete') {
        const now = Date.now();
        const cleaned = live(t.tasks).filter((x) => x.tagIds.includes(found.id)).map((x) => stamp({ ...x, tagIds: x.tagIds.filter((id) => id !== found.id) }, now));
        await writeAll(env, uid, { tasks: cleaned, tags: [tombstone(found, now)] });
        return { ok: true, deleted: found.name, tasksUpdated: cleaned.length };
      }
      const next: Tag = action === 'rename' ? { ...found, name: asString(a.newName) || found.name } : { ...found, color: pickColour(a.color, live(t.tags).length) };
      if (action === 'rename' && !asString(a.newName)) return fail('newName is required');
      await writeAll(env, uid, { tags: [stamp(next)] });
      return { ok: true, name: next.name };
    },
  },
  {
    name: 'reorder',
    title: 'Sắp xếp lại',
    description: 'Put projects, folders or tags in a given order, by name, first to last. Anything left out keeps its place after them.',
    inputSchema: obj({ what: enumOf(['projects', 'folders', 'tags'], 'What to reorder'), names: { type: 'array', items: { type: 'string' }, description: 'Names in the order you want' } }, ['what', 'names']),
    readOnly: false,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const what = asString(a.what) as 'projects' | 'folders' | 'tags';
      const names = (Array.isArray(a.names) ? a.names : []).map(asString).filter(Boolean);
      if (!names.length) return fail('names is empty');
      const pool = what === 'projects' ? live(t.projects) : what === 'folders' ? live(t.folders) : live(t.tags);
      const label = (r: Project | Folder | Tag) => ('isDefault' in r ? projectName(r as Project) : (r as Folder | Tag).name);
      const ordered = names.map((n) => pool.find((r) => norm(label(r)) === norm(n))).filter(Boolean) as (Project | Folder | Tag)[];
      if (!ordered.length) return fail('none of those names exist');
      const rest = pool.filter((r) => !ordered.includes(r));
      const now = Date.now();
      const out = [...ordered, ...rest].map((r, i) => stamp({ ...r, order: i }, now));
      await writeAll(env, uid, { [what]: out });
      return { ok: true, order: out.map(label) };
    },
  },
];

// ---------------------------------------------------------------- settings

/** Settings an assistant may change, with how to validate each one. */
const EDITABLE: Record<string, (v: unknown) => unknown | undefined> = {
  pomodoroLength: (v) => clampInt(v, 1, 180),
  shortBreakLength: (v) => clampInt(v, 1, 60),
  longBreakLength: (v) => clampInt(v, 1, 90),
  longBreakAfter: (v) => clampInt(v, 1, 12),
  dailyGoalHours: (v) => clampNum(v, 0, 24),
  autoStartPomodoro: asBool,
  autoStartBreak: asBool,
  disableBreak: asBool,
  newTaskOnTop: asBool,
  showCompleted: asBool,
  showCompletedInToday: asBool,
  playCompleteSound: asBool,
  featureRanking: asBool,
  featurePet: asBool,
  featureGroup: asBool,
  defaultDue: (v) => oneOf(v, ['none', 'today', 'tomorrow']),
  sortMode: (v) => oneOf(v, ['project', 'priority', 'deadline', 'custom']),
  timerMode: (v) => oneOf(v, ['countdown', 'stopwatch']),
  darkMode: (v) => oneOf(v, ['light', 'dark', 'auto']),
  strictMode: (v) => oneOf(v, ['off', 'flip', 'noexit']),
  petDifficulty: (v) => oneOf(v, ['easy', 'normal', 'harsh']),
};

function clampInt(v: unknown, lo: number, hi: number) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= lo && n <= hi ? n : undefined;
}
function clampNum(v: unknown, lo: number, hi: number) {
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 100) / 100 : undefined;
}
function asBool(v: unknown) {
  return typeof v === 'boolean' ? v : undefined;
}
function oneOf(v: unknown, values: string[]) {
  return typeof v === 'string' && values.includes(v) ? v : undefined;
}

const settingsTools: ToolDef[] = [
  {
    name: 'update_settings',
    title: 'Đổi cài đặt',
    description:
      'Change the account settings: timer lengths, the daily focus goal, what new tasks default to, sorting, strict mode, which features are on. Device-only settings (the Windows taskbar, startup, sounds) are not changeable here. Send only the settings you want changed.',
    inputSchema: obj({
      pomodoroLength: int('Minutes in one pomodoro', 1, 180),
      shortBreakLength: int('Minutes in a short break', 1, 60),
      longBreakLength: int('Minutes in a long break', 1, 90),
      longBreakAfter: int('Pomodoros before a long break', 1, 12),
      dailyGoalHours: { type: 'number', description: 'Daily focus goal in hours', minimum: 0, maximum: 24 },
      autoStartPomodoro: bool('Start the next pomodoro automatically'),
      autoStartBreak: bool('Start breaks automatically'),
      disableBreak: bool('Skip breaks entirely'),
      newTaskOnTop: bool('Put new tasks at the top of the list'),
      showCompleted: bool('Show finished tasks in lists'),
      showCompletedInToday: bool('Keep tasks finished today in the Today list'),
      playCompleteSound: bool('Play a sound when a task is finished'),
      defaultDue: enumOf(['none', 'today', 'tomorrow'], 'Due date given to new tasks'),
      sortMode: enumOf(['project', 'priority', 'deadline', 'custom'], 'How lists are sorted'),
      timerMode: enumOf(['countdown', 'stopwatch'], 'Timer style'),
      darkMode: enumOf(['light', 'dark', 'auto'], 'Appearance'),
      strictMode: enumOf(['off', 'flip', 'noexit'], 'Strict focus mode'),
      petDifficulty: enumOf(['easy', 'normal', 'harsh'], 'How demanding raising a pet is'),
      featureRanking: bool('Show the focus ranking'),
      featurePet: bool('Show the virtual pet'),
      featureGroup: bool('Show study groups'),
    }),
    readOnly: false,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const cur = t.settings.find((s) => s.id === SETTINGS_ID) ?? t.settings[0];
      if (!cur) return fail('settings not synced yet — open the app once on any device');
      const changes: Record<string, unknown> = {};
      const rejected: string[] = [];
      for (const [k, v] of Object.entries(a)) {
        const check = EDITABLE[k];
        if (!check) {
          rejected.push(`${k}: not changeable from here`);
          continue;
        }
        const ok = check(v);
        if (ok === undefined) rejected.push(`${k}: ${JSON.stringify(v)} is out of range`);
        else changes[k] = ok;
      }
      if (!Object.keys(changes).length) return { applied: false, rejected };
      await writeAll(env, uid, { settings: [stamp({ ...cur, ...changes } as Settings)] });
      return { applied: true, changed: changes, rejected };
    },
  },
];


/** The trash: what was deleted lately, putting it back, and clearing it out. */
const trashTools: ToolDef[] = [
  {
    name: 'list_trash',
    title: 'Xem thùng rác',
    description: `Everything deleted in the last ${TRASH_DAYS} days, one entry per deletion — a folder deleted with its projects and tasks is one entry. Use the entry id with restore_trash.`,
    inputSchema: obj({}),
    readOnly: true,
    run: async (_a, env, uid) => {
      const t = await loadTables(env, uid);
      const entries = trashEntries(tablesForTrash(t));
      return {
        days: TRASH_DAYS,
        entries: entries.map((e) => ({
          id: e.group,
          name: e.head.name || e.head.entity,
          kind: e.head.entity,
          deletedAt: new Date(e.at).toISOString(),
          contains: e.counts,
        })),
      };
    },
  },
  {
    name: 'restore_trash',
    title: 'Khôi phục',
    description: 'Put one trash entry back, with everything that was deleted alongside it. The id comes from list_trash.',
    inputSchema: obj({ id: str('Trash entry id from list_trash') }, ['id']),
    readOnly: false,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const entry = trashEntries(tablesForTrash(t)).find((e) => e.group === asString(a.id));
      if (!entry) return fail('no such trash entry');
      await writeAll(env, uid, pickRecords(t, byEntity(entry), untomb));
      return { ok: true, restored: entry.head.name || entry.head.entity, counts: entry.counts };
    },
  },
  {
    name: 'empty_trash',
    title: 'Dọn thùng rác',
    description: 'Give up on recovering what is in the trash. The records stay deleted on every device; they simply stop being restorable. Ask the user first.',
    inputSchema: obj({ id: str('One entry to clear, from list_trash. Leave it out to clear the lot.') }),
    readOnly: false,
    destructive: true,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const id = asString(a.id);
      const entries = trashEntries(tablesForTrash(t)).filter((e) => !id || e.group === id);
      if (!entries.length) return fail(id ? 'no such trash entry' : 'the trash is already empty');
      for (const e of entries) await writeAll(env, uid, pickRecords(t, byEntity(e), purge));
      return { ok: true, cleared: entries.length };
    },
  },
];

const tablesForTrash = (t: Tables) => ({ folders: t.folders, projects: t.projects, tasks: t.tasks, subtasks: t.subtasks, tags: t.tags, pomodoros: t.pomodoros });

/** The records an entry names, run through `f` (restore or purge). */
function pickRecords(t: Tables, ids: Partial<Record<string, string[]>>, f: (r: Synced, now?: number) => Synced): Partial<Record<Entity, Synced[]>> {
  const now = Date.now();
  const out: Partial<Record<Entity, Synced[]>> = {};
  for (const [entity, list] of Object.entries(ids)) {
    const rows = (t as unknown as Record<string, Synced[]>)[entity];
    if (!rows || !list) continue;
    out[entity as Entity] = rows.filter((r) => list.includes(r.id)).map((r) => f(r, now));
  }
  return out;
}

export const TOOLS: ToolDef[] = [...readTools, ...taskTools, ...structureTools, ...trashTools, ...settingsTools];
export const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));
export const EDITABLE_SETTINGS = Object.keys(EDITABLE);
