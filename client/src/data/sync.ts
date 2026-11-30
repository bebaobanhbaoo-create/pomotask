/**
 * Offline-first sync: one round trip pushes every dirty record and pulls every
 * record changed on the server since our cursor. Conflicts resolve per record by
 * last-writer-wins on `updatedAt` (both on the server and in applyRemote).
 */
import { create } from 'zustand';
import { ENTITY_NAMES, type EntityMap, type EntityName } from '@/core/types';
import { api, ApiError, saveAuth, useAuth, type Auth } from './api';
import { getMeta, setMeta } from './db';
import { disablePush, usePush } from '@/platform/webpush';
import { applyRemote, clearLocal, dirtyRecords, hasDirty, markClean, onLocalChange } from './store';
import { clearPet } from '@/pet/petStore';

type Changes = { [K in EntityName]?: EntityMap[K][] };

interface SyncState {
  status: 'idle' | 'syncing' | 'error' | 'offline';
  lastSyncAt: number | null;
  error: string | null;
}
export const useSync = create<SyncState>(() => ({ status: 'idle', lastSyncAt: null, error: null }));

let running: Promise<void> | null = null;
let again = false;

export async function syncNow(): Promise<void> {
  if (!useAuth.getState().auth) return;
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await syncOnce();
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

async function syncOnce() {
  useSync.setState({ status: 'syncing', error: null });
  try {
    const cursor = await getMeta<number>('syncCursor', 0);
    const changes = dirtyRecords() as Changes;
    // Strip the local-only dirty flag before sending.
    const outgoing: Record<string, unknown[]> = {};
    for (const [k, rows] of Object.entries(changes)) outgoing[k] = (rows as { dirty: number }[]).map(({ dirty: _d, ...r }) => r);
    const res = await api<{ cursor: number; changes: Changes }>('/sync', { body: { since: cursor, changes: outgoing } });
    for (const name of ENTITY_NAMES) {
      const sent = changes[name];
      if (sent) await markClean(name, sent as never);
    }
    for (const name of ENTITY_NAMES) {
      const incoming = res.changes[name];
      if (incoming?.length) await applyRemote(name, incoming.map((r) => ({ ...r, dirty: 0 })) as never);
    }
    await setMeta('syncCursor', res.cursor);
    const now = Date.now();
    await setMeta('lastSyncAt', now);
    useSync.setState({ status: 'idle', lastSyncAt: now });
  } catch (e) {
    const code = e instanceof ApiError ? e.code : 'unknown';
    if (e instanceof ApiError && e.status === 401) await saveAuth(null);
    useSync.setState({ status: code === 'network' ? 'offline' : 'error', error: code });
  }
}

let debounce: ReturnType<typeof setTimeout> | undefined;
let started = false;

/** Wire automatic sync: on change (debounced), periodically, and when back online. */
export async function startAutoSync() {
  if (started) return;
  started = true;
  useSync.setState({ lastSyncAt: await getMeta<number | null>('lastSyncAt', null) });
  onLocalChange(() => {
    clearTimeout(debounce);
    debounce = setTimeout(() => void syncNow(), 3000);
  });
  setInterval(() => void syncNow(), 60_000);
  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => void syncNow());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void syncNow();
    });
  }
  void syncNow();
}

// ---------- account ----------

interface AuthResponse {
  token: string;
  user: { id: string; email: string; name: string; avatar: string | null };
}

async function signedIn(serverUrl: string, r: AuthResponse) {
  const auth: Auth = { serverUrl, token: r.token, userId: r.user.id, email: r.user.email, name: r.user.name, avatar: r.user.avatar };
  const prev = await getMeta<string | null>('lastUserId', null);
  if (prev && prev !== r.user.id) {
    // Another account's data must not leak into this one.
    await clearLocal();
  }
  await setMeta('lastUserId', r.user.id);
  await setMeta('syncCursor', 0);
  await saveAuth(auth);
  await syncNow();
}

export async function signUp(email: string, password: string) {
  const base = useAuth.getState().serverUrl;
  const r = await api<AuthResponse>('/auth/register', { body: { email, password }, auth: false, base });
  await signedIn(base, r);
}

export async function signIn(email: string, password: string) {
  const base = useAuth.getState().serverUrl;
  const r = await api<AuthResponse>('/auth/login', { body: { email, password }, auth: false, base });
  await signedIn(base, r);
}

/** Sign out. Local data stays on the device (it belongs to the last account and is wiped if another signs in). */
export async function signOut() {
  // Stop server pushes to this device for the old account.
  if (usePush.getState().enabled) await disablePush().catch(() => undefined);
  await saveAuth(null);
  await setMeta('syncCursor', 0);
}

export function unsyncedChanges(): boolean {
  return hasDirty();
}

/** Changing the password signs out other devices; this one keeps working with the new token. */
export async function changePassword(oldPassword: string, newPassword: string) {
  const r = await api<AuthResponse>('/auth/password', { body: { oldPassword, newPassword } });
  const auth = useAuth.getState().auth;
  if (auth) await saveAuth({ ...auth, token: r.token });
}

/** Ask the server to email a reset link (same answer whether or not the account exists). */
export async function requestPasswordReset(email: string) {
  await api('/auth/forgot', { body: { email }, auth: false, base: useAuth.getState().serverUrl });
}

export async function updateProfile(changes: { name?: string; avatar?: string | null }) {
  const r = await api<AuthResponse['user']>('/account', { method: 'PATCH', body: changes });
  const auth = useAuth.getState().auth;
  if (auth) await saveAuth({ ...auth, name: r.name, avatar: r.avatar });
}

export async function deleteAccount() {
  await api('/account', { method: 'DELETE' });
  await saveAuth(null);
  await setMeta('lastUserId', null);
  await clearLocal();
}

export async function deleteCloudData() {
  await api('/account/data', { method: 'DELETE' });
  await setMeta('syncCursor', 0);
  await clearLocal();
  // The pet collection is an event log kept outside the entity tables, and the
  // next sync merges server and local as a union: leave it here and it would
  // upload itself back into the account we just emptied.
  await clearPet();
}
