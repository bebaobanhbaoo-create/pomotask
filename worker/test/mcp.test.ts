import { beforeAll, describe, expect, it } from 'vitest';
import { FakeD1 } from './d1';
import { handleApi, type Env } from '../src/app';
import { today } from '../src/mcp-data';
import { handleMcp, PROTOCOL_VERSION } from '../src/mcp';
import { generateVapidKeys } from '../src/push';

let env: Env;

beforeAll(async () => {
  const v = await generateVapidKeys('mailto:test@example.com');
  env = { DB: new FakeD1() as unknown as D1Database, TOKEN_SECRET: 'mcp-secret', PBKDF2_ITERATIONS: '10000', VAPID_PUBLIC_KEY: v.publicKey, VAPID_PRIVATE_JWK: v.privateJwk, VAPID_SUBJECT: v.subject, PUBLIC_URL: 'https://app.test' };
});

const api = async (path: string, opts: { method?: string; body?: unknown; token?: string } = {}) => {
  const req = new Request('https://app.test/api' + path, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '1.1.1.1', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const res = await handleApi(req, env, path.split('?')[0]);
  return { status: res.status, data: JSON.parse((await res.text()) || '{}') as any };
};

/** One JSON-RPC message over the MCP endpoint. */
const rpc = async (msg: unknown, opts: { key?: string; origin?: string; method?: string } = {}) => {
  const req = new Request('https://app.test/mcp', {
    method: opts.method ?? 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': PROTOCOL_VERSION,
      ...(opts.key ? { authorization: `Bearer ${opts.key}` } : {}),
      ...(opts.origin ? { origin: opts.origin } : {}),
    },
    body: opts.method === 'GET' ? undefined : JSON.stringify(msg),
  });
  const res = await handleMcp(req, env);
  const text = await res.text();
  let data: any = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* 405 and friends answer in plain text */
  }
  return { status: res.status, data };
};

let key = '';
let token = '';

describe('MCP connector', () => {
  it('issues a key that is shown once and listed by its id only', async () => {
    token = (await api('/auth/register', { body: { email: 'mcp@x.io', password: 'secret1' } })).data.token;
    const made = await api('/connectors', { body: { name: 'Claude' }, token });
    expect(made.status).toBe(200);
    key = made.data.token;
    expect(key.startsWith('pmt_')).toBe(true);
    const list = await api('/connectors', { token });
    expect(list.data.tokens).toHaveLength(1);
    expect(list.data.tokens[0].name).toBe('Claude');
    // The key itself is never returned again.
    expect(JSON.stringify(list.data)).not.toContain(key);
  });

  it('refuses without a key, with a bad key, and from a foreign browser origin', async () => {
    expect((await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).status).toBe(401);
    expect((await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { key: 'pmt_wrong' })).status).toBe(401);
    expect((await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { key, origin: 'https://evil.example' })).status).toBe(403);
    expect((await rpc(null, { key, method: 'GET' })).status).toBe(405);
  });

  it('handshakes and lists its tools', async () => {
    const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'test', version: '1' } } }, { key });
    expect(init.data.result.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(init.data.result.capabilities.tools).toBeDefined();
    expect(init.data.result.serverInfo.name).toBe('pomotask');
    // A notification gets no body.
    expect((await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, { key })).status).toBe(202);

    const list = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { key });
    const names = list.data.result.tools.map((t: any) => t.name);
    expect(names).toContain('get_context');
    expect(names).toContain('create_tasks');
    const read = list.data.result.tools.find((t: any) => t.name === 'list_tasks');
    expect(read.annotations.readOnlyHint).toBe(true);
    expect(list.data.result.tools.find((t: any) => t.name === 'delete_tasks').annotations.destructiveHint).toBe(true);
  });

  it('answers an unknown method and an unknown tool as protocol errors', async () => {
    expect((await rpc({ jsonrpc: '2.0', id: 3, method: 'nope' }, { key })).data.error.code).toBe(-32601);
    expect((await rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'nope' } }, { key })).data.error.code).toBe(-32602);
  });

  const callTool = async (name: string, args: unknown = {}) => {
    const r = await rpc({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args } }, { key });
    return r.data.result;
  };

  it('plans work into the account, and the apps see it through sync', async () => {
    const made = await callTool('create_tasks', {
      tasks: [
        { title: 'Viết báo cáo quý 4', project: 'Công việc', due: 'today', start: '09:00', pomodoros: 4, priority: 'high', subtasks: ['Tổng hợp số liệu'] },
        { title: 'Ôn tiếng Anh', project: 'Học tập', due: 'tomorrow', pomodoros: 2 },
      ],
    });
    expect(made.isError).toBe(false);
    expect(made.structuredContent.created).toBe(2);
    expect(made.structuredContent.newProjects).toEqual(['Công việc', 'Học tập']);

    const sync = await api('/sync', { body: { since: 0, changes: {} }, token });
    expect(new Set(sync.data.changes.tasks.map((t: any) => t.name))).toEqual(new Set(['Ôn tiếng Anh', 'Viết báo cáo quý 4']));
    expect(new Set(sync.data.changes.projects.map((p: any) => p.name))).toEqual(new Set(['Công việc', 'Học tập']));
    expect(sync.data.changes.subtasks[0].name).toBe('Tổng hợp số liệu');
  });

  it('does not duplicate the same plan sent twice', async () => {
    const again = await callTool('create_tasks', { tasks: [{ title: 'Ôn tiếng Anh', project: 'Học tập', due: 'tomorrow', pomodoros: 3 }] });
    expect(again.structuredContent.created).toBe(0);
    expect(again.structuredContent.updated).toBe(1);
  });

  it('reports a bad plan instead of applying half of it', async () => {
    const bad = await callTool('create_tasks', { tasks: [{ title: 'Hỏng', due: '31/12/2026' }] });
    expect(bad.isError).toBe(false);
    expect(bad.structuredContent.skipped.length).toBeGreaterThan(0);
    const empty = await callTool('create_tasks', { tasks: [] });
    expect(empty.isError).toBe(true);
  });

  it('reads back the context and the task list', async () => {
    const ctx = await callTool('get_context');
    expect(ctx.structuredContent.summary.openTasks).toBe(2);
    expect(ctx.structuredContent.projects.map((p: any) => p.name)).toContain('Công việc');

    const listed = await callTool('list_tasks', { project: 'Công việc' });
    expect(listed.structuredContent.tasks[0].title).toBe('Viết báo cáo quý 4');
    expect(listed.structuredContent.tasks[0].pomodoros).toBe(4);
  });

  it('completes and deletes a task, and says so when the id is unknown', async () => {
    const listed = await callTool('list_tasks', {});
    const id = listed.structuredContent.tasks[0].id;
    expect((await callTool('complete_task', { id })).structuredContent.ok).toBe(true);
    expect((await callTool('complete_task', { id: 'nope' })).isError).toBe(true);
    const del = await callTool('delete_tasks', { ids: [id] });
    expect(del.structuredContent.ok).toBe(true);
    const after = await callTool('list_tasks', { includeCompleted: true });
    expect(after.structuredContent.tasks.map((t: any) => t.id)).not.toContain(id);
  });

  it('stops working once the key is revoked', async () => {
    const list = await api('/connectors', { token });
    await api(`/connectors/${list.data.tokens[0].id}`, { method: 'DELETE', token });
    expect((await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { key })).status).toBe(401);
  });
});

describe('MCP keys outside the Authorization header', () => {
  it('accepts the key as a query parameter and as a path segment', async () => {
    const token = (await api('/auth/register', { body: { email: 'url@x.io', password: 'secret1' } })).data.token;
    const k = (await api('/connectors', { body: { name: 'ChatGPT' }, token })).data.token;
    const post = async (path: string) => {
      const req = new Request('https://app.test' + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      const res = await handleMcp(req, env);
      return { status: res.status, data: JSON.parse(await res.text()) as any };
    };
    expect((await post(`/mcp?key=${k}`)).data.result.tools.length).toBeGreaterThan(0);
    expect((await post(`/mcp/${k}`)).data.result.tools.length).toBeGreaterThan(0);
    expect((await post('/mcp/pmt_wrong')).status).toBe(401);
  });
});

describe('reopening a task', () => {
  it('turns a finished task back into an open one', async () => {
    const token = (await api('/auth/register', { body: { email: 'reopen@x.io', password: 'secret1' } })).data.token;
    const k = (await api('/connectors', { body: { name: 'c' }, token })).data.token;
    const tool = async (name: string, args: unknown = {}) => {
      const req = new Request('https://app.test/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${k}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      });
      return (JSON.parse(await (await handleMcp(req, env)).text()) as any).result;
    };
    await tool('create_tasks', { tasks: [{ title: 'Việc cần mở lại' }] });
    const id = (await tool('list_tasks', {})).structuredContent.tasks[0].id;
    await tool('complete_task', { id });
    expect((await tool('list_tasks', {})).structuredContent.count).toBe(0);
    expect((await tool('reopen_task', { id })).structuredContent.ok).toBe(true);
    expect((await tool('list_tasks', {})).structuredContent.count).toBe(1);
    expect((await tool('reopen_task', { id: 'nope' })).isError).toBe(true);
  });
});

describe('full control over tasks, structure and settings', () => {
  let k = '';
  let token = '';
  const tool = async (name: string, args: unknown = {}) => {
    const req = new Request('https://app.test/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${k}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
    return (JSON.parse(await (await handleMcp(req, env)).text()) as any).result;
  };
  const data = async (name: string, args: unknown = {}) => (await tool(name, args)).structuredContent;

  beforeAll(async () => {
    token = (await api('/auth/register', { body: { email: 'full@x.io', password: 'secret1' } })).data.token;
    k = (await api('/connectors', { body: { name: 'c' }, token })).data.token;
    // The apps create the settings record on first run; do the same here.
    await api('/sync', {
      token,
      body: {
        since: 0,
        changes: {
          settings: [{ id: 'settings', updatedAt: 1, deleted: false, pomodoroLength: 25, shortBreakLength: 5, longBreakLength: 15, longBreakAfter: 4, dailyGoalHours: 3, defaultDue: 'none', sortMode: 'project' }],
          projects: [{ id: 'p-default', updatedAt: 1, deleted: false, name: '', color: '#f05b4b', order: 0, folderId: null, hidden: false, isDefault: true }],
        },
      },
    });
  });

  it('builds a folder, a project inside it, and a tag', async () => {
    expect((await data('manage_folder', { action: 'create', name: 'Việc công ty' })).ok).toBe(true);
    const p = await data('manage_project', { action: 'create', name: 'Dự án A', folder: 'Việc công ty', color: '#3d9df3' });
    expect(p.ok).toBe(true);
    expect((await data('manage_tag', { action: 'create', name: 'Gấp' })).ok).toBe(true);
    const st = await data('list_structure');
    expect(st.projects.find((x: any) => x.name === 'Dự án A').folder).toBe('Việc công ty');
    expect(st.tags.map((x: any) => x.name)).toContain('Gấp');
  });

  it('refuses a duplicate name and an unknown target', async () => {
    expect((await tool('manage_project', { action: 'create', name: 'Dự án A' })).isError).toBe(true);
    expect((await tool('manage_folder', { action: 'rename', name: 'Không có', newName: 'X' })).isError).toBe(true);
  });

  it('edits one task in every way a person can', async () => {
    await data('create_tasks', { tasks: [{ title: 'Việc gốc', project: 'Dự án A' }] });
    const id = (await data('list_tasks', {})).tasks[0].id;
    expect((await data('update_task', { id, title: 'Việc đã đổi tên', priority: 'high', pomodoros: 3, due: 'today', start: '08:30', today: true, tags: ['Gấp'], note: 'ghi chú' })).ok).toBe(true);
    const t = (await data('list_tasks', {})).tasks[0];
    expect(t.title).toBe('Việc đã đổi tên');
    expect(t.priority).toBe('high');
    expect(t.pomodoros).toBe(3);
    expect(t.start).toBe('08:30');
    expect(t.tags).toEqual(['Gấp']);
    expect(t.note).toBe('ghi chú');
    // Moving between projects, and clearing a date.
    await data('update_task', { id, project: 'Nhiệm vụ', due: 'none' });
    const moved = (await data('list_tasks', {})).tasks[0];
    expect(moved.project).toBe('Nhiệm vụ');
    expect(moved.due).toBeUndefined();
  });

  it('adds, ticks, renames and deletes a subtask', async () => {
    const taskId = (await data('list_tasks', {})).tasks[0].id;
    const sub = await data('manage_subtask', { action: 'add', taskId, title: 'Bước 1' });
    expect(sub.ok).toBe(true);
    expect((await data('manage_subtask', { action: 'toggle', id: sub.id, done: true })).done).toBe(true);
    expect((await data('manage_subtask', { action: 'rename', id: sub.id, title: 'Bước một' })).title).toBe('Bước một');
    expect((await data('manage_subtask', { action: 'delete', id: sub.id })).ok).toBe(true);
    expect((await data('list_tasks', {})).tasks[0].subtaskIds).toEqual([]);
  });

  it('keeps a repeating task going, or ends it', async () => {
    await data('create_tasks', { tasks: [{ title: 'Việc lặp', due: '2026-12-01', repeat: { unit: 'day', every: 1 } }] });
    const rep = (await data('list_tasks', { search: 'Việc lặp' })).tasks[0];
    const done = await data('complete_task', { id: rep.id });
    expect(done.nextOccurrence).toBe('2026-12-02');
    const next = (await data('list_tasks', { search: 'Việc lặp' })).tasks[0];
    const ended = await data('delete_tasks', { ids: [next.id], mode: 'series' });
    expect(ended.ok).toBe(true);
    expect((await data('list_tasks', { search: 'Việc lặp' })).count).toBe(0);
  });

  it('deleting a tag keeps the tasks', async () => {
    await data('create_tasks', { tasks: [{ title: 'Có nhãn', tags: ['Gấp'] }] });
    const before = (await data('list_tasks', {})).count;
    expect((await data('manage_tag', { action: 'delete', name: 'Gấp' })).ok).toBe(true);
    expect((await data('list_tasks', {})).count).toBe(before);
    expect((await data('list_tasks', { tag: 'Gấp' })).count).toBe(0);
  });

  it('gives a folder a colour, and changes it', async () => {
    const made = await data('manage_folder', { action: 'create', name: 'Thư mục màu', color: '#8a63d2' });
    expect(made.ok).toBe(true);
    expect((await data('list_structure')).folders.find((f: any) => f.name === 'Thư mục màu').color).toBe('#8a63d2');
    expect((await data('manage_folder', { action: 'recolor', name: 'Thư mục màu', color: '#2fb4a5' })).color).toBe('#2fb4a5');
    expect((await data('list_structure')).folders.find((f: any) => f.name === 'Thư mục màu').color).toBe('#2fb4a5');
    await data('manage_folder', { action: 'delete', name: 'Thư mục màu' });
    await data('empty_trash', {});
  });

  it('nests folders, and refuses a loop', async () => {
    expect((await data('manage_folder', { action: 'create', name: 'Con', parent: 'Việc công ty' })).parent).toBe('Việc công ty');
    const sub = (await data('list_structure')).folders.find((f: any) => f.name === 'Con');
    expect(sub.parent).toBe('Việc công ty');
    expect(sub.path).toBe('Việc công ty / Con');
    const loop = await data('manage_folder', { action: 'move', name: 'Việc công ty', parent: 'Con' });
    expect(loop.error ?? loop.isError ?? JSON.stringify(loop)).toMatch(/inside itself/);
    expect((await data('manage_folder', { action: 'move', name: 'Con', parent: '' })).parent).toBe(null);
  });

  it('deleting a folder takes its subfolders, projects and tasks to the trash', async () => {
    await data('manage_folder', { action: 'create', name: 'Kho A' });
    await data('manage_folder', { action: 'create', name: 'Kho B', parent: 'Kho A' });
    await data('manage_project', { action: 'create', name: 'Dự án trong kho', folder: 'Kho B' });
    await data('create_tasks', { tasks: [{ title: 'Việc sâu bên trong', project: 'Dự án trong kho' }] });

    const gone = await data('manage_folder', { action: 'delete', name: 'Kho A' });
    expect(gone.foldersDeleted).toBe(2);
    expect(gone.projectsDeleted).toBe(1);
    expect(gone.tasksDeleted).toBe(1);
    const after = await data('list_structure');
    expect(after.folders.find((f: any) => f.name === 'Kho B')).toBeUndefined();
    expect(after.projects.find((x: any) => x.name === 'Dự án trong kho')).toBeUndefined();
    expect((await data('list_tasks', { search: 'Việc sâu bên trong' })).count).toBe(0);

    // One deletion, one trash entry — and one restore brings the whole branch back.
    const entry = (await data('list_trash', {})).entries.find((e: any) => e.name === 'Kho A');
    expect(entry.contains.folders).toBe(2);
    expect((await data('restore_trash', { id: entry.id })).ok).toBe(true);
    const back = await data('list_structure');
    expect(back.folders.find((f: any) => f.name === 'Kho B').path).toBe('Kho A / Kho B');
    expect(back.projects.find((x: any) => x.name === 'Dự án trong kho').folderPath).toBe('Kho A / Kho B');
    expect((await data('list_tasks', { search: 'Việc sâu bên trong' })).count).toBe(1);

    // Clear it away again so the rest of the suite sees the world it expects.
    const again = await data('manage_folder', { action: 'delete', name: 'Kho A' });
    expect(again.ok).toBe(true);
    await data('empty_trash', {});
  });

  it('empties the trash, and what is emptied cannot come back', async () => {
    await data('create_tasks', { tasks: [{ title: 'Sẽ mất hẳn' }] });
    const id = (await data('list_tasks', { search: 'Sẽ mất hẳn' })).tasks[0].id;
    await data('delete_tasks', { ids: [id] });
    const entry = (await data('list_trash', {})).entries.find((e: any) => e.name === 'Sẽ mất hẳn');
    expect((await data('empty_trash', { id: entry.id })).cleared).toBe(1);
    expect((await data('list_trash', {})).entries.find((e: any) => e.name === 'Sẽ mất hẳn')).toBeUndefined();
    expect(JSON.stringify(await data('restore_trash', { id: entry.id }))).toMatch(/no such trash entry/);
    expect((await data('list_tasks', { search: 'Sẽ mất hẳn' })).count).toBe(0);
  });

  it('deleting a project takes its tasks, and the last project cannot go', async () => {
    await data('create_tasks', { tasks: [{ title: 'Trong dự án A', project: 'Dự án A' }] });
    const gone = await data('manage_project', { action: 'delete', name: 'Dự án A' });
    expect(gone.ok).toBe(true);
    expect(gone.tasksDeleted).toBeGreaterThan(0);
    expect((await data('list_tasks', { project: 'Dự án A' })).count).toBe(0);
    // Only the inbox is left now.
    expect((await tool('manage_project', { action: 'delete', name: 'Nhiệm vụ' })).isError).toBe(true);
  });

  it('hides and restores a project', async () => {
    await data('manage_project', { action: 'create', name: 'Tạm ẩn' });
    await data('manage_project', { action: 'hide', name: 'Tạm ẩn' });
    expect((await data('list_structure')).projects.some((x: any) => x.name === 'Tạm ẩn')).toBe(false);
    expect((await data('list_structure', { includeHidden: true })).projects.some((x: any) => x.name === 'Tạm ẩn')).toBe(true);
    await data('manage_project', { action: 'show', name: 'Tạm ẩn' });
    expect((await data('list_structure')).projects.some((x: any) => x.name === 'Tạm ẩn')).toBe(true);
  });

  it('reorders projects by name', async () => {
    const out = await data('reorder', { what: 'projects', names: ['Tạm ẩn'] });
    expect(out.order[0]).toBe('Tạm ẩn');
  });

  it('changes the settings it is allowed to, and refuses the rest', async () => {
    const ok = await data('update_settings', { pomodoroLength: 50, dailyGoalHours: 4.5, defaultDue: 'today' });
    expect(ok.applied).toBe(true);
    expect(ok.changed).toEqual({ pomodoroLength: 50, dailyGoalHours: 4.5, defaultDue: 'today' });
    expect((await data('get_settings')).settings.pomodoroLength).toBe(50);

    const bad = await data('update_settings', { pomodoroLength: 9999, defaultDue: 'someday', launchAtLogin: true });
    expect(bad.applied).toBe(false);
    expect(bad.rejected).toHaveLength(3);
    expect((await data('get_settings')).settings.pomodoroLength).toBe(50);
  });
});

describe('the focus report', () => {
  let k = '';
  let token = '';
  const tool = async (name: string, args: unknown = {}) => {
    const req = new Request('https://app.test/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${k}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
    return (JSON.parse(await (await handleMcp(req, env)).text()) as any).result;
  };
  const data = async (name: string, args: unknown = {}) => (await tool(name, args)).structuredContent;

  beforeAll(async () => {
    token = (await api('/auth/register', { body: { email: 'report@x.io', password: 'secret1' } })).data.token;
    k = (await api('/connectors', { body: { name: 'c' }, token })).data.token;
    await api('/sync', {
      token,
      body: {
        since: 0,
        changes: {
          settings: [{ id: 'settings', updatedAt: 1, deleted: false, pomodoroLength: 25, shortBreakLength: 5, longBreakLength: 15, longBreakAfter: 4, dailyGoalHours: 2, defaultDue: 'none', sortMode: 'project' }],
          projects: [{ id: 'p-default', updatedAt: 1, deleted: false, name: '', color: '#f05b4b', order: 0, folderId: null, hidden: false, isDefault: true }],
        },
      },
    });
    await data('manage_project', { action: 'create', name: 'Dự án học' });
    await data('create_tasks', { tasks: [{ title: 'Ôn thi', project: 'Dự án học', tags: ['Học'] }, { title: 'Dọn nhà' }] });
  });

  it('logs focus on the account calendar day, not the server one', async () => {
    // 01:00 in Vietnam is 18:00 the day before in UTC. The day must still read 2026-11-23.
    const early = await data('log_focus', { start: '2026-11-23 01:00', minutes: 50, task: 'Ôn thi' });
    expect(early.ok).toBe(true);
    expect(early.day).toBe('2026-11-23');
    expect(early.task).toBe('Ôn thi');

    const sessions = await data('focus_sessions', { date: '2026-11-23' });
    expect(sessions.count).toBe(1);
    expect(sessions.sessions[0].start).toBe('2026-11-23 01:00');
    expect(sessions.sessions[0].end).toBe('2026-11-23 01:50');
    expect(sessions.sessions[0].project).toBe('Dự án học');
    expect(sessions.sessions[0].loggedByHand).toBe(true);
  });

  it('refuses nonsense and future focus', async () => {
    expect((await tool('log_focus', { start: 'hôm qua', minutes: 30 })).isError).toBe(true);
    expect((await tool('log_focus', { start: '2099-01-01 09:00', minutes: 30 })).isError).toBe(true);
    expect((await tool('log_focus', { start: '2026-11-23 09:00', minutes: 30, task: 'Không có việc này' })).isError).toBe(true);
    expect((await tool('focus_report', { from: '2026-11-30', to: '2026-11-01' })).isError).toBe(true);
  });

  it('adds up a week, splits it by project and tag, and compares with the week before', async () => {
    await data('log_focus', { start: '2026-11-24 09:00', minutes: 100, task: 'Ôn thi' });
    await data('log_focus', { start: '2026-11-24 14:00', minutes: 30, task: 'Dọn nhà' });
    await data('log_focus', { start: '2026-11-17 09:00', minutes: 60, task: 'Ôn thi' }); // the week before

    const r = await data('focus_report', { period: 'week', date: '2026-11-24' });
    expect(r.timezone).toBe('Asia/Ho_Chi_Minh');
    expect(r.range).toEqual({ from: '2026-11-23', to: '2026-11-29' });
    expect(r.focus.seconds).toBe((50 + 100 + 30) * 60);
    expect(r.focus.sessions).toBe(3);
    expect(r.comparedWithPrevious.range).toEqual({ from: '2026-11-16', to: '2026-11-22' });
    expect(r.comparedWithPrevious.focusSeconds).toBe(60 * 60);
    expect(r.comparedWithPrevious.changeSeconds).toBe(120 * 60);
    expect(r.busiestDay.day).toBe('2026-11-24');
    expect(r.perDay.find((d: any) => d.day === '2026-11-23').seconds).toBe(50 * 60);

    const study = r.byProject.find((x: any) => x.name === 'Dự án học');
    expect(study.seconds).toBe(150 * 60);
    expect(study.share).toBe(83);
    expect(r.byProject.find((x: any) => x.name === 'Nhiệm vụ').seconds).toBe(30 * 60);

    const byTag = (await data('focus_report', { period: 'week', date: '2026-11-24', breakdown: 'tag' })).byTag;
    expect(byTag.find((x: any) => x.name === 'Học').seconds).toBe(150 * 60);
    const byTask = (await data('focus_report', { period: 'week', date: '2026-11-24', breakdown: 'task' })).byTask;
    expect(byTask[0].name).toBe('Ôn thi');
  });

  it('counts the days that met the daily goal', async () => {
    const r = await data('focus_report', { period: 'week', date: '2026-11-24' });
    expect(r.dailyGoalHours).toBe(2);
    // Two days had focus; only 24 November reached two hours.
    expect(r.goal).toEqual({ focusDays: 2, goalDays: 1, rate: 50 });
  });

  it('counts finished tasks inside the period', async () => {
    const id = (await data('list_tasks', { search: 'Dọn nhà' })).tasks[0].id;
    await data('complete_task', { id });
    const r = await data('focus_report', { period: 'day', date: today() });
    expect(r.range.from).toBe(today());
    expect(r.tasksDone).toBe(1);
  });

  it('removes a mistaken record, and it lands in the trash', async () => {
    const s = await data('focus_sessions', { date: '2026-11-24' });
    expect(s.count).toBe(2);
    const gone = await data('delete_focus', { id: s.sessions[0].id });
    expect(gone.ok).toBe(true);
    expect((await data('focus_sessions', { date: '2026-11-24' })).count).toBe(1);
    expect((await data('list_trash', {})).entries.some((e: any) => e.kind === 'pomodoros')).toBe(true);
    expect((await tool('delete_focus', { id: 'nope' })).isError).toBe(true);
  });
});
