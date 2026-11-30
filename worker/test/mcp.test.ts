import { beforeAll, describe, expect, it } from 'vitest';
import { FakeD1 } from './d1';
import { handleApi, type Env } from '../src/app';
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
    expect(list.data.result.tools.find((t: any) => t.name === 'delete_task').annotations.destructiveHint).toBe(true);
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
    const del = await callTool('delete_task', { id });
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
