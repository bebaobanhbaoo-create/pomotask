/**
 * Pomotask API on Cloudflare Workers + D1. Mounted under /api by index.ts.
 * Same protocol as the original Node server: offline-first sync with
 * field-level last-writer-wins merge, account, pets, ranking, groups,
 * password reset, timer sharing and web push scheduling.
 */
import { isNewer, mergeRecords, type Versioned } from '../../client/src/core/merge';
import { collection, mergePet, type PetState } from '../../client/src/core/pet/engine';
import { hashPassword, randomBytes, b64url, sha256Hex, signToken, uuid, verifyPassword, verifyToken } from './crypto';
import type { VapidKeys } from './push';
import { resetEmail, resetPage, sendMail } from './mail';
import { createConnectorToken, listConnectorTokens, revokeConnectorToken } from './mcp';

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  TOKEN_SECRET: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_JWK?: string;
  VAPID_SUBJECT?: string;
  PBKDF2_ITERATIONS?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  PUBLIC_URL?: string;
  DESKTOP_VERSION?: string;
  DESKTOP_DOWNLOAD_URL?: string;
}

const ENTITIES = new Set(['folders', 'projects', 'tags', 'tasks', 'subtasks', 'pomodoros', 'settings']);
const MAX_BODY = 8 * 1024 * 1024;
const MAX_GROUPS = 3;
const MAX_MEMBERS = 50;
const DAY_MS = 86_400_000;
const EXCESSIVE_DAY_SECONDS = 16 * 3600;
const RESET_TTL_MS = 3600_000;
const RESET_PER_HOUR = 3;
const LOGIN_WINDOW_MS = 15 * 60_000;
const LOGIN_MAX_PER_EMAIL = 10;
const LOGIN_MAX_PER_IP = 30;

export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

type Json = Record<string, unknown>;
interface Ctx {
  req: Request;
  url: URL;
  body: Json;
  params: string[];
  env: Env;
  uid: () => Promise<string>;
  ip: string;
}
type Handler = (c: Ctx) => unknown | Promise<unknown>;

interface UserRow {
  id: string;
  email: string;
  pass_hash: string;
  name: string;
  avatar: string | null;
  token_version: number;
  seq: number;
  purged_before: number;
}

class Html {
  body: string;
  constructor(body: string) {
    this.body = body;
  }
}

const routes: { method: string; re: RegExp; h: Handler }[] = [];
const route = (method: string, path: string, h: Handler) => routes.push({ method, re: new RegExp('^' + path.replace(/:[a-z]+/g, '([^/]+)') + '$'), h });

const q = (env: Env, sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args);
const one = <T>(env: Env, sql: string, ...args: unknown[]) => q(env, sql, ...args).first<T>();
const all = async <T>(env: Env, sql: string, ...args: unknown[]) => (await q(env, sql, ...args).all<T>()).results;
const run = (env: Env, sql: string, ...args: unknown[]) => q(env, sql, ...args).run();

const userById = (env: Env, id: string) => one<UserRow>(env, 'SELECT * FROM users WHERE id = ?', id);
const publicUser = (u: UserRow) => ({ id: u.id, email: u.email, name: u.name || u.email.split('@')[0], avatar: u.avatar });
const issue = async (env: Env, u: UserRow) => ({ token: await signToken(env.TOKEN_SECRET, u.id, u.token_version), user: publicUser(u) });
const iterations = (env: Env) => Math.min(100_000, Math.max(10_000, Number(env.PBKDF2_ITERATIONS ?? 25_000)));

const validEmail = (e: unknown): e is string => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254;
const validPassword = (p: unknown): p is string => typeof p === 'string' && p.length >= 6 && p.length <= 18;

// ---------------- auth ----------------

async function tooManyFailures(env: Env, email: string, ip: string) {
  const since = Date.now() - LOGIN_WINDOW_MS;
  const byEmail = await one<{ n: number }>(env, 'SELECT COUNT(*) AS n FROM login_failures WHERE key = ? AND at > ?', 'e:' + email, since);
  const byIp = await one<{ n: number }>(env, 'SELECT COUNT(*) AS n FROM login_failures WHERE key = ? AND at > ?', 'i:' + ip, since);
  return (byEmail?.n ?? 0) >= LOGIN_MAX_PER_EMAIL || (byIp?.n ?? 0) >= LOGIN_MAX_PER_IP;
}

route('POST', '/auth/register', async ({ body, env }) => {
  const email = String(body.email ?? '').trim().toLowerCase();
  if (!validEmail(email)) throw new HttpError(400, 'err_acct_format');
  if (!validPassword(body.password)) throw new HttpError(400, 'err_pwd_format');
  if (await one(env, 'SELECT 1 AS x FROM users WHERE email = ?', email)) throw new HttpError(409, 'err_acct_exist');
  const id = uuid();
  await run(env, 'INSERT INTO users (id, email, pass_hash, created_at) VALUES (?, ?, ?, ?)', id, email, await hashPassword(body.password, iterations(env)), Date.now());
  return issue(env, (await userById(env, id))!);
});

route('POST', '/auth/login', async ({ body, env, ip }) => {
  const email = String(body.email ?? '').trim().toLowerCase();
  if (await tooManyFailures(env, email, ip)) throw new HttpError(429, 'err_too_many');
  const u = await one<UserRow>(env, 'SELECT * FROM users WHERE email = ?', email);
  if (!u || typeof body.password !== 'string' || !(await verifyPassword(body.password, u.pass_hash))) {
    const now = Date.now();
    await env.DB.batch([q(env, 'INSERT INTO login_failures (key, at) VALUES (?, ?)', 'e:' + email, now), q(env, 'INSERT INTO login_failures (key, at) VALUES (?, ?)', 'i:' + ip, now)]);
    throw new HttpError(401, 'err_acct_or_pwd');
  }
  await run(env, 'DELETE FROM login_failures WHERE key = ?', 'e:' + email);
  return issue(env, u);
});

route('POST', '/auth/password', async ({ body, env, uid }) => {
  const u = (await userById(env, await uid()))!;
  if (typeof body.oldPassword !== 'string' || !(await verifyPassword(body.oldPassword, u.pass_hash))) throw new HttpError(400, 'err_pwd_old');
  if (!validPassword(body.newPassword)) throw new HttpError(400, 'err_pwd_format');
  // Bump the token version: every other signed-in device is signed out.
  await run(env, 'UPDATE users SET pass_hash = ?, token_version = token_version + 1 WHERE id = ?', await hashPassword(body.newPassword, iterations(env)), u.id);
  return issue(env, (await userById(env, u.id))!);
});

route('POST', '/auth/forgot', async ({ body, env, url }) => {
  const email = String(body.email ?? '').trim().toLowerCase();
  if (!validEmail(email)) throw new HttpError(400, 'err_acct_format');
  const u = await one<UserRow>(env, 'SELECT * FROM users WHERE email = ?', email);
  // Same answer whether or not the account exists (no account enumeration).
  if (!u) return { ok: true };
  const now = Date.now();
  const recent = await one<{ n: number }>(env, 'SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ? AND created_at > ?', u.id, now - 3600_000);
  if ((recent?.n ?? 0) >= RESET_PER_HOUR) return { ok: true };
  const token = b64url(randomBytes(32));
  await run(env, 'INSERT INTO password_resets (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)', await sha256Hex(token), u.id, now + RESET_TTL_MS, now);
  const base = (env.PUBLIC_URL ?? url.origin).replace(/\/+$/, '');
  try {
    await sendMail(env, { to: u.email, ...resetEmail(`${base}/api/reset?token=${encodeURIComponent(token)}`) });
  } catch (e) {
    console.error('mail failed', e);
    throw new HttpError(502, 'err_mail');
  }
  return { ok: true };
});

route('GET', '/reset', ({ url }) => new Html(resetPage(url.searchParams.get('token') ?? '')));

route('POST', '/auth/reset', async ({ body, env }) => {
  const token = String(body.token ?? '');
  if (!validPassword(body.password)) throw new HttpError(400, 'err_pwd_format');
  const row = await one<{ user_id: string; expires_at: number; used: number }>(env, 'SELECT * FROM password_resets WHERE token_hash = ?', await sha256Hex(token));
  if (!row || row.used || row.expires_at < Date.now()) throw new HttpError(400, 'err_reset_token');
  await env.DB.batch([
    q(env, 'UPDATE users SET pass_hash = ?, token_version = token_version + 1 WHERE id = ?', await hashPassword(body.password, iterations(env)), row.user_id),
    q(env, 'UPDATE password_resets SET used = 1 WHERE user_id = ?', row.user_id),
  ]);
  return { ok: true };
});

// ---------------- account ----------------

route('GET', '/account', async ({ env, uid }) => publicUser((await userById(env, await uid()))!));

route('PATCH', '/account', async ({ body, env, uid }) => {
  const u = (await userById(env, await uid()))!;
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 40) : u.name;
  let avatar = u.avatar;
  if (body.avatar === null) avatar = null;
  else if (typeof body.avatar === 'string') {
    if (!/^data:image\/(png|jpeg|webp);base64,/.test(body.avatar) || body.avatar.length > 300_000) throw new HttpError(400, 'usr_avatar_invalid');
    avatar = body.avatar;
  }
  await run(env, 'UPDATE users SET name = ?, avatar = ? WHERE id = ?', name, avatar, u.id);
  return publicUser((await userById(env, u.id))!);
});

route('DELETE', '/account', async ({ env, uid }) => {
  await run(env, 'DELETE FROM users WHERE id = ?', await uid());
  return { ok: true };
});

route('DELETE', '/account/data', async ({ env, uid }) => {
  const id = await uid();
  await env.DB.batch([q(env, 'DELETE FROM records WHERE user_id = ?', id), q(env, 'DELETE FROM pets WHERE user_id = ?', id), q(env, 'DELETE FROM timers WHERE user_id = ?', id)]);
  return { ok: true };
});

// ---------------- sync ----------------

route('POST', '/sync', async ({ body, env, uid }) => {
  const id = await uid();
  const since = Number(body.since ?? 0);
  const changes = (body.changes ?? {}) as Record<string, unknown>;
  const user = (await userById(env, id))!;
  const writes: D1PreparedStatement[] = [];
  for (const [entity, rows] of Object.entries(changes)) {
    if (!ENTITIES.has(entity) || !Array.isArray(rows)) throw new HttpError(400, 'bad_entity');
    for (const r of rows as Versioned[]) {
      if (typeof r?.id !== 'string' || typeof r.updatedAt !== 'number' || r.id.length > 64) throw new HttpError(400, 'bad_record');
      const cur = await one<{ data: string }>(env, 'SELECT data FROM records WHERE user_id = ? AND entity = ? AND id = ?', id, entity, r.id);
      let next = r;
      if (cur) {
        // Field-level last-writer-wins; ties keep the stored value.
        const stored = JSON.parse(cur.data) as Versioned;
        next = mergeRecords(stored, r);
        if (!isNewer(next, stored)) continue;
      } else if (r.updatedAt < user.purged_before) {
        // Older than purged tombstones: may be something we deleted long ago.
        continue;
      }
      // seq is allocated inside the same atomic batch, so it is strictly increasing.
      writes.push(q(env, 'UPDATE users SET seq = seq + 1 WHERE id = ?', id));
      writes.push(
        q(
          env,
          `INSERT INTO records (user_id, entity, id, updated_at, seq, data) VALUES (?, ?, ?, ?, (SELECT seq FROM users WHERE id = ?), ?)
           ON CONFLICT(user_id, entity, id) DO UPDATE SET updated_at = excluded.updated_at, seq = excluded.seq, data = excluded.data`,
          id,
          entity,
          r.id,
          next.updatedAt,
          id,
          JSON.stringify(next),
        ),
      );
    }
  }
  if (writes.length) await env.DB.batch(writes);
  const out: Record<string, unknown[]> = {};
  for (const r of await all<{ entity: string; data: string }>(env, 'SELECT entity, data FROM records WHERE user_id = ? AND seq > ? ORDER BY seq', id, since)) {
    (out[r.entity] ??= []).push(JSON.parse(r.data));
  }
  const cursor = (await one<{ seq: number }>(env, 'SELECT seq FROM users WHERE id = ?', id))!.seq;
  return { cursor, changes: out };
});

// ---------------- pets (event log, merged so nothing is lost or doubled) ----------------

const MAX_PET_EVENTS = 20000;

route('GET', '/pet', async ({ env, uid }) => {
  const row = await one<{ data: string; updated_at: number }>(env, 'SELECT data, updated_at FROM pets WHERE user_id = ?', await uid());
  return row ? { updatedAt: row.updated_at, state: JSON.parse(row.data) as PetState } : { updatedAt: 0, state: null };
});

route('PUT', '/pet', async ({ body, env, uid }) => {
  const id = await uid();
  const sent = body.state as PetState | undefined;
  if (!sent || typeof sent !== 'object' || !Array.isArray(sent.events)) throw new HttpError(400, 'bad_pet');
  if (sent.events.length > MAX_PET_EVENTS) throw new HttpError(400, 'too_many_events');
  const row = await one<{ data: string }>(env, 'SELECT data FROM pets WHERE user_id = ?', id);
  const merged = mergePet(row ? (JSON.parse(row.data) as PetState) : null, sent);
  const now = Date.now();
  await run(
    env,
    'INSERT INTO pets (user_id, updated_at, cards, data) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET updated_at = excluded.updated_at, cards = excluded.cards, data = excluded.data',
    id,
    now,
    collection(merged).distinct,
    JSON.stringify(merged),
  );
  return { updatedAt: now, state: merged };
});

// ---------------- connector keys (for AI assistants over MCP) ----------------

route('GET', '/connectors', async ({ env, uid }) => {
  const rows = await listConnectorTokens(env, await uid());
  return { tokens: rows.map((r) => ({ id: r.token_hash, name: r.name, createdAt: r.created_at, lastUsedAt: r.last_used_at })) };
});

route('POST', '/connectors', async ({ body, env, uid }) => {
  const id = await uid();
  const rows = await listConnectorTokens(env, id);
  if (rows.length >= 5) throw new HttpError(400, 'too_many_connectors');
  const token = await createConnectorToken(env, id, typeof body.name === 'string' ? body.name : '');
  // Shown once: only its hash is kept.
  return { token };
});

route('DELETE', '/connectors/:id', async ({ params, env, uid }) => {
  await revokeConnectorToken(env, await uid(), params[0]);
  return { ok: true };
});

// ---------------- shared timer (live across devices) ----------------

route('GET', '/timer', async ({ env, uid }) => {
  const row = await one<{ data: string; updated_at: number }>(env, 'SELECT data, updated_at FROM timers WHERE user_id = ?', await uid());
  return row ? { updatedAt: row.updated_at, state: JSON.parse(row.data) } : { updatedAt: 0, state: null };
});

route('PUT', '/timer', async ({ body, env, uid }) => {
  const id = await uid();
  const updatedAt = Number(body.updatedAt);
  if (!Number.isFinite(updatedAt) || typeof body.state !== 'object') throw new HttpError(400, 'bad_timer');
  // Last writer wins.
  await run(
    env,
    'INSERT INTO timers (user_id, updated_at, data) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET updated_at = excluded.updated_at, data = excluded.data WHERE excluded.updated_at > timers.updated_at',
    id,
    updatedAt,
    JSON.stringify(body.state),
  );
  return { ok: true };
});

// ---------------- presence / focus stats ----------------

route('POST', '/presence', async ({ body, env, uid }) => {
  await run(env, 'INSERT INTO presence (user_id, focusing_until) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET focusing_until = excluded.focusing_until', await uid(), Number(body.focusingUntil ?? 0));
  return { ok: true };
});

async function focusSeconds(env: Env, userIds: string[], from: number, to: number) {
  const m = new Map<string, number>(userIds.map((u) => [u, 0]));
  if (!userIds.length) return m;
  const rows = await all<{ user_id: string; s: number }>(
    env,
    `SELECT user_id, SUM(json_extract(data, '$.duration')) AS s FROM records
     WHERE entity = 'pomodoros' AND user_id IN (${userIds.map(() => '?').join(',')})
       AND json_extract(data, '$.deleted') = 0 AND json_extract(data, '$.end') >= ? AND json_extract(data, '$.end') < ?
     GROUP BY user_id`,
    ...userIds,
    from,
    to,
  );
  for (const r of rows) m.set(r.user_id, r.s ?? 0);
  return m;
}

const dayStart = (now: number, tz: number) => {
  const local = now - tz * 60000;
  return local - (local % DAY_MS) + tz * 60000;
};
const weekStart = (now: number, tz: number) => {
  const d0 = dayStart(now, tz);
  const wd = new Date(d0 - tz * 60000).getUTCDay();
  return d0 - ((wd + 6) % 7) * DAY_MS;
};

// ---------------- ranking ----------------

route('GET', '/ranking', async ({ url, env, uid }) => {
  const me = await uid();
  const range = url.searchParams.get('range') === 'all' ? 'all' : '30';
  const rows = await all<{ user_id: string; day: number; s: number }>(
    env,
    `SELECT user_id, CAST(json_extract(data, '$.end') / 86400000 AS INTEGER) AS day, SUM(json_extract(data, '$.duration')) AS s
     FROM records WHERE entity = 'pomodoros' AND json_extract(data, '$.deleted') = 0 AND json_extract(data, '$.manual') = 0
     ${range === '30' ? 'AND json_extract(data, \'$.end\') >= ?' : ''}
     GROUP BY user_id, day`,
    ...(range === '30' ? [Date.now() - 30 * DAY_MS] : []),
  );
  const totals = new Map<string, number>();
  for (const r of rows) if (r.s <= EXCESSIVE_DAY_SECONDS) totals.set(r.user_id, (totals.get(r.user_id) ?? 0) + r.s);
  const list = [...totals].map(([u, seconds]) => ({ uid: u, seconds })).sort((a, b) => b.seconds - a.seconds);
  const idx = list.findIndex((r) => r.uid === me);
  const top = [];
  for (const [i, r] of list.slice(0, 100).entries()) {
    const u = await userById(env, r.uid);
    top.push({ rank: i + 1, name: u ? publicUser(u).name : '?', avatar: u?.avatar ?? null, seconds: r.seconds, me: r.uid === me });
  }
  return { top, me: idx >= 0 ? { rank: idx + 1, seconds: list[idx].seconds } : { rank: null, seconds: 0 } };
});

route('GET', '/ranking/pet', async ({ env, uid }) => {
  const me = await uid();
  const list = await all<{ user_id: string; cards: number }>(env, 'SELECT user_id, cards FROM pets WHERE cards > 0 ORDER BY cards DESC');
  const idx = list.findIndex((r) => r.user_id === me);
  const top = [];
  for (const [i, r] of list.slice(0, 100).entries()) {
    const u = await userById(env, r.user_id);
    top.push({ rank: i + 1, name: u ? publicUser(u).name : '?', avatar: u?.avatar ?? null, cards: r.cards, me: r.user_id === me });
  }
  return { top, me: idx >= 0 ? { rank: idx + 1, cards: list[idx].cards } : { rank: null, cards: 0 } };
});

// ---------------- groups ----------------

interface GroupRow {
  id: string;
  code: string;
  name: string;
  description: string;
  private: number;
  leader_id: string;
  updated_at: number;
}
const groupById = (env: Env, id: string) => one<GroupRow>(env, 'SELECT * FROM groups WHERE id = ?', id);
const memberIds = async (env: Env, gid: string) => (await all<{ user_id: string }>(env, 'SELECT user_id FROM group_members WHERE group_id = ? ORDER BY joined_at', gid)).map((r) => r.user_id);
const isMember = async (env: Env, gid: string, u: string) => !!(await one(env, 'SELECT 1 AS x FROM group_members WHERE group_id = ? AND user_id = ?', gid, u));
async function groupSummary(env: Env, g: GroupRow) {
  const ids = await memberIds(env, g.id);
  const total = await focusSeconds(env, ids, 0, Number.MAX_SAFE_INTEGER);
  return {
    id: g.id,
    code: g.code,
    name: g.name,
    description: g.description,
    private: !!g.private,
    leaderId: g.leader_id,
    membersCount: ids.length,
    totalSeconds: [...total.values()].reduce((a, b) => a + b, 0),
    updatedAt: g.updated_at,
  };
}
async function newCode(env: Env) {
  for (;;) {
    const n = new DataView(randomBytes(4).buffer).getUint32(0);
    const code = String(100000 + (n % 900000));
    if (!(await one(env, 'SELECT 1 AS x FROM groups WHERE code = ?', code))) return code;
  }
}
const myGroupCount = async (env: Env, u: string) => (await one<{ n: number }>(env, 'SELECT COUNT(*) AS n FROM group_members WHERE user_id = ?', u))!.n;
async function requireGroup(env: Env, gid: string, u: string) {
  const g = await groupById(env, gid);
  if (!g) throw new HttpError(404, 'grp_add_group_not_exist_tip');
  if (!(await isMember(env, gid, u))) throw new HttpError(403, 'forbidden');
  return g;
}

route('GET', '/groups', async ({ env, uid }) => {
  const rows = await all<GroupRow>(env, 'SELECT g.* FROM groups g JOIN group_members m ON m.group_id = g.id WHERE m.user_id = ? ORDER BY m.joined_at', await uid());
  return Promise.all(rows.map((g) => groupSummary(env, g)));
});

route('GET', '/groups/discover', async ({ url, env, uid }) => {
  await uid();
  const s = `%${(url.searchParams.get('q') ?? '').trim()}%`;
  const rows = await all<GroupRow>(env, 'SELECT * FROM groups WHERE private = 0 AND (name LIKE ? OR code LIKE ?) ORDER BY updated_at DESC LIMIT 50', s, s);
  return Promise.all(rows.map((g) => groupSummary(env, g)));
});

route('POST', '/groups', async ({ body, env, uid }) => {
  const u = await uid();
  const name = String(body.name ?? '').trim().slice(0, 40);
  if (!name) throw new HttpError(400, 'grp_create_failed');
  if ((await myGroupCount(env, u)) >= MAX_GROUPS) throw new HttpError(400, 'grp_add_group_max_group_tip');
  const id = uuid();
  const now = Date.now();
  await env.DB.batch([
    q(env, 'INSERT INTO groups (id, code, name, description, private, leader_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, await newCode(env), name, String(body.description ?? '').slice(0, 300), body.private ? 1 : 0, u, now, now),
    q(env, 'INSERT INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)', id, u, now),
  ]);
  return groupSummary(env, (await groupById(env, id))!);
});

route('POST', '/groups/join', async ({ body, env, uid }) => {
  const u = await uid();
  const code = String(body.code ?? '');
  const g = await one<GroupRow>(env, 'SELECT * FROM groups WHERE code = ? OR id = ?', code, code);
  if (!g) throw new HttpError(404, 'grp_add_group_not_exist_tip');
  if (await isMember(env, g.id, u)) return groupSummary(env, g);
  if ((await myGroupCount(env, u)) >= MAX_GROUPS) throw new HttpError(400, 'grp_add_group_max_group_tip');
  if ((await memberIds(env, g.id)).length >= MAX_MEMBERS) throw new HttpError(400, 'grp_add_group_max_user_tip');
  await run(env, 'INSERT INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)', g.id, u, Date.now());
  return groupSummary(env, g);
});

route('GET', '/groups/:id', async ({ params, env, uid, url }) => {
  const g = await requireGroup(env, params[0], await uid());
  const tz = Number(url.searchParams.get('tz') ?? 0);
  const now = Date.now();
  const ids = await memberIds(env, g.id);
  const day = await focusSeconds(env, ids, dayStart(now, tz), Number.MAX_SAFE_INTEGER);
  const week = await focusSeconds(env, ids, weekStart(now, tz), Number.MAX_SAFE_INTEGER);
  const pres = await all<{ user_id: string; focusing_until: number }>(env, `SELECT user_id, focusing_until FROM presence WHERE user_id IN (${ids.map(() => '?').join(',')})`, ...ids);
  const presence = new Map(pres.map((r) => [r.user_id, r.focusing_until]));
  const members = [];
  for (const mid of ids) {
    const u = (await userById(env, mid))!;
    const p = publicUser(u);
    members.push({ id: p.id, name: p.name, avatar: p.avatar, todaySeconds: day.get(mid) ?? 0, weekSeconds: week.get(mid) ?? 0, focusing: (presence.get(mid) ?? 0) > now, leader: mid === g.leader_id });
  }
  return { ...(await groupSummary(env, g)), members };
});

route('PATCH', '/groups/:id', async ({ params, body, env, uid }) => {
  const me = await uid();
  const g = await requireGroup(env, params[0], me);
  if (g.leader_id !== me) throw new HttpError(403, 'forbidden');
  await run(
    env,
    'UPDATE groups SET name = ?, description = ?, private = ?, updated_at = ? WHERE id = ?',
    typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 40) : g.name,
    typeof body.description === 'string' ? body.description.slice(0, 300) : g.description,
    body.private === undefined ? g.private : body.private ? 1 : 0,
    Date.now(),
    g.id,
  );
  return groupSummary(env, (await groupById(env, g.id))!);
});

route('POST', '/groups/:id/leave', async ({ params, env, uid }) => {
  const u = await uid();
  const g = await requireGroup(env, params[0], u);
  await run(env, 'DELETE FROM group_members WHERE group_id = ? AND user_id = ?', g.id, u);
  const rest = await memberIds(env, g.id);
  if (!rest.length) await run(env, 'DELETE FROM groups WHERE id = ?', g.id);
  else if (g.leader_id === u) await run(env, 'UPDATE groups SET leader_id = ? WHERE id = ?', rest[0], g.id);
  return { ok: true };
});

route('DELETE', '/groups/:id/members/:uid', async ({ params, env, uid }) => {
  const me = await uid();
  const g = await requireGroup(env, params[0], me);
  if (g.leader_id !== me || params[1] === me) throw new HttpError(403, 'forbidden');
  await run(env, 'DELETE FROM group_members WHERE group_id = ? AND user_id = ?', g.id, params[1]);
  return { ok: true };
});

route('GET', '/groups/:id/messages', async ({ params, env, uid }) => {
  await requireGroup(env, params[0], await uid());
  const rows = await all<{ id: string; text: string; replyTo: string | null; createdAt: number; userId: string; name: string; email: string; avatar: string | null }>(
    env,
    `SELECT m.id, m.text, m.reply_to AS replyTo, m.created_at AS createdAt, m.user_id AS userId, u.name, u.email, u.avatar
     FROM messages m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY m.created_at DESC LIMIT 200`,
    params[0],
  );
  return rows.reverse().map(({ email, ...r }) => ({ ...r, name: r.name || email.split('@')[0] }));
});

route('POST', '/groups/:id/messages', async ({ params, body, env, uid }) => {
  const me = await uid();
  await requireGroup(env, params[0], me);
  const text = String(body.text ?? '').trim().slice(0, 1000);
  if (!text) throw new HttpError(400, 'empty');
  const id = uuid();
  await run(env, 'INSERT INTO messages (id, group_id, user_id, text, reply_to, created_at) VALUES (?, ?, ?, ?, ?, ?)', id, params[0], me, text, typeof body.replyTo === 'string' ? body.replyTo : null, Date.now());
  return { id };
});

// ---------------- web push ----------------

route('GET', '/push/key', ({ env }) => {
  if (!env.VAPID_PUBLIC_KEY) throw new HttpError(501, 'push_disabled');
  return { publicKey: env.VAPID_PUBLIC_KEY };
});

route('POST', '/push/subscribe', async ({ body, env, uid }) => {
  const u = await uid();
  const sub = body.subscription as { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | undefined;
  if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys.auth) throw new HttpError(400, 'bad_subscription');
  await run(
    env,
    'INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth',
    sub.endpoint,
    u,
    sub.keys.p256dh,
    sub.keys.auth,
    Date.now(),
  );
  return { ok: true };
});

route('POST', '/push/unsubscribe', async ({ body, env, uid }) => {
  await run(env, 'DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?', String(body.endpoint ?? ''), await uid());
  return { ok: true };
});

interface JobInput {
  key: string;
  at: number;
  title: string;
  body: string;
}
const validJob = (j: unknown): j is JobInput => {
  const x = j as JobInput;
  return !!x && typeof x.key === 'string' && x.key.length <= 100 && Number.isFinite(x.at) && typeof x.title === 'string' && typeof x.body === 'string';
};

/** Replace every scheduled job whose key starts with `prefix` by `jobs` (e.g. prefix "timer" or "rem:"). */
route('PUT', '/push/jobs', async ({ body, env, uid }) => {
  const u = await uid();
  const prefix = String(body.prefix ?? '');
  const jobs = Array.isArray(body.jobs) ? body.jobs : [];
  if (!prefix || jobs.length > 500 || !jobs.every(validJob)) throw new HttpError(400, 'bad_jobs');
  const stmts = [q(env, 'DELETE FROM push_jobs WHERE user_id = ? AND substr(key, 1, ?) = ?', u, prefix.length, prefix)];
  for (const j of jobs as JobInput[]) {
    if (!j.key.startsWith(prefix)) throw new HttpError(400, 'bad_jobs');
    stmts.push(q(env, 'INSERT OR REPLACE INTO push_jobs (user_id, key, at, title, body) VALUES (?, ?, ?, ?, ?)', u, j.key, Math.round(j.at), j.title.slice(0, 120), j.body.slice(0, 300)));
  }
  await env.DB.batch(stmts);
  return { ok: true };
});

route('GET', '/health', () => ({ ok: true }));

/** Latest Windows app version, for the "new version" prompt (set in wrangler.toml [vars]). */
route('GET', '/version', ({ env }) => ({ desktop: env.DESKTOP_VERSION ?? null, desktopUrl: env.DESKTOP_DOWNLOAD_URL ?? null }));

// ---------------- dispatcher ----------------

async function readJson(req: Request): Promise<Json> {
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > MAX_BODY) throw new HttpError(413, 'too_large');
  const text = await req.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'too_large');
  if (!text) return {};
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' ? v : {};
  } catch {
    throw new HttpError(400, 'bad_json');
  }
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type, authorization',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
};

/** Handle an API request; `path` is the URL path without the /api prefix. */
export async function handleApi(req: Request, env: Env, path: string): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...CORS } });
  try {
    const url = new URL(req.url);
    let match: { h: Handler; params: string[] } | null = null;
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = r.re.exec(path);
      if (m) {
        match = { h: r.h, params: m.slice(1).map(decodeURIComponent) };
        break;
      }
    }
    if (!match) throw new HttpError(404, 'not_found');
    const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readJson(req);
    const ctx: Ctx = {
      req,
      url,
      body,
      env,
      params: match.params,
      ip: req.headers.get('cf-connecting-ip') ?? 'local',
      uid: async () => {
        const t = await verifyToken(env.TOKEN_SECRET, (req.headers.get('authorization') ?? '').replace(/^Bearer /, ''));
        const u = t && (await userById(env, t.uid));
        if (!t || !u || u.token_version !== t.v) throw new HttpError(401, 'unauthorized');
        return u.id;
      },
    };
    const result = await match.h(ctx);
    if (result instanceof Html) {
      return new Response(result.body, { headers: { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' } });
    }
    return json(200, result ?? { ok: true });
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.code });
    console.error(e);
    return json(500, { error: 'server' });
  }
}

export type { VapidKeys };
