import type { Env } from './app';
import { sendPush, type Subscription, type VapidKeys } from './push';

const TOMBSTONE_TTL_MS = 180 * 86_400_000;

function vapid(env: Env): VapidKeys | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_JWK) return null;
  return { publicKey: env.VAPID_PUBLIC_KEY, privateJwk: env.VAPID_PRIVATE_JWK, subject: env.VAPID_SUBJECT ?? 'mailto:admin@example.com' };
}

interface Job {
  user_id: string;
  key: string;
  at: number;
  title: string;
  body: string;
}

/**
 * Send push jobs due within the next minute. The cron fires once per minute,
 * so each job is sent at its exact time by waiting inside the invocation.
 */
export async function sendDuePushes(env: Env, now = Date.now(), opts: { wait?: (ms: number) => Promise<void>; fetcher?: typeof fetch } = {}): Promise<number> {
  const keys = vapid(env);
  if (!keys) return 0;
  const wait = opts.wait ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const horizon = now + 60_000;
  const jobs = (await env.DB.prepare('SELECT * FROM push_jobs WHERE at <= ? ORDER BY at').bind(horizon).all<Job>()).results;
  if (!jobs.length) return 0;
  // Claim the jobs first so an overlapping run cannot send them twice.
  await env.DB.batch(jobs.map((j) => env.DB.prepare('DELETE FROM push_jobs WHERE user_id = ? AND key = ? AND at = ?').bind(j.user_id, j.key, j.at)));
  let sent = 0;
  const start = Date.now();
  for (const j of jobs) {
    const delay = j.at - (now + (Date.now() - start));
    if (delay > 0) await wait(delay);
    // Very stale jobs (e.g. the Worker was down for hours) are dropped silently.
    if (now - j.at > 6 * 3600_000) continue;
    const subs = (await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?').bind(j.user_id).all<Subscription>()).results;
    for (const s of subs) {
      try {
        const r = await sendPush(keys, s, { title: j.title, body: j.body, tag: j.key }, opts.fetcher);
        if (r.gone) await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(s.endpoint).run();
        if (r.ok) sent++;
        else console.warn('push failed', r.status);
      } catch (e) {
        console.error('push error', e);
      }
    }
  }
  return sent;
}

/** Daily housekeeping: purge old tombstones and old login-failure rows. */
export async function housekeeping(env: Env, now = Date.now()): Promise<void> {
  const cutoff = now - TOMBSTONE_TTL_MS;
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM records WHERE json_extract(data, '$.deleted') = 1 AND updated_at < ?`).bind(cutoff),
    // Pushes of records older than this are ignored by /sync (see purged_before).
    env.DB.prepare('UPDATE users SET purged_before = ? WHERE purged_before < ?').bind(cutoff, cutoff),
    env.DB.prepare('DELETE FROM login_failures WHERE at < ?').bind(now - 86_400_000),
    env.DB.prepare('DELETE FROM password_resets WHERE expires_at < ?').bind(now - 86_400_000),
  ]);
}
