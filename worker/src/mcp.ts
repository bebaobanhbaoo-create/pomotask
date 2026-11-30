/**
 * MCP server: lets an AI assistant (Claude, or any MCP client) read this
 * account's tasks and plan work into it, using the subscription the user
 * already pays for instead of a metered API key.
 *
 * Transport: Streamable HTTP, stateless — one POST per JSON-RPC message, a
 * plain JSON response, no session id. Spec: 2025-11-25.
 *
 * Everything an assistant writes goes through the same validation the app's
 * JSON import uses, so a bad plan is rejected rather than half-applied.
 */
import { buildExport, planImport, tzShift, type TaskFields, type XDoc } from '../../client/src/core/exchange';
import type { DayKey, Folder, Pomodoro, Project, Settings, Subtask, Tag, Task } from '../../client/src/core/types';
import { b64url, randomBytes, sha256Hex, uuid } from './crypto';
import type { Env } from './app';

export const PROTOCOL_VERSION = '2025-11-25';
const SERVER_NAME = 'pomotask';
const SERVER_VERSION = '1.0.0';
/** Tasks a single call may create, so a runaway plan cannot flood the account. */
const MAX_TASKS_PER_CALL = 60;
/**
 * The account's wall clock. The worker runs in UTC, so without this a plan
 * saying "today" or "09:00" would land on the wrong day and seven hours late.
 */
const TZ_OFFSET_MINUTES = 7 * 60;
const TZ_NAME = 'Asia/Ho_Chi_Minh';
/** Now, as the account's calendar sees it. */
const localNow = () => Date.now() + tzShift(TZ_OFFSET_MINUTES);

// ---------------------------------------------------------------- storage

const q = (env: Env, sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args);
const one = <T>(env: Env, sql: string, ...args: unknown[]) => q(env, sql, ...args).first<T>();
const all = async <T>(env: Env, sql: string, ...args: unknown[]) => (await q(env, sql, ...args).all<T>()).results;

export interface Tables {
  folders: Folder[];
  projects: Project[];
  tags: Tag[];
  tasks: Task[];
  subtasks: Subtask[];
  pomodoros: Pomodoro[];
  settings: Settings[];
}

const EMPTY: Tables = { folders: [], projects: [], tags: [], tasks: [], subtasks: [], pomodoros: [], settings: [] };

async function loadTables(env: Env, uid: string): Promise<Tables> {
  const rows = await all<{ entity: string; data: string }>(env, 'SELECT entity, data FROM records WHERE user_id = ?', uid);
  const out: Tables = { ...EMPTY, folders: [], projects: [], tags: [], tasks: [], subtasks: [], pomodoros: [], settings: [] };
  for (const r of rows) {
    const list = (out as unknown as Record<string, unknown[]>)[r.entity];
    if (list) list.push(JSON.parse(r.data));
  }
  return out;
}

/** Write records the way /sync does, so the apps pick them up on their next sync. */
/** Anything with the sync envelope: every entity the apps exchange. */
type Synced = Folder | Project | Tag | Task | Subtask | Pomodoro | Settings;

async function writeRecords(env: Env, uid: string, entity: keyof Tables, records: Synced[]) {
  if (!records.length) return;
  const writes = [];
  for (const r of records) {
    writes.push(q(env, 'UPDATE users SET seq = seq + 1 WHERE id = ?', uid));
    writes.push(
      q(
        env,
        `INSERT INTO records (user_id, entity, id, updated_at, seq, data) VALUES (?, ?, ?, ?, (SELECT seq FROM users WHERE id = ?), ?)
         ON CONFLICT(user_id, entity, id) DO UPDATE SET updated_at = excluded.updated_at, seq = excluded.seq, data = excluded.data`,
        uid,
        entity,
        r.id,
        r.updatedAt,
        uid,
        JSON.stringify(r),
      ),
    );
  }
  await env.DB.batch(writes);
}

// ---------------------------------------------------------------- connector keys

/** Mint a key for this account. The plain key is returned once and never stored. */
export async function createConnectorToken(env: Env, uid: string, name: string): Promise<string> {
  const token = 'pmt_' + b64url(randomBytes(24));
  await q(env, 'INSERT INTO connector_tokens (token_hash, user_id, name, created_at) VALUES (?, ?, ?, ?)', await sha256Hex(token), uid, name.slice(0, 40), Date.now()).run();
  return token;
}

export async function listConnectorTokens(env: Env, uid: string) {
  return all<{ token_hash: string; name: string; created_at: number; last_used_at: number | null }>(
    env,
    'SELECT token_hash, name, created_at, last_used_at FROM connector_tokens WHERE user_id = ? ORDER BY created_at DESC',
    uid,
  );
}

export async function revokeConnectorToken(env: Env, uid: string, hash: string) {
  await q(env, 'DELETE FROM connector_tokens WHERE user_id = ? AND token_hash = ?', uid, hash).run();
}

async function userForToken(env: Env, token: string): Promise<string | null> {
  const row = await one<{ user_id: string; token_hash: string }>(env, 'SELECT user_id, token_hash FROM connector_tokens WHERE token_hash = ?', await sha256Hex(token));
  if (!row) return null;
  await q(env, 'UPDATE connector_tokens SET last_used_at = ? WHERE token_hash = ?', Date.now(), row.token_hash).run();
  return row.user_id;
}

// ---------------------------------------------------------------- tools

interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
  run: (args: Record<string, unknown>, env: Env, uid: string) => Promise<unknown>;
}

const str = (d: string) => ({ type: 'string', description: d });
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });

const live = <T extends { deleted: boolean }>(xs: T[]) => xs.filter((x) => !x.deleted);
const DEFAULT_PROJECT = 'Nhiệm vụ';
const projectName = (p: Project) => (p.isDefault && !p.name ? DEFAULT_PROJECT : p.name);
const dayKey = (ms: number) => {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function exportDoc(t: Tables): XDoc {
  return buildExport({
    projects: t.projects,
    folders: t.folders,
    tags: t.tags,
    tasks: t.tasks,
    subtasks: t.subtasks,
    pomodoros: t.pomodoros,
    settings: (t.settings[0] ?? {}) as Settings,
    defaultProjectName: DEFAULT_PROJECT,
    tzOffsetMinutes: TZ_OFFSET_MINUTES,
  });
}

/** A task record with every field the apps expect. */
function newTask(fields: TaskFields, projectId: string, tagIds: string[], order: number, now: number): Task {
  return {
    id: uuid(),
    updatedAt: now,
    deleted: false,
    dirty: 0,
    projectId,
    name: fields.name,
    note: fields.note ?? '',
    priority: fields.priority ?? 0,
    estimatedPomodoros: fields.estimatedPomodoros ?? 0,
    pomodoroLength: fields.pomodoroLength ?? null,
    dueDate: fields.dueDate ?? null,
    isToday: fields.isToday ?? false,
    reminderAt: fields.reminderAt ?? null,
    repeat: fields.repeat ?? null,
    tagIds,
    order,
    completed: fields.completed ?? false,
    completedAt: fields.completed ? now : null,
    createdAt: now,
  };
}

const TOOLS: ToolDef[] = [
  {
    name: 'get_context',
    title: 'Xem ngữ cảnh',
    description:
      "The user's current workload: open tasks, what is overdue or due today, their projects and tags, focus statistics and timer settings. Call this before planning so the plan fits what they already have.",
    inputSchema: obj({}),
    readOnly: true,
    run: async (_a, env, uid) => {
      const t = await loadTables(env, uid);
      const doc = exportDoc(t);
      return {
        today: dayKey(localNow()),
        timezone: TZ_NAME,
        settings: doc.settings,
        summary: doc.summary,
        projects: doc.projects,
        tags: doc.tags,
        openTasks: doc.tasks.filter((x) => !x.done).slice(0, 60),
      };
    },
  },
  {
    name: 'list_tasks',
    title: 'Liệt kê nhiệm vụ',
    description: 'List tasks, optionally filtered by project name, due date (YYYY-MM-DD) or completion. Returns at most 100.',
    inputSchema: obj({
      project: str('Project name; omit for all projects'),
      due: str('Only tasks due on this day, YYYY-MM-DD'),
      includeCompleted: { type: 'boolean', description: 'Include finished tasks (default false)' },
      limit: { type: 'integer', minimum: 1, maximum: 100 },
    }),
    readOnly: true,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const doc = exportDoc(t);
      const project = typeof a.project === 'string' ? a.project.trim().toLowerCase() : null;
      const due = typeof a.due === 'string' ? a.due : null;
      const limit = Math.min(100, Math.max(1, Number(a.limit) || 50));
      const out = doc.tasks
        .filter((x) => (a.includeCompleted ? true : !x.done))
        .filter((x) => (project ? (x.project ?? '').toLowerCase() === project : true))
        .filter((x) => (due ? x.due === due : true))
        .slice(0, limit);
      return { count: out.length, tasks: out };
    },
  },
  {
    name: 'list_projects',
    title: 'Liệt kê dự án',
    description: 'The projects and tags this account has, with how many open tasks each project holds.',
    inputSchema: obj({}),
    readOnly: true,
    run: async (_a, env, uid) => {
      const t = await loadTables(env, uid);
      const tasks = live(t.tasks).filter((x) => !x.completed);
      return {
        projects: live(t.projects).map((p) => ({ name: projectName(p), openTasks: tasks.filter((x) => x.projectId === p.id).length })),
        tags: live(t.tags).map((x) => x.name),
      };
    },
  },
  {
    name: 'create_tasks',
    title: 'Tạo nhiệm vụ',
    description:
      'Add or update tasks from a plan, in the Pomotask JSON format. Projects and tags named here are created when missing. To change an existing task, include its "id" (from list_tasks or get_context) and only the fields you want changed. Without an id, a task matching an open one by title + project + due date is updated rather than duplicated, so re-sending a plan is safe.',
    inputSchema: obj(
      {
        tasks: {
          type: 'array',
          description: 'The plan. Each item: title (required), project, due (YYYY-MM-DD | today | tomorrow), start (HH:MM), pomodoros, priority (none|low|medium|high), tags, note, subtasks, repeat.',
          items: { type: 'object' },
          maxItems: MAX_TASKS_PER_CALL,
        },
      },
      ['tasks'],
    ),
    readOnly: false,
    run: async (a, env, uid) => {
      const items = Array.isArray(a.tasks) ? a.tasks : [];
      if (!items.length) return { error: 'tasks is empty' };
      if (items.length > MAX_TASKS_PER_CALL) return { error: `at most ${MAX_TASKS_PER_CALL} tasks per call` };
      const t = await loadTables(env, uid);
      const plan = planImport({ tasks: items }, { tasks: t.tasks, projects: t.projects, tags: t.tags, defaultProjectName: DEFAULT_PROJECT, tzOffsetMinutes: TZ_OFFSET_MINUTES });
      if (!plan.ops.length) return { applied: false, created: 0, updated: 0, newProjects: [], newTags: [], skipped: plan.errors, tasks: [] };

      const now = Date.now();
      const projects = live(t.projects);
      const tags = live(t.tags);
      const norm = (s: string) => s.trim().toLowerCase();
      const projectId = new Map(projects.map((p) => [norm(projectName(p)), p.id]));
      const tagId = new Map(tags.map((x) => [norm(x.name), x.id]));
      const newProjects: Project[] = [];
      const newTags: Tag[] = [];
      let order = Math.max(0, ...projects.map((p) => p.order)) + 1;
      for (const name of plan.newProjects) {
        if (projectId.has(norm(name))) continue;
        const p: Project = { id: uuid(), updatedAt: now, deleted: false, dirty: 0, name, color: '#f05b4b', order: order++, folderId: null, hidden: false, isDefault: false };
        projectId.set(norm(name), p.id);
        newProjects.push(p);
      }
      let tagOrder = Math.max(0, ...tags.map((x) => x.order)) + 1;
      for (const name of plan.newTags) {
        if (tagId.has(norm(name))) continue;
        const x: Tag = { id: uuid(), updatedAt: now, deleted: false, dirty: 0, name, color: '#3d9df3', order: tagOrder++ };
        tagId.set(norm(name), x.id);
        newTags.push(x);
      }

      const fallbackProject = projects.find((p) => p.isDefault)?.id ?? projects[0]?.id ?? newProjects[0]?.id;
      if (!fallbackProject) return { error: 'no project to put tasks in' };
      const byId = new Map(t.tasks.map((x) => [x.id, x]));
      const tasksOut: Task[] = [];
      const subtasksOut: Subtask[] = [];
      let taskOrder = Math.max(0, ...live(t.tasks).map((x) => x.order)) + 1;

      for (const op of plan.ops) {
        const f = op.fields;
        const pid = f.projectName ? (projectId.get(norm(f.projectName)) ?? fallbackProject) : fallbackProject;
        const tids = (f.tagNames ?? []).map((n) => tagId.get(norm(n))).filter((x): x is string => !!x);
        let task: Task;
        if (op.kind === 'create') {
          task = newTask(op.fields, pid, tids, taskOrder++, now);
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
            ...(f.dueDate !== undefined ? { dueDate: f.dueDate as DayKey | null } : {}),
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
        let subOrder = 0;
        for (const s of f.subtasks ?? []) {
          subtasksOut.push({ id: uuid(), updatedAt: now, deleted: false, dirty: 0, taskId: task.id, name: s.title, completed: !!s.done, order: subOrder++ });
        }
      }

      await writeRecords(env, uid, 'projects', newProjects);
      await writeRecords(env, uid, 'tags', newTags);
      await writeRecords(env, uid, 'tasks', tasksOut);
      await writeRecords(env, uid, 'subtasks', subtasksOut);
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
    name: 'reopen_task',
    title: 'Mở lại nhiệm vụ',
    description: 'Mark a finished task unfinished again, by its id.',
    inputSchema: obj({ id: str('Task id') }, ['id']),
    readOnly: false,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const task = t.tasks.find((x) => x.id === a.id && !x.deleted);
      if (!task) return { error: 'task not found' };
      const now = Date.now();
      const next: Task = { ...task, completed: false, completedAt: null, updatedAt: now, dirty: 0 };
      await writeRecords(env, uid, 'tasks', [next]);
      return { ok: true, title: next.name };
    },
  },
  {
    name: 'complete_task',
    title: 'Hoàn thành nhiệm vụ',
    description: 'Mark one task finished, by its id (ids come from list_tasks or get_context).',
    inputSchema: obj({ id: str('Task id') }, ['id']),
    readOnly: false,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const task = t.tasks.find((x) => x.id === a.id && !x.deleted);
      if (!task) return { error: 'task not found' };
      const now = Date.now();
      const next: Task = { ...task, completed: true, completedAt: now, updatedAt: now, dirty: 0 };
      await writeRecords(env, uid, 'tasks', [next]);
      return { ok: true, title: next.name };
    },
  },
  {
    name: 'delete_task',
    title: 'Xoá nhiệm vụ',
    description: 'Delete one task by id. This removes it from every device.',
    inputSchema: obj({ id: str('Task id') }, ['id']),
    readOnly: false,
    run: async (a, env, uid) => {
      const t = await loadTables(env, uid);
      const task = t.tasks.find((x) => x.id === a.id && !x.deleted);
      if (!task) return { error: 'task not found' };
      const now = Date.now();
      const subs = t.subtasks.filter((s) => s.taskId === task.id && !s.deleted).map((s) => ({ ...s, deleted: true, updatedAt: now, dirty: 0 as const }));
      await writeRecords(env, uid, 'tasks', [{ ...task, deleted: true, updatedAt: now, dirty: 0 }]);
      await writeRecords(env, uid, 'subtasks', subs);
      return { ok: true, title: task.name };
    },
  },
];

const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

// ---------------------------------------------------------------- JSON-RPC

interface RpcReq {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const rpcError = (id: RpcReq['id'], code: number, message: string, data?: unknown) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } });
const rpcResult = (id: RpcReq['id'], result: unknown) => ({ jsonrpc: '2.0', id: id ?? null, result });

/** A tool's answer: readable text plus the same data as JSON for the model to parse. */
const toolResult = (data: unknown, isError = false) => ({
  content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
  structuredContent: data && typeof data === 'object' && !Array.isArray(data) ? data : { result: data },
  isError,
});

async function handleRpc(msg: RpcReq, env: Env, uid: string): Promise<unknown | null> {
  switch (msg.method) {
    case 'initialize':
      return rpcResult(msg.id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: SERVER_NAME, title: 'Pomotask', version: SERVER_VERSION },
        instructions:
          'Pomotask is the user\'s Pomodoro to-do app. Call get_context first to see their projects, open tasks and focus habits, then plan with create_tasks. Dates are YYYY-MM-DD in Asia/Ho_Chi_Minh; "today" and "tomorrow" also work. One pomodoro is the length in settings (25 minutes by default). Write in Vietnamese — the app is Vietnamese only.',
      });
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null; // notifications get no reply
    case 'ping':
      return rpcResult(msg.id, {});
    case 'tools/list':
      return rpcResult(msg.id, {
        tools: TOOLS.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { title: t.title, readOnlyHint: t.readOnly, destructiveHint: t.name === 'delete_task', idempotentHint: t.readOnly, openWorldHint: false },
        })),
      });
    case 'tools/call': {
      const name = String(msg.params?.name ?? '');
      const tool = TOOL_BY_NAME.get(name);
      if (!tool) return rpcError(msg.id, -32602, `Unknown tool: ${name}`);
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const data = await tool.run(args, env, uid);
        const failed = !!data && typeof data === 'object' && 'error' in (data as Record<string, unknown>);
        return rpcResult(msg.id, toolResult(data, failed));
      } catch (e) {
        // A tool that blew up is a tool error, not a broken protocol: let the
        // model read it and try something else.
        return rpcResult(msg.id, toolResult({ error: (e as Error).message }, true));
      }
    }
    default:
      return rpcError(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

// ---------------------------------------------------------------- HTTP

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

/** Streamable HTTP endpoint. Stateless: no session id is minted. */
export async function handleMcp(req: Request, env: Env): Promise<Response> {
  const origin = req.headers.get('origin');
  // Remote clients call server to server and send no Origin; a browser Origin
  // is only trusted if it is this app itself (guards against DNS rebinding).
  if (origin && origin !== new URL(req.url).origin) return json({ jsonrpc: '2.0', error: { code: -32600, message: 'Forbidden origin' } }, 403);

  if (req.method === 'GET' || req.method === 'DELETE') return new Response('Method Not Allowed', { status: 405 });
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });

  const version = req.headers.get('mcp-protocol-version');
  if (version && version !== PROTOCOL_VERSION && version < '2025-03-26') {
    return json({ jsonrpc: '2.0', error: { code: -32600, message: 'Unsupported protocol version', data: { supported: [PROTOCOL_VERSION] } } }, 400);
  }

  // Preferred: a bearer token. Some clients can only put a secret in the URL,
  // so the key is also accepted as ?key= or as the last path segment.
  const auth = req.headers.get('authorization') ?? '';
  const url = new URL(req.url);
  const fromPath = /^\/mcp\/(.+)$/.exec(url.pathname)?.[1] ?? '';
  const token = (auth.startsWith('Bearer ') ? auth.slice(7) : url.searchParams.get('key') || decodeURIComponent(fromPath)).trim();
  const uid = token ? await userForToken(env, token) : null;
  if (!uid) {
    return json({ jsonrpc: '2.0', error: { code: -32001, message: 'Unauthorized: set a Pomotask connector key as the bearer token' } }, 401, {
      'www-authenticate': 'Bearer realm="pomotask"',
    });
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
  }

  const batch = Array.isArray(payload) ? (payload as RpcReq[]) : [payload as RpcReq];
  const out: unknown[] = [];
  for (const msg of batch) {
    const res = await handleRpc(msg ?? {}, env, uid);
    if (res) out.push(res);
  }
  // Notifications only: nothing to answer.
  if (!out.length) return new Response(null, { status: 202 });
  return json(Array.isArray(payload) ? out : out[0]);
}
