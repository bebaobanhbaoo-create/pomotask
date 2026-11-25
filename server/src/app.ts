import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import type { DB } from './db.ts';
import { hashPassword, signToken, verifyPassword, verifyToken } from './auth.ts';
import { createHash } from 'node:crypto';
import { resetEmail, resetPage, type SendMail } from './mail.ts';
import { isNewer, mergeRecords, type Versioned } from './merge.ts';

export interface AppOptions {
  db: DB;
  secret: string;
  /** Sends email (password reset). */
  sendMail?: SendMail;
  /** Public base URL of this server, used in emailed links (e.g. https://sync.example.com). */
  publicUrl?: string;
}

/** A handler result rendered as an HTML page instead of JSON. */
class Html {
  body: string;
  constructor(body: string) {
    this.body = body;
  }
}

const RESET_TTL_MS = 3600_000;
const RESET_PER_HOUR = 3;

const ENTITIES = new Set(['folders', 'projects', 'tags', 'tasks', 'subtasks', 'pomodoros', 'settings']);
const MAX_BODY = 8 * 1024 * 1024;
const MAX_GROUPS = 3;
const MAX_MEMBERS = 50;
const DAY_MS = 86_400_000;
const EXCESSIVE_DAY_SECONDS = 16 * 3600;

class HttpError extends Error {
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
  req: IncomingMessage;
  url: URL;
  body: Json;
  params: string[];
  uid: () => string;
}
type Handler = (c: Ctx) => unknown;

interface UserRow {
  id: string;
  email: string;
  pass_hash: string;
  name: string;
  avatar: string | null;
  token_version: number;
  seq: number;
}

export function createApp({ db, secret, sendMail, publicUrl }: AppOptions) {
  const routes: { method: string; re: RegExp; h: Handler }[] = [];
  const route = (method: string, path: string, h: Handler) => {
    routes.push({ method, re: new RegExp('^' + path.replace(/:[a-z]+/g, '([^/]+)') + '$'), h });
  };

  const userById = (id: string) => db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  const publicUser = (u: UserRow) => ({ id: u.id, email: u.email, name: u.name || u.email.split('@')[0], avatar: u.avatar });
  const issue = (u: UserRow) => ({ token: signToken(secret, u.id, u.token_version), user: publicUser(u) });

  const validEmail = (e: unknown): e is string => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254;
  const validPassword = (p: unknown): p is string => typeof p === 'string' && p.length >= 6 && p.length <= 18;

  // ---------- auth ----------
  route('POST', '/auth/register', ({ body }) => {
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!validEmail(email)) throw new HttpError(400, 'err_acct_format');
    if (!validPassword(body.password)) throw new HttpError(400, 'err_pwd_format');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'err_acct_exist');
    const id = randomUUID();
    db.prepare('INSERT INTO users (id, email, pass_hash, created_at) VALUES (?, ?, ?, ?)').run(id, email, hashPassword(body.password), Date.now());
    return issue(userById(id)!);
  });

  route('POST', '/auth/login', ({ body }) => {
    const email = String(body.email ?? '').trim().toLowerCase();
    const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
    if (!u || typeof body.password !== 'string' || !verifyPassword(body.password, u.pass_hash)) throw new HttpError(401, 'err_acct_or_pwd');
    return issue(u);
  });

  route('POST', '/auth/password', ({ body, uid }) => {
    const u = userById(uid())!;
    if (typeof body.oldPassword !== 'string' || !verifyPassword(body.oldPassword, u.pass_hash)) throw new HttpError(400, 'err_pwd_old');
    if (!validPassword(body.newPassword)) throw new HttpError(400, 'err_pwd_format');
    // Bump the token version: every other signed-in device is signed out.
    db.prepare('UPDATE users SET pass_hash = ?, token_version = token_version + 1 WHERE id = ?').run(hashPassword(body.newPassword), u.id);
    return issue(userById(u.id)!);
  });

  // ---------- password reset ----------
  const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

  route('POST', '/auth/forgot', async ({ body, req }) => {
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!validEmail(email)) throw new HttpError(400, 'err_acct_format');
    const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
    // Same answer whether or not the account exists (no account enumeration).
    if (!u) return { ok: true };
    const now = Date.now();
    const recent = (db.prepare('SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ? AND created_at > ?').get(u.id, now - 3600_000) as { n: number }).n;
    if (recent >= RESET_PER_HOUR) return { ok: true };
    const token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(sha256(token), u.id, now + RESET_TTL_MS, now);
    const base = (publicUrl ?? `http://${req.headers.host ?? 'localhost'}`).replace(/\/+$/, '');
    const mail = resetEmail(`${base}/reset?token=${encodeURIComponent(token)}`);
    try {
      await sendMail?.({ to: u.email, ...mail });
    } catch (e) {
      console.error('[mail] send failed', e);
      throw new HttpError(502, 'err_mail');
    }
    return { ok: true };
  });

  route('GET', '/reset', ({ url }) => new Html(resetPage(url.searchParams.get('token') ?? '')));

  route('POST', '/auth/reset', ({ body }) => {
    const token = String(body.token ?? '');
    if (!validPassword(body.password)) throw new HttpError(400, 'err_pwd_format');
    const row = db.prepare('SELECT * FROM password_resets WHERE token_hash = ?').get(sha256(token)) as { user_id: string; expires_at: number; used: number } | undefined;
    if (!row || row.used || row.expires_at < Date.now()) throw new HttpError(400, 'err_reset_token');
    db.prepare('UPDATE users SET pass_hash = ?, token_version = token_version + 1 WHERE id = ?').run(hashPassword(body.password), row.user_id);
    db.prepare('UPDATE password_resets SET used = 1 WHERE user_id = ?').run(row.user_id);
    return { ok: true };
  });

  // ---------- account ----------
  route('GET', '/account', ({ uid }) => publicUser(userById(uid())!));

  route('PATCH', '/account', ({ body, uid }) => {
    const u = userById(uid())!;
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 40) : u.name;
    let avatar = u.avatar;
    if (body.avatar === null) avatar = null;
    else if (typeof body.avatar === 'string') {
      if (!/^data:image\/(png|jpeg|webp);base64,/.test(body.avatar) || body.avatar.length > 300_000) throw new HttpError(400, 'usr_avatar_invalid');
      avatar = body.avatar;
    }
    db.prepare('UPDATE users SET name = ?, avatar = ? WHERE id = ?').run(name, avatar, u.id);
    return publicUser(userById(u.id)!);
  });

  route('DELETE', '/account', ({ uid }) => {
    db.prepare('DELETE FROM users WHERE id = ?').run(uid());
    return { ok: true };
  });

  route('DELETE', '/account/data', ({ uid }) => {
    const id = uid();
    db.prepare('DELETE FROM records WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM forest WHERE user_id = ?').run(id);
    return { ok: true };
  });

  // ---------- sync ----------
  route('POST', '/sync', ({ body, uid }) => {
    const id = uid();
    const since = Number(body.since ?? 0);
    const changes = (body.changes ?? {}) as Record<string, unknown>;
    const getRec = db.prepare('SELECT updated_at, data FROM records WHERE user_id = ? AND entity = ? AND id = ?');
    const upsert = db.prepare(
      `INSERT INTO records (user_id, entity, id, updated_at, seq, data) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, entity, id) DO UPDATE SET updated_at = excluded.updated_at, seq = excluded.seq, data = excluded.data`,
    );
    db.exec('BEGIN IMMEDIATE');
    try {
      const urow = db.prepare('SELECT seq, purged_before FROM users WHERE id = ?').get(id) as { seq: number; purged_before: number };
      let seq = urow.seq;
      const purgedBefore = urow.purged_before;
      for (const [entity, rows] of Object.entries(changes)) {
        if (!ENTITIES.has(entity) || !Array.isArray(rows)) throw new HttpError(400, 'bad_entity');
        for (const r of rows as Json[]) {
          if (typeof r?.id !== 'string' || typeof r.updatedAt !== 'number' || r.id.length > 64) throw new HttpError(400, 'bad_record');
          const cur = getRec.get(id, entity, r.id) as { updated_at: number; data: string } | undefined;
          let next = r as Versioned;
          if (cur) {
            // Field-level last-writer-wins; ties keep the stored value.
            const stored = JSON.parse(cur.data) as Versioned;
            next = mergeRecords(stored, next);
            if (!isNewer(next, stored)) continue;
          } else if (r.updatedAt < purgedBefore) {
            // A record older than purged tombstones may be one we deleted: ignore it.
            continue;
          }
          seq++;
          upsert.run(id, entity, r.id, next.updatedAt, seq, JSON.stringify(next));
        }
      }
      db.prepare('UPDATE users SET seq = ? WHERE id = ?').run(seq, id);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    const rows = db.prepare('SELECT entity, data, seq FROM records WHERE user_id = ? AND seq > ? ORDER BY seq').all(id, since) as { entity: string; data: string; seq: number }[];
    const out: Record<string, unknown[]> = {};
    for (const r of rows) (out[r.entity] ??= []).push(JSON.parse(r.data));
    const cursor = (db.prepare('SELECT seq FROM users WHERE id = ?').get(id) as { seq: number }).seq;
    return { cursor, changes: out };
  });

  // ---------- forest ----------
  route('GET', '/forest', ({ uid }) => {
    const row = db.prepare('SELECT data, updated_at FROM forest WHERE user_id = ?').get(uid()) as { data: string; updated_at: number } | undefined;
    return row ? { updatedAt: row.updated_at, state: JSON.parse(row.data) } : { updatedAt: 0, state: null };
  });

  route('PUT', '/forest', ({ body, uid }) => {
    const updatedAt = Number(body.updatedAt);
    if (!Number.isFinite(updatedAt) || typeof body.state !== 'object') throw new HttpError(400, 'bad_forest');
    const cur = db.prepare('SELECT updated_at FROM forest WHERE user_id = ?').get(uid()) as { updated_at: number } | undefined;
    if (!cur || cur.updated_at < updatedAt) {
      db.prepare('INSERT INTO forest (user_id, updated_at, data) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET updated_at = excluded.updated_at, data = excluded.data').run(
        uid(),
        updatedAt,
        JSON.stringify(body.state),
      );
    }
    return { ok: true };
  });

  // ---------- presence / focus stats ----------
  route('POST', '/presence', ({ body, uid }) => {
    const until = Number(body.focusingUntil ?? 0);
    db.prepare('INSERT INTO presence (user_id, focusing_until) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET focusing_until = excluded.focusing_until').run(uid(), until);
    return { ok: true };
  });

  /** Sum of non-deleted focus seconds per user with end in [from, to). */
  const focusSeconds = (userIds: string[], from: number, to: number, includeManual = true) => {
    const m = new Map<string, number>(userIds.map((u) => [u, 0]));
    if (!userIds.length) return m;
    const q = db.prepare(
      `SELECT user_id, SUM(json_extract(data, '$.duration')) AS s FROM records
       WHERE entity = 'pomodoros' AND user_id IN (${userIds.map(() => '?').join(',')})
         AND json_extract(data, '$.deleted') = 0 AND json_extract(data, '$.end') >= ? AND json_extract(data, '$.end') < ?
         ${includeManual ? '' : "AND json_extract(data, '$.manual') = 0"}
       GROUP BY user_id`,
    );
    for (const r of q.all(...userIds, from, to) as { user_id: string; s: number }[]) m.set(r.user_id, r.s ?? 0);
    return m;
  };

  /** Local midnight for a client tz offset (minutes, as Date#getTimezoneOffset). */
  const dayStart = (now: number, tz: number) => {
    const local = now - tz * 60000;
    return local - (local % DAY_MS) + tz * 60000;
  };
  const weekStart = (now: number, tz: number) => {
    const d0 = dayStart(now, tz);
    const wd = new Date(d0 - tz * 60000).getUTCDay();
    return d0 - ((wd + 6) % 7) * DAY_MS;
  };

  // ---------- ranking (hourly cache) ----------
  let rankCache: { at: number; data: Record<string, { uid: string; seconds: number }[]> } | null = null;
  const computeRanking = () => {
    const now = Date.now();
    if (rankCache && now - rankCache.at < 3600_000) return rankCache.data;
    const rows = db
      .prepare(
        `SELECT user_id, CAST(json_extract(data, '$.end') / 86400000 AS INTEGER) AS day, SUM(json_extract(data, '$.duration')) AS s
         FROM records WHERE entity = 'pomodoros' AND json_extract(data, '$.deleted') = 0 AND json_extract(data, '$.manual') = 0
         GROUP BY user_id, day`,
      )
      .all() as { user_id: string; day: number; s: number }[];
    const since30 = Math.floor((now - 30 * DAY_MS) / DAY_MS);
    const all = new Map<string, number>();
    const last30 = new Map<string, number>();
    for (const r of rows) {
      if (r.s > EXCESSIVE_DAY_SECONDS) continue;
      all.set(r.user_id, (all.get(r.user_id) ?? 0) + r.s);
      if (r.day >= since30) last30.set(r.user_id, (last30.get(r.user_id) ?? 0) + r.s);
    }
    const sorted = (m: Map<string, number>) => [...m].map(([uid, seconds]) => ({ uid, seconds })).sort((a, b) => b.seconds - a.seconds);
    rankCache = { at: now, data: { '30': sorted(last30), all: sorted(all) } };
    return rankCache.data;
  };

  route('GET', '/ranking', ({ url, uid }) => {
    const range = url.searchParams.get('range') === 'all' ? 'all' : '30';
    const list = computeRanking()[range];
    const me = uid();
    const myIdx = list.findIndex((r) => r.uid === me);
    const top = list.slice(0, 100).map((r, i) => {
      const u = userById(r.uid);
      return { rank: i + 1, name: u ? publicUser(u).name : '?', avatar: u?.avatar ?? null, seconds: r.seconds, me: r.uid === me };
    });
    return { top, me: myIdx >= 0 ? { rank: myIdx + 1, seconds: list[myIdx].seconds } : { rank: null, seconds: 0 }, updatedAt: rankCache?.at };
  });

  // ---------- forest ranking (total sunlight collected, hourly cache) ----------
  let forestCache: { at: number; list: { uid: string; grams: number }[] } | null = null;
  route('GET', '/ranking/forest', ({ uid }) => {
    const now = Date.now();
    if (!forestCache || now - forestCache.at >= 3600_000) {
      const rows = db.prepare(`SELECT user_id, CAST(json_extract(data, '$.collected') AS INTEGER) AS g FROM forest WHERE g > 0 ORDER BY g DESC`).all() as { user_id: string; g: number }[];
      forestCache = { at: now, list: rows.map((r) => ({ uid: r.user_id, grams: r.g })) };
    }
    const me = uid();
    const list = forestCache.list;
    const idx = list.findIndex((r) => r.uid === me);
    const top = list.slice(0, 100).map((r, i) => {
      const u = userById(r.uid);
      return { rank: i + 1, name: u ? publicUser(u).name : '?', avatar: u?.avatar ?? null, grams: r.grams, me: r.uid === me };
    });
    return { top, me: idx >= 0 ? { rank: idx + 1, grams: list[idx].grams } : { rank: null, grams: 0 }, updatedAt: forestCache.at };
  });

  // ---------- groups ----------
  interface GroupRow {
    id: string;
    code: string;
    name: string;
    description: string;
    private: number;
    leader_id: string;
    created_at: number;
    updated_at: number;
  }
  const groupById = (id: string) => db.prepare('SELECT * FROM groups WHERE id = ?').get(id) as GroupRow | undefined;
  const memberIds = (gid: string) => (db.prepare('SELECT user_id FROM group_members WHERE group_id = ? ORDER BY joined_at').all(gid) as { user_id: string }[]).map((r) => r.user_id);
  const isMember = (gid: string, u: string) => !!db.prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?').get(gid, u);
  const groupSummary = (g: GroupRow) => {
    const ids = memberIds(g.id);
    const total = focusSeconds(ids, 0, Number.MAX_SAFE_INTEGER);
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
  };
  const newCode = () => {
    for (;;) {
      const code = String(100000 + (randomBytes(4).readUInt32BE() % 900000));
      if (!db.prepare('SELECT 1 FROM groups WHERE code = ?').get(code)) return code;
    }
  };
  const myGroupCount = (u: string) => (db.prepare('SELECT COUNT(*) AS n FROM group_members WHERE user_id = ?').get(u) as { n: number }).n;
  const requireGroup = (gid: string, u: string) => {
    const g = groupById(gid);
    if (!g) throw new HttpError(404, 'grp_add_group_not_exist_tip');
    if (!isMember(gid, u)) throw new HttpError(403, 'forbidden');
    return g;
  };

  route('GET', '/groups', ({ uid }) => {
    const rows = db.prepare('SELECT g.* FROM groups g JOIN group_members m ON m.group_id = g.id WHERE m.user_id = ? ORDER BY m.joined_at').all(uid()) as unknown as GroupRow[];
    return rows.map(groupSummary);
  });

  route('GET', '/groups/discover', ({ url }) => {
    const q = `%${(url.searchParams.get('q') ?? '').trim()}%`;
    const rows = db.prepare('SELECT * FROM groups WHERE private = 0 AND (name LIKE ? OR code LIKE ?) ORDER BY updated_at DESC LIMIT 50').all(q, q) as unknown as GroupRow[];
    return rows.map(groupSummary);
  });

  route('POST', '/groups', ({ body, uid }) => {
    const u = uid();
    const name = String(body.name ?? '').trim().slice(0, 40);
    if (!name) throw new HttpError(400, 'grp_create_failed');
    if (myGroupCount(u) >= MAX_GROUPS) throw new HttpError(400, 'grp_add_group_max_group_tip');
    const id = randomUUID();
    const now = Date.now();
    db.prepare('INSERT INTO groups (id, code, name, description, private, leader_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      id,
      newCode(),
      name,
      String(body.description ?? '').slice(0, 300),
      body.private ? 1 : 0,
      u,
      now,
      now,
    );
    db.prepare('INSERT INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, u, now);
    return groupSummary(groupById(id)!);
  });

  route('POST', '/groups/join', ({ body, uid }) => {
    const u = uid();
    const g = db.prepare('SELECT * FROM groups WHERE code = ? OR id = ?').get(String(body.code ?? ''), String(body.code ?? '')) as GroupRow | undefined;
    if (!g) throw new HttpError(404, 'grp_add_group_not_exist_tip');
    if (isMember(g.id, u)) return groupSummary(g);
    if (myGroupCount(u) >= MAX_GROUPS) throw new HttpError(400, 'grp_add_group_max_group_tip');
    if (memberIds(g.id).length >= MAX_MEMBERS) throw new HttpError(400, 'grp_add_group_max_user_tip');
    db.prepare('INSERT INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)').run(g.id, u, Date.now());
    return groupSummary(g);
  });

  route('GET', '/groups/:id', ({ params, uid, url }) => {
    const g = requireGroup(params[0], uid());
    const tz = Number(url.searchParams.get('tz') ?? 0);
    const now = Date.now();
    const ids = memberIds(g.id);
    const day = focusSeconds(ids, dayStart(now, tz), Number.MAX_SAFE_INTEGER);
    const week = focusSeconds(ids, weekStart(now, tz), Number.MAX_SAFE_INTEGER);
    const presence = new Map(
      (db.prepare(`SELECT user_id, focusing_until FROM presence WHERE user_id IN (${ids.map(() => '?').join(',') || "''"})`).all(...ids) as { user_id: string; focusing_until: number }[]).map(
        (r) => [r.user_id, r.focusing_until],
      ),
    );
    const members = ids.map((id) => {
      const u = userById(id)!;
      return { ...publicUser(u), email: undefined, todaySeconds: day.get(id) ?? 0, weekSeconds: week.get(id) ?? 0, focusing: (presence.get(id) ?? 0) > now, leader: id === g.leader_id };
    });
    return { ...groupSummary(g), members };
  });

  route('PATCH', '/groups/:id', ({ params, body, uid }) => {
    const g = requireGroup(params[0], uid());
    if (g.leader_id !== uid()) throw new HttpError(403, 'forbidden');
    db.prepare('UPDATE groups SET name = ?, description = ?, private = ?, updated_at = ? WHERE id = ?').run(
      typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 40) : g.name,
      typeof body.description === 'string' ? body.description.slice(0, 300) : g.description,
      body.private === undefined ? g.private : body.private ? 1 : 0,
      Date.now(),
      g.id,
    );
    return groupSummary(groupById(g.id)!);
  });

  route('POST', '/groups/:id/leave', ({ params, uid }) => {
    const u = uid();
    const g = requireGroup(params[0], u);
    db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(g.id, u);
    const rest = memberIds(g.id);
    if (!rest.length) db.prepare('DELETE FROM groups WHERE id = ?').run(g.id);
    else if (g.leader_id === u) db.prepare('UPDATE groups SET leader_id = ? WHERE id = ?').run(rest[0], g.id);
    return { ok: true };
  });

  route('DELETE', '/groups/:id/members/:uid', ({ params, uid }) => {
    const g = requireGroup(params[0], uid());
    if (g.leader_id !== uid() || params[1] === uid()) throw new HttpError(403, 'forbidden');
    db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(g.id, params[1]);
    return { ok: true };
  });

  route('GET', '/groups/:id/messages', ({ params, uid }) => {
    requireGroup(params[0], uid());
    const rows = db
      .prepare(
        `SELECT m.id, m.text, m.reply_to AS replyTo, m.created_at AS createdAt, m.user_id AS userId, u.name, u.email, u.avatar
         FROM messages m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY m.created_at DESC LIMIT 200`,
      )
      .all(params[0]) as { id: string; text: string; replyTo: string | null; createdAt: number; userId: string; name: string; email: string; avatar: string | null }[];
    return rows.reverse().map(({ email, ...r }) => ({ ...r, name: r.name || email.split('@')[0] }));
  });

  route('POST', '/groups/:id/messages', ({ params, body, uid }) => {
    requireGroup(params[0], uid());
    const text = String(body.text ?? '').trim().slice(0, 1000);
    if (!text) throw new HttpError(400, 'empty');
    const id = randomUUID();
    db.prepare('INSERT INTO messages (id, group_id, user_id, text, reply_to, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      id,
      params[0],
      uid(),
      text,
      typeof body.replyTo === 'string' ? body.replyTo : null,
      Date.now(),
    );
    return { id };
  });

  route('GET', '/health', () => ({ ok: true }));

  // ---------- dispatcher ----------
  return async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', 'content-type, authorization');
    res.setHeader('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    };
    try {
      const url = new URL(req.url ?? '/', 'http://x');
      let match: { h: Handler; params: string[] } | null = null;
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.re.exec(url.pathname);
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
        params: match.params,
        uid: () => {
          const h = req.headers.authorization ?? '';
          const t = verifyToken(secret, h.replace(/^Bearer /, ''));
          const u = t && userById(t.uid);
          if (!t || !u || u.token_version !== t.v) throw new HttpError(401, 'unauthorized');
          return u.id;
        },
      };
      const result = await match.h(ctx);
      if (result instanceof Html) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' }).end(result.body);
        return;
      }
      send(200, result ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) send(e.status, { error: e.code });
      else {
        console.error(e);
        send(500, { error: 'server' });
      }
    }
  };
}

function readJson(req: IncomingMessage): Promise<Json> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'too_large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' ? v : {});
      } catch {
        reject(new HttpError(400, 'bad_json'));
      }
    });
    req.on('error', reject);
  });
}
