import { describe, expect, it } from 'vitest';
import { b64url, fromB64url } from '../src/crypto';
import { encryptPayload, generateVapidKeys, vapidJwt } from '../src/push';
import { sendDuePushes } from '../src/cron';
import { handleApi, type Env } from '../src/app';
import { FakeD1 } from './d1';

const enc = new TextEncoder();

/** Act as the browser (user agent): create a subscription key pair. */
async function userAgent() {
  const kp = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const pub = new Uint8Array((await crypto.subtle.exportKey('raw', kp.publicKey)) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { kp, sub: { endpoint: 'https://web.push.apple.com/abc', p256dh: b64url(pub), auth: b64url(auth) }, pub, auth };
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, n * 8));
}

/** RFC 8291 decryption, as the browser does it. */
async function decrypt(body: Uint8Array, ua: Awaited<ReturnType<typeof userAgent>>) {
  const salt = body.slice(0, 16);
  const rs = new DataView(body.buffer, body.byteOffset).getUint32(16);
  const idlen = body[20];
  const asPublic = body.slice(21, 21 + idlen);
  const cipher = body.slice(21 + idlen);
  const asKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, ua.kp.privateKey, 256));
  const keyInfo = new Uint8Array([...enc.encode('WebPush: info\0'), ...ua.pub, ...asPublic]);
  const ikm = await hkdf(ua.auth, shared, keyInfo, 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, cipher));
  expect(plain[plain.length - 1]).toBe(2); // last-record delimiter
  return { rs, text: new TextDecoder().decode(plain.slice(0, -1)) };
}

describe('web push', () => {
  it('encrypts a payload the browser can decrypt (RFC 8291)', async () => {
    const ua = await userAgent();
    const body = await encryptPayload(ua.sub, enc.encode('{"title":"Hết giờ"}'));
    const out = await decrypt(body, ua);
    expect(out.rs).toBe(4096);
    expect(JSON.parse(out.text)).toEqual({ title: 'Hết giờ' });
  });

  it('signs a valid VAPID JWT for the push service origin', async () => {
    const keys = await generateVapidKeys('mailto:me@example.com');
    const jwt = await vapidJwt(keys, 'https://web.push.apple.com/abc?x=1');
    const [h, c, s] = jwt.split('.');
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(c)));
    expect(claims).toMatchObject({ aud: 'https://web.push.apple.com', sub: 'mailto:me@example.com' });
    const pub = await crypto.subtle.importKey('raw', fromB64url(keys.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, fromB64url(s), enc.encode(`${h}.${c}`))).toBe(true);
  });

  it('schedules jobs per user and sends them at the right time; prunes dead subscriptions', async () => {
    const v = await generateVapidKeys('mailto:t@example.com');
    const env: Env = { DB: new FakeD1() as unknown as D1Database, TOKEN_SECRET: 's', PBKDF2_ITERATIONS: '10000', VAPID_PUBLIC_KEY: v.publicKey, VAPID_PRIVATE_JWK: v.privateJwk, VAPID_SUBJECT: v.subject };
    const api = async (path: string, method: string, body?: unknown, token?: string) => {
      const res = await handleApi(new Request('https://x/api' + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }), env, path);
      return res.json() as Promise<any>;
    };
    const { token } = await api('/auth/register', 'POST', { email: 'p@x.io', password: 'secret1' });
    expect((await api('/push/key', 'GET')).publicKey).toBe(v.publicKey);
    const ua = await userAgent();
    const dead = await userAgent();
    await api('/push/subscribe', 'POST', { subscription: { endpoint: ua.sub.endpoint, keys: { p256dh: ua.sub.p256dh, auth: ua.sub.auth } } }, token);
    await api('/push/subscribe', 'POST', { subscription: { endpoint: 'https://gone.example/x', keys: { p256dh: dead.sub.p256dh, auth: dead.sub.auth } } }, token);
    const now = 1_000_000_000_000;
    await api('/push/jobs', 'PUT', { prefix: 'timer', jobs: [{ key: 'timer', at: now + 20_000, title: 'Pomodoro đã kết thúc', body: 'Nghỉ thôi!' }] }, token);
    await api('/push/jobs', 'PUT', { prefix: 'rem:', jobs: [{ key: 'rem:a', at: now + 5 * 60_000, title: 'Nhắc nhở', body: 'Viết báo cáo' }] }, token);
    // Replacing the timer job (e.g. after pause) removes the old one.
    await api('/push/jobs', 'PUT', { prefix: 'timer', jobs: [{ key: 'timer', at: now + 30_000, title: 'Pomodoro đã kết thúc', body: 'Nghỉ thôi!' }] }, token);

    const sent: { url: string; body: Uint8Array; auth: string }[] = [];
    const waits: number[] = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      sent.push({ url, body: init.body as Uint8Array, auth: (init.headers as Record<string, string>).authorization });
      return new Response(null, { status: url.includes('gone') ? 410 : 201 });
    }) as unknown as typeof fetch;
    const n = await sendDuePushes(env, now, { wait: async (ms) => void waits.push(ms), fetcher });
    expect(n).toBe(1);
    expect(waits[0]).toBeGreaterThan(29_000); // waited until the exact time
    expect(sent.map((s) => s.url).sort()).toEqual(['https://gone.example/x', ua.sub.endpoint].sort());
    expect(sent[0].auth).toMatch(/^vapid t=.+, k=/);
    const mine = sent.find((s) => s.url === ua.sub.endpoint)!;
    expect(JSON.parse((await decrypt(mine.body, ua)).text)).toMatchObject({ title: 'Pomodoro đã kết thúc', tag: 'timer' });
    // The reminder is not due yet; the dead subscription was removed.
    const left = await (env.DB as any).prepare('SELECT key FROM push_jobs').all();
    expect(left.results.map((r: any) => r.key)).toEqual(['rem:a']);
    const subs = await (env.DB as any).prepare('SELECT endpoint FROM push_subscriptions').all();
    expect(subs.results).toHaveLength(1);
    // Nothing is sent twice.
    expect(await sendDuePushes(env, now, { wait: async () => undefined, fetcher })).toBe(0);
  });
});
