import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';

let server: Server;
let base = '';

before(async () => {
  server = createServer(createApp({ db: openDb(':memory:'), secret: 'test-secret' }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function call(path: string, opts: { method?: string; body?: unknown; token?: string } = {}) {
  const res = await fetch(base + path, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

const rec = (id: string, updatedAt: number, extra: object = {}) => ({ id, updatedAt, deleted: false, name: id, ...extra });

test('auth: register, duplicate, login, bad password, change password', async () => {
  const r = await call('/auth/register', { body: { email: 'A@x.io', password: 'secret1' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.user.email, 'a@x.io');
  assert.equal((await call('/auth/register', { body: { email: 'a@x.io', password: 'secret1' } })).data.error, 'err_acct_exist');
  assert.equal((await call('/auth/register', { body: { email: 'b@x.io', password: '123' } })).data.error, 'err_pwd_format');
  assert.equal((await call('/auth/login', { body: { email: 'a@x.io', password: 'nope00' } })).status, 401);
  const l = await call('/auth/login', { body: { email: 'a@x.io', password: 'secret1' } });
  assert.equal(l.status, 200);
  assert.equal((await call('/sync', { body: { since: 0 } })).status, 401);
  assert.equal((await call('/auth/password', { body: { oldPassword: 'secret1', newPassword: 'secret2' }, token: l.data.token })).status, 200);
  assert.equal((await call('/auth/login', { body: { email: 'a@x.io', password: 'secret2' } })).status, 200);
});

test('sync: two devices converge with last-writer-wins and tombstones', async () => {
  const { data } = await call('/auth/register', { body: { email: 'sync@x.io', password: 'secret1' } });
  const token = data.token;
  // Device A pushes two tasks.
  const a1 = await call('/sync', { token, body: { since: 0, changes: { tasks: [rec('t1', 100), rec('t2', 100)] } } });
  assert.equal(a1.data.cursor, 2);
  // Device B (fresh) pulls them.
  const b1 = await call('/sync', { token, body: { since: 0, changes: {} } });
  assert.equal(b1.data.changes.tasks.length, 2);
  // B edits t1 later; A edits t1 earlier (stale) and deletes t2.
  await call('/sync', { token, body: { since: b1.data.cursor, changes: { tasks: [rec('t1', 300, { name: 'B' })] } } });
  const a2 = await call('/sync', { token, body: { since: a1.data.cursor, changes: { tasks: [rec('t1', 200, { name: 'A' }), rec('t2', 400, { deleted: true })] } } });
  const byId = Object.fromEntries(a2.data.changes.tasks.map((t: any) => [t.id, t]));
  assert.equal(byId.t1.name, 'B'); // newer remote wins over stale push
  assert.equal(byId.t2.deleted, true);
  const b2 = await call('/sync', { token, body: { since: b1.data.cursor + 1, changes: {} } });
  assert.deepEqual(b2.data.changes.tasks.map((t: any) => t.id), ['t2']);
  // Unknown entity rejected.
  assert.equal((await call('/sync', { token, body: { since: 0, changes: { hacks: [rec('x', 1)] } } })).status, 400);
});

test('users only see their own records', async () => {
  const u1 = (await call('/auth/register', { body: { email: 'iso1@x.io', password: 'secret1' } })).data.token;
  const u2 = (await call('/auth/register', { body: { email: 'iso2@x.io', password: 'secret1' } })).data.token;
  await call('/sync', { token: u1, body: { since: 0, changes: { projects: [rec('p', 1)] } } });
  const r = await call('/sync', { token: u2, body: { since: 0, changes: {} } });
  assert.deepEqual(r.data.changes, {});
});

test('groups, messages and ranking', async () => {
  const lead = (await call('/auth/register', { body: { email: 'lead@x.io', password: 'secret1' } })).data;
  const mem = (await call('/auth/register', { body: { email: 'mem@x.io', password: 'secret1' } })).data;
  const now = Date.now();
  await call('/sync', { token: lead.token, body: { since: 0, changes: { pomodoros: [rec('f1', 1, { start: now - 1500e3, end: now, duration: 1500, manual: false })] } } });
  await call('/sync', { token: mem.token, body: { since: 0, changes: { pomodoros: [rec('f2', 1, { start: now - 600e3, end: now, duration: 600, manual: true })] } } });

  const g = (await call('/groups', { token: lead.token, body: { name: 'Study', description: 'd' } })).data;
  assert.match(g.code, /^\d{6}$/);
  assert.equal((await call('/groups/join', { token: mem.token, body: { code: '000000' } })).status, 404);
  assert.equal((await call('/groups/join', { token: mem.token, body: { code: g.code } })).data.membersCount, 2);
  await call('/presence', { token: mem.token, body: { focusingUntil: now + 60_000 } });
  const detail = (await call(`/groups/${g.id}?tz=0`, { token: mem.token })).data;
  const m = Object.fromEntries(detail.members.map((x: any) => [x.name, x]));
  assert.equal(m.lead.todaySeconds, 1500);
  assert.equal(m.mem.focusing, true);
  assert.equal(detail.totalSeconds, 2100);

  await call(`/groups/${g.id}/messages`, { token: mem.token, body: { text: 'hi' } });
  const msgs = (await call(`/groups/${g.id}/messages`, { token: lead.token })).data;
  assert.equal(msgs[0].text, 'hi');
  assert.equal((await call(`/groups/${g.id}/members/${mem.user.id}`, { token: mem.token, method: 'DELETE' })).status, 403);
  assert.equal((await call(`/groups/${g.id}/members/${mem.user.id}`, { token: lead.token, method: 'DELETE' })).status, 200);
  assert.equal((await call(`/groups/${g.id}/messages`, { token: mem.token })).status, 403);

  const rk = (await call('/ranking?range=30', { token: mem.token })).data;
  assert.equal(rk.top[0].name, 'lead');
  assert.equal(rk.me.rank, null); // manual time is excluded from rankings
});

test('account deletion removes data', async () => {
  const { token } = (await call('/auth/register', { body: { email: 'del@x.io', password: 'secret1' } })).data;
  await call('/sync', { token, body: { since: 0, changes: { tasks: [rec('z', 1)] } } });
  assert.equal((await call('/account', { token, method: 'DELETE' })).status, 200);
  assert.equal((await call('/sync', { token, body: { since: 0 } })).status, 401);
});
