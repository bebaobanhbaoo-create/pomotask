import { create } from 'zustand';
import { getMeta, setMeta } from './db';

export interface Auth {
  serverUrl: string;
  token: string;
  userId: string;
  email: string;
  name: string;
  avatar: string | null;
}

export const DEFAULT_SERVER = (import.meta.env?.VITE_SYNC_URL as string | undefined) ?? 'http://localhost:8787';

interface AuthState {
  auth: Auth | null;
  serverUrl: string;
}
export const useAuth = create<AuthState>(() => ({ auth: null, serverUrl: DEFAULT_SERVER }));

export async function loadAuth() {
  const auth = await getMeta<Auth | null>('auth', null);
  const serverUrl = await getMeta<string>('serverUrl', DEFAULT_SERVER);
  useAuth.setState({ auth, serverUrl });
}

export async function saveAuth(auth: Auth | null) {
  await setMeta('auth', auth);
  useAuth.setState({ auth });
}

export async function setServerUrl(url: string) {
  const clean = url.trim().replace(/\/+$/, '');
  await setMeta('serverUrl', clean);
  useAuth.setState({ serverUrl: clean });
}

export class ApiError extends Error {
  constructor(
    public code: string,
    public status: number,
  ) {
    super(code);
  }
}

/** JSON request to the sync server. Throws ApiError('network') when unreachable. */
export async function api<T>(path: string, opts: { method?: string; body?: unknown; auth?: boolean; base?: string } = {}): Promise<T> {
  const { auth, serverUrl } = useAuth.getState();
  const base = opts.base ?? auth?.serverUrl ?? serverUrl;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (opts.auth !== false && auth) headers.authorization = `Bearer ${auth.token}`;
  let res: Response;
  try {
    res = await fetch(base + path, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  } catch {
    throw new ApiError('network', 0);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(data.error ?? 'server', res.status);
  return data as T;
}
