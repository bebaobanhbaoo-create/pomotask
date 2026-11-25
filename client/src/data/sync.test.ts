import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
// The real Worker API, in-process, on a D1 stand-in.
import { handleApi, type Env } from '../../../worker/src/app';
import { FakeD1 } from '../../../worker/test/d1';
import { useDatabase } from './db';
import { loadAll, useData, hasDirty } from './store';
import { setServerUrl, useAuth } from './api';
import { signIn, signUp, syncNow, signOut, useSync } from './sync';
import { completeTask, createProject, createTask, deleteTask, updateTask } from './actions';

let server: Server;
let base = '';

beforeAll(async () => {
  const env: Env = { DB: new FakeD1() as unknown as D1Database, TOKEN_SECRET: 's', PBKDF2_ITERATIONS: '10000' };
  // Bridge Node's http server to the Worker's fetch-style handler.
  server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const url = `http://${req.headers.host}${req.url}`;
    const r = await handleApi(
      new Request(url, { method: req.method, headers: req.headers as Record<string, string>, body: ['GET', 'HEAD'].includes(req.method!) ? undefined : Buffer.concat(chunks) }),
      env,
      new URL(url).pathname.replace(/^\/api/, ''),
    );
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(() => server.close());

/** Switch the singleton client to another "device" (separate IndexedDB). */
async function device(name: string) {
  useDatabase(name);
  useAuth.setState({ auth: null });
  await loadAll();
  await setServerUrl(base);
}

const liveTasks = () => Object.values(useData.getState().tasks).filter((t) => !t.deleted);

describe('offline-first sync between two devices', () => {
  it('converges, keeps one default project, propagates edits, deletes and repeats', async () => {
    // Device A works offline first.
    await device('A');
    const p = await createProject('Work');
    const t1 = await createTask({ name: 'Offline task', projectId: p.id });
    await createTask({ name: 'In default project' });
    expect(hasDirty()).toBe(true);

    await signUp('two@devices.io', 'secret1');
    expect(useSync.getState().status).toBe('idle');
    expect(hasDirty()).toBe(false);

    // Device B (fresh install, also has its own auto-created default project).
    await device('B');
    await signIn('two@devices.io', 'secret1');
    expect(liveTasks().map((t) => t.name).sort()).toEqual(['In default project', 'Offline task']);
    const defaults = Object.values(useData.getState().projects).filter((x) => !x.deleted && x.isDefault);
    expect(defaults).toHaveLength(1);

    // B edits and completes a repeating task while A edits the same task earlier → B wins (later write).
    await updateTask(t1.id, { name: 'Edited on A (stale)' }); // pretend-early write on B's clock
    await new Promise((r) => setTimeout(r, 5));
    await updateTask(t1.id, { name: 'Edited on B', repeat: { unit: 'day', every: 1, weekdays: [] }, dueDate: '2026-11-25' });
    const next = await completeTask(t1.id);
    expect(next?.dueDate).toBe('2026-11-26');
    await syncNow();

    // Back to A: pull B's changes.
    await device('A');
    useAuth.setState({ auth: { ...useAuth.getState().auth!, serverUrl: base } });
    await signIn('two@devices.io', 'secret1');
    const names = liveTasks().map((t) => `${t.name}:${t.completed}`).sort();
    expect(names).toEqual(['Edited on B:false', 'Edited on B:true', 'In default project:false']);

    // A deletes a task → tombstone reaches B.
    const victim = liveTasks().find((t) => t.name === 'In default project')!;
    await deleteTask(victim.id);
    await syncNow();
    await device('B');
    await signIn('two@devices.io', 'secret1');
    expect(liveTasks().some((t) => t.id === victim.id)).toBe(false);
    // Concurrent offline edits to different fields of one task are both kept.
    const target = liveTasks().find((t) => t.name === 'Edited on B' && !t.completed)!;
    await signOut();
    await updateTask(target.id, { note: 'note from B' });
    await device('A');
    await signIn('two@devices.io', 'secret1');
    await signOut();
    await updateTask(target.id, { priority: 3 });
    await signIn('two@devices.io', 'secret1'); // A pushes priority
    await device('B');
    await signIn('two@devices.io', 'secret1'); // B pushes note, pulls priority
    expect(useData.getState().tasks[target.id]).toMatchObject({ note: 'note from B', priority: 3 });
    await device('A');
    await signIn('two@devices.io', 'secret1');
    expect(useData.getState().tasks[target.id]).toMatchObject({ note: 'note from B', priority: 3 });
    await signOut();
    expect(useAuth.getState().auth).toBeNull();
  });
});
