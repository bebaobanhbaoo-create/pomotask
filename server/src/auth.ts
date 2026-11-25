import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [, saltB64, hashB64] = stored.split('$');
  if (!saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length);
  return timingSafeEqual(expected, actual);
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** Stateless signed token: payload {uid, v (token version), exp}. */
export function signToken(secret: string, uid: string, version: number, ttlDays = 180): string {
  const payload = b64url(JSON.stringify({ uid, v: version, exp: Date.now() + ttlDays * 86400000 }));
  const sig = b64url(createHmac('sha256', secret).update(payload).digest());
  return `${payload}.${sig}`;
}

export function verifyToken(secret: string, token: string): { uid: string; v: number } | null {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = createHmac('sha256', secret).update(payload).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { uid: string; v: number; exp: number };
    if (typeof p.uid !== 'string' || p.exp < Date.now()) return null;
    return { uid: p.uid, v: p.v };
  } catch {
    return null;
  }
}
