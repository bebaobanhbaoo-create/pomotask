/**
 * In-memory mirror of the local database. Every write goes to IndexedDB first,
 * then updates this store, so the UI is always consistent with what survives a
 * restart. The dataset of a personal to-do app is small enough to keep in RAM.
 */
import { create } from 'zustand';
import { uuid } from './id';
import { db, getMeta, setMeta } from './db';
import { WIDGETS, defaultSettings, PROJECT_COLORS } from './defaults';
import { ENTITY_NAMES, SETTINGS_ID, type EntityMap, type EntityName, type Settings, type SyncMeta } from '@/core/types';
export const DEFAULT_PROJECT_ID = 'default-project';
import { isNewer, mergeRecords, stampFields, type Versioned } from '@/core/merge';

export type Tables = { [K in EntityName]: Record<string, EntityMap[K]> };

interface DataState extends Tables {
  ready: boolean;
}

const emptyTables = (): Tables => ({ folders: {}, projects: {}, tags: {}, tasks: {}, subtasks: {}, pomodoros: {}, settings: {} });

export const useData = create<DataState>(() => ({ ...emptyTables(), ready: false }));

/** Monotonic clock for last-writer-wins. */
let lastStamp = 0;
export function stamp(): number {
  const n = Date.now();
  lastStamp = n > lastStamp ? n : lastStamp + 1;
  return lastStamp;
}

type Listener = () => void;
const changeListeners = new Set<Listener>();
/** Subscribe to local (user-made) changes – used to schedule a sync. */
export function onLocalChange(fn: Listener) {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

export async function loadAll() {
  const next = emptyTables();
  for (const name of ENTITY_NAMES) {
    const rows = (await db.table(name).toArray()) as SyncMeta[];
    const map: Record<string, SyncMeta> = {};
    for (const r of rows) map[r.id] = r;
    (next as Record<EntityName, Record<string, SyncMeta>>)[name] = map;
  }
  useData.setState({ ...next, ready: true });
  await ensureDefaults();
}

async function ensureDefaults() {
  const s = useData.getState();
  if (!s.settings[SETTINGS_ID]) {
    // Not dirty: a fresh install must not overwrite settings already on the server.
    const st = defaultSettings();
    await db.settings.put(st);
    useData.setState({ settings: { [SETTINGS_ID]: st } });
  }
  const live = Object.values(useData.getState().projects).filter((p) => !p.deleted);
  if (live.length === 0) {
    // Fixed id + oldest possible timestamp: default projects created offline on
    // several devices merge into one on sync, and never override a server copy.
    const existing = s.projects[DEFAULT_PROJECT_ID];
    const p = {
      id: DEFAULT_PROJECT_ID,
      name: '',
      color: PROJECT_COLORS[5],
      order: 0,
      folderId: null,
      hidden: false,
      isDefault: true,
      updatedAt: existing ? stamp() : 1,
      deleted: false,
      dirty: 1 as const,
    };
    await db.projects.put(p);
    useData.setState((st) => ({ projects: { ...st.projects, [p.id]: p } }));
  }
  await offerNewWidgets();
}

/**
 * A widget added in a later version would never reach anyone who has used the
 * app: their settings already carry a `widgets` list, so filling in defaults
 * does not touch it, and a list without the new name is indistinguishable
 * from one the person trimmed on purpose. Each new widget is therefore
 * offered exactly once, remembered by name, after which hiding it sticks.
 */
async function offerNewWidgets() {
  const cur = useData.getState().settings[SETTINGS_ID];
  if (!cur) return;
  const offered = await getMeta<string[]>('widgetsOffered', []);
  const owed = WIDGETS.filter((w) => !offered.includes(w) && !cur.widgets.includes(w));
  await setMeta('widgetsOffered', [...new Set([...offered, ...WIDGETS])]);
  if (!owed.length) return;
  await patch('settings', SETTINGS_ID, { widgets: [...cur.widgets, ...owed] });
}

/** Create or update records made by the user. */
export async function put<K extends EntityName>(entity: K, ...records: EntityMap[K][]) {
  if (!records.length) return;
  const current = useData.getState()[entity] as Record<string, EntityMap[K]>;
  const stamped = records.map((r) => {
    const now = stamp();
    // Per-field change times enable field-level merging during sync.
    const _ft = stampFields(current[r.id] as unknown as Versioned | undefined, r as unknown as Versioned, now);
    return { ...r, _ft, updatedAt: now, dirty: 1 as const };
  });
  await db.table(entity).bulkPut(stamped);
  useData.setState((s) => {
    const map = { ...s[entity] } as Record<string, EntityMap[K]>;
    for (const r of stamped) map[r.id] = r;
    return { [entity]: map } as Partial<DataState>;
  });
  changeListeners.forEach((fn) => fn());
}

export async function patch<K extends EntityName>(entity: K, id: string, changes: Partial<EntityMap[K]>) {
  const cur = useData.getState()[entity][id] as EntityMap[K] | undefined;
  if (!cur) return;
  await put(entity, { ...cur, ...changes });
}

/**
 * Soft delete (tombstone) so the deletion propagates through sync. The record
 * also goes to the trash, where it can be restored until the trash is emptied.
 * Pass one `group` for everything a single action removes so it comes back
 * together.
 */
export async function remove<K extends EntityName>(entity: K, ...ids: string[]) {
  await removeIn(entity, newDeleteGroup(), ids);
}

export const newDeleteGroup = () => uuid();

export async function removeIn<K extends EntityName>(entity: K, group: string, ids: string[]) {
  const map = useData.getState()[entity] as Record<string, EntityMap[K]>;
  const at = Date.now();
  const recs = ids.map((id) => map[id]).filter(Boolean).map((r) => ({ ...r, deleted: true, deletedAt: at, deleteGroup: group }));
  await put(entity, ...recs);
}

/** Put a record back; the trash calls this for every member of a group. */
export async function restoreIn<K extends EntityName>(entity: K, ids: string[]) {
  const map = useData.getState()[entity] as Record<string, EntityMap[K]>;
  const recs = ids.map((id) => map[id]).filter(Boolean).map((r) => ({ ...r, deleted: false, deletedAt: null, deleteGroup: null }));
  await put(entity, ...recs);
}

/** Drop a record out of the trash for good; the tombstone stays, to sync. */
export async function purgeIn<K extends EntityName>(entity: K, ids: string[]) {
  const map = useData.getState()[entity] as Record<string, EntityMap[K]>;
  const recs = ids.map((id) => map[id]).filter(Boolean).map((r) => ({ ...r, deleted: true, deletedAt: null, deleteGroup: null }));
  await put(entity, ...recs);
}

/**
 * Apply records received from the server, merged field by field with the local
 * copy (newest value per field wins). A record stays dirty if the local copy
 * still holds changes the server has not seen. Returns the number applied.
 */
export async function applyRemote<K extends EntityName>(entity: K, records: EntityMap[K][]): Promise<number> {
  const map = useData.getState()[entity] as Record<string, EntityMap[K]>;
  const accepted: EntityMap[K][] = [];
  for (const r of records) {
    if (r.updatedAt > lastStamp) lastStamp = r.updatedAt;
    const cur = map[r.id];
    const remote = r as unknown as Versioned;
    if (!cur) {
      accepted.push({ ...r, dirty: 0 });
      continue;
    }
    const local = cur as unknown as Versioned;
    const merged = mergeRecords(local, remote);
    if (!isNewer(merged, local)) continue;
    accepted.push({ ...(merged as unknown as EntityMap[K]), dirty: isNewer(merged, remote) ? 1 : 0 });
  }
  if (!accepted.length) return 0;
  await db.table(entity).bulkPut(accepted);
  useData.setState((s) => {
    const m = { ...s[entity] } as Record<string, EntityMap[K]>;
    for (const r of accepted) m[r.id] = r;
    return { [entity]: m } as Partial<DataState>;
  });
  return accepted.length;
}

/** Mark records as synced, unless they were modified again during the request. */
export async function markClean<K extends EntityName>(entity: K, sent: EntityMap[K][]) {
  const map = useData.getState()[entity] as Record<string, EntityMap[K]>;
  const clean = sent.filter((r) => map[r.id] && map[r.id].updatedAt === r.updatedAt).map((r) => ({ ...map[r.id], dirty: 0 as const }));
  if (!clean.length) return;
  await db.table(entity).bulkPut(clean);
  useData.setState((s) => {
    const m = { ...s[entity] } as Record<string, EntityMap[K]>;
    for (const r of clean) m[r.id] = r;
    return { [entity]: m } as Partial<DataState>;
  });
}

export function dirtyRecords(): { [K in EntityName]?: EntityMap[K][] } {
  const s = useData.getState();
  const out: Record<string, SyncMeta[]> = {};
  for (const name of ENTITY_NAMES) {
    const rows = Object.values(s[name] as Record<string, SyncMeta>).filter((r) => r.dirty === 1);
    if (rows.length) out[name] = rows;
  }
  return out as { [K in EntityName]?: EntityMap[K][] };
}

export function hasDirty(): boolean {
  return Object.keys(dirtyRecords()).length > 0;
}

/** Wipe everything local (sign out / delete data). */
export async function clearLocal() {
  await Promise.all(ENTITY_NAMES.map((n) => db.table(n).clear()));
  useData.setState({ ...emptyTables() });
  await ensureDefaults();
}

const DEFAULTS = defaultSettings();
const merged = new WeakMap<Settings, Settings>();
/** Stored settings filled with defaults for fields added in later versions. */
function withDefaults(s: Settings | undefined): Settings {
  if (!s) return DEFAULTS;
  let m = merged.get(s);
  if (!m) {
    m = { ...DEFAULTS, ...s };
    merged.set(s, m);
  }
  return m;
}

export function settings(): Settings {
  return withDefaults(useData.getState().settings[SETTINGS_ID]);
}

export function useSettings(): Settings {
  return withDefaults(useData((s) => s.settings[SETTINGS_ID]));
}

export async function updateSettings(changes: Partial<Settings>) {
  await put('settings', { ...settings(), ...changes });
}
