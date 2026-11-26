import { beforeAll, describe, expect, it } from 'vitest';
import { FakeD1 } from './d1';
import { handleApi, type Env } from '../src/app';
import { generateVapidKeys } from '../src/push';

let env: Env;

beforeAll(async () => {
  const v = await generateVapidKeys('mailto:test@example.com');
  env = { DB: new FakeD1() as unknown as D1Database, TOKEN_SECRET: 'test-secret', PBKDF2_ITERATIONS: '10000', VAPID_PUBLIC_KEY: v.publicKey, VAPID_PRIVATE_JWK: v.privateJwk, VAPID_SUBJECT: v.subject, PUBLIC_URL: 'https://app.test' };
});

export async function call(path: string, opts: { method?: string; body?: unknown; token?: string; ip?: string } = {}) {
  const req = new Request('https://app.test/api' + path, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': opts.ip ?? '1.1.1.1', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const res = await handleApi(req, env, path.split('?')[0]);
  const text = await res.text();
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {
    /* html */
  }
  return { status: res.status, data, headers: res.headers };
}

const rec = (id: string, updatedAt: number, extra: object = {}) => ({ id, updatedAt, deleted: false, name: id, ...extra });
const register = async (email: string) => (await call('/auth/register', { body: { email, password: 'secret1' } })).data;

describe('auth', () => {
  it('register, duplicate, login, bad password, change password', async () => {
    const r = await call('/auth/register', { body: { email: 'A@x.io', password: 'secret1' } });
    expect(r.status).toBe(200);
    expect(r.data.user.email).toBe('a@x.io');
    expect((await call('/auth/register', { body: { email: 'a@x.io', password: 'secret1' } })).data.error).toBe('err_acct_exist');
    expect((await call('/auth/register', { body: { email: 'b@x.io', password: '123' } })).data.error).toBe('err_pwd_format');
    expect((await call('/auth/login', { body: { email: 'a@x.io', password: 'nope00' } })).status).toBe(401);
    const l = await call('/auth/login', { body: { email: 'a@x.io', password: 'secret1' } });
    expect(l.status).toBe(200);
    expect((await call('/sync', { body: { since: 0 } })).status).toBe(401);
  });

  it('password change signs out other sessions', async () => {
    const a = (await register('pw@x.io')).token;
    const b = (await call('/auth/login', { body: { email: 'pw@x.io', password: 'secret1' } })).data.token;
    const r = await call('/auth/password', { body: { oldPassword: 'secret1', newPassword: 'secret2' }, token: a });
    expect(r.status).toBe(200);
    expect((await call('/account', { token: b })).status).toBe(401);
    expect((await call('/account', { token: r.data.token })).status).toBe(200);
  });

  it('blocks brute force after 10 failures per email', async () => {
    await register('brute@x.io');
    for (let i = 0; i < 10; i++) await call('/auth/login', { body: { email: 'brute@x.io', password: 'wrong00' }, ip: `9.9.9.${i}` });
    const r = await call('/auth/login', { body: { email: 'brute@x.io', password: 'secret1' }, ip: '8.8.8.8' });
    expect(r.status).toBe(429);
    expect(r.data.error).toBe('err_too_many');
  });

  it('forgot / reset password', async () => {
    await register('reset@x.io');
    const old = (await call('/auth/login', { body: { email: 'reset@x.io', password: 'secret1' } })).data.token;
    const logs: string[] = [];
    const orig = console.log;
    console.log = (...a: unknown[]) => void logs.push(a.join(' '));
    expect((await call('/auth/forgot', { body: { email: 'nobody@x.io' } })).status).toBe(200);
    expect((await call('/auth/forgot', { body: { email: 'reset@x.io' } })).status).toBe(200);
    console.log = orig;
    const m = /https:\/\/app\.test\/api\/reset\?token=(\S+)/.exec(logs.join('\n'));
    expect(m).toBeTruthy();
    const token = decodeURIComponent(m![1]);
    const page = await call(`/reset?token=${encodeURIComponent(token)}`);
    expect(page.headers.get('content-type')).toMatch(/text\/html/);
    expect(page.data).toMatch(/Đặt lại mật khẩu/);
    expect((await call('/auth/reset', { body: { token: 'bogus', password: 'newpass1' } })).data.error).toBe('err_reset_token');
    expect((await call('/auth/reset', { body: { token, password: 'newpass1' } })).status).toBe(200);
    expect((await call('/auth/reset', { body: { token, password: 'again11' } })).status).toBe(400);
    expect((await call('/account', { token: old })).status).toBe(401);
    expect((await call('/auth/login', { body: { email: 'reset@x.io', password: 'newpass1' } })).status).toBe(200);
  });
});

describe('sync', () => {
  it('two devices converge; field-level merge; tombstones; isolation', async () => {
    const token = (await register('sync@x.io')).token;
    const a1 = await call('/sync', { token, body: { since: 0, changes: { tasks: [rec('t1', 100), rec('t2', 100)] } } });
    expect(a1.data.cursor).toBe(2);
    const b1 = await call('/sync', { token, body: { since: 0, changes: {} } });
    expect(b1.data.changes.tasks).toHaveLength(2);
    // B renames t1 at 300; A (stale, 200) edits the note and deletes t2.
    await call('/sync', { token, body: { since: b1.data.cursor, changes: { tasks: [{ ...rec('t1', 300, { name: 'B' }), _ft: { name: 300, deleted: 100 } }] } } });
    const a2 = await call('/sync', { token, body: { since: a1.data.cursor, changes: { tasks: [{ ...rec('t1', 200, { note: 'from A' }), _ft: { name: 100, note: 200, deleted: 100 } }, rec('t2', 400, { deleted: true })] } } });
    const byId = Object.fromEntries(a2.data.changes.tasks.map((t: any) => [t.id, t]));
    expect(byId.t1).toMatchObject({ name: 'B', note: 'from A' });
    expect(byId.t2.deleted).toBe(true);
    expect((await call('/sync', { token, body: { since: 0, changes: { hacks: [rec('x', 1)] } } })).status).toBe(400);
    const other = (await register('iso@x.io')).token;
    expect((await call('/sync', { token: other, body: { since: 0, changes: {} } })).data.changes).toEqual({});
  });

  it('ignores records older than purged tombstones', async () => {
    const { token, user } = await register('purge@x.io');
    await (env.DB as any).prepare('UPDATE users SET purged_before = 1000 WHERE id = ?').bind(user.id).run();
    const r = await call('/sync', { token, body: { since: 0, changes: { tasks: [rec('old', 500), rec('new', 2000)] } } });
    expect(r.data.changes.tasks.map((t: any) => t.id)).toEqual(['new']);
  });
});

describe('pets, timer, ranking, groups', () => {
  it('pet PUT merges event logs instead of overwriting', async () => {
    const token = (await register('pet@x.io')).token;
    const ev = (id: string, cards: string[]) => ({ id, at: 1, kind: 'pack', pack: 'bronze', paid: 'coins', cards });
    await call('/pet', { method: 'PUT', token, body: { state: { events: [ev('a', ['tomi-seed'])] } } });
    const r = await call('/pet', { method: 'PUT', token, body: { state: { events: [ev('a', ['tomi-seed']), ev('b', ['tomi-water'])] } } });
    expect(r.data.state.events.map((e: any) => e.id)).toEqual(['a', 'b']);
    expect((await call('/pet', { token })).data.state.events).toHaveLength(2);
    const rk = (await call('/ranking/pet', { token })).data;
    expect(rk.me).toEqual({ rank: 1, cards: 2 });
  });

  it('timer state: last writer wins', async () => {
    const token = (await register('timer@x.io')).token;
    await call('/timer', { method: 'PUT', token, body: { updatedAt: 200, state: { phase: 'work' } } });
    await call('/timer', { method: 'PUT', token, body: { updatedAt: 100, state: { phase: 'idle' } } });
    expect((await call('/timer', { token })).data).toEqual({ updatedAt: 200, state: { phase: 'work' } });
  });

  it('groups, messages and focus ranking', async () => {
    const lead = await register('lead@x.io');
    const mem = await register('mem@x.io');
    const now = Date.now();
    await call('/sync', { token: lead.token, body: { since: 0, changes: { pomodoros: [rec('f1', 1, { start: now - 1500e3, end: now, duration: 1500, manual: false })] } } });
    await call('/sync', { token: mem.token, body: { since: 0, changes: { pomodoros: [rec('f2', 1, { start: now - 600e3, end: now, duration: 600, manual: true })] } } });
    const g = (await call('/groups', { token: lead.token, body: { name: 'Study', description: 'd' } })).data;
    expect(g.code).toMatch(/^\d{6}$/);
    expect((await call('/groups/join', { token: mem.token, body: { code: '000000' } })).status).toBe(404);
    expect((await call('/groups/join', { token: mem.token, body: { code: g.code } })).data.membersCount).toBe(2);
    await call('/presence', { token: mem.token, body: { focusingUntil: now + 60_000 } });
    const detail = (await call(`/groups/${g.id}?tz=0`, { token: mem.token })).data;
    const m = Object.fromEntries(detail.members.map((x: any) => [x.name, x]));
    expect(m.lead.todaySeconds).toBe(1500);
    expect(m.mem.focusing).toBe(true);
    await call(`/groups/${g.id}/messages`, { token: mem.token, body: { text: 'hi' } });
    expect((await call(`/groups/${g.id}/messages`, { token: lead.token })).data[0].text).toBe('hi');
    expect((await call(`/groups/${g.id}/members/${mem.user.id}`, { token: mem.token, method: 'DELETE' })).status).toBe(403);
    expect((await call(`/groups/${g.id}/members/${mem.user.id}`, { token: lead.token, method: 'DELETE' })).status).toBe(200);
    const rk = (await call('/ranking?range=30', { token: mem.token })).data;
    expect(rk.top[0].name).toBe('lead');
    expect(rk.me.rank).toBeNull();
  });

  it('account deletion removes data', async () => {
    const { token } = await register('del@x.io');
    await call('/sync', { token, body: { since: 0, changes: { tasks: [rec('z', 1)] } } });
    expect((await call('/account', { token, method: 'DELETE' })).status).toBe(200);
    expect((await call('/sync', { token, body: { since: 0 } })).status).toBe(401);
  });
});

export { env };
