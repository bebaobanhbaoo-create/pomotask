import { create } from 'zustand';
import { addDrop, collectReady, initialForest, mergeForest, normalizeForest, registerLogin, type ForestState, type SunSource } from '@/core/forest';
import { getMeta, setMeta } from '@/data/db';
import { api, useAuth } from '@/data/api';

interface Store {
  forest: ForestState;
}
export const useForest = create<Store>(() => ({ forest: initialForest() }));

async function setLocal(forest: ForestState) {
  useForest.setState({ forest });
  await setMeta('forest', { forest });
}

async function save(forest: ForestState) {
  await setLocal(forest);
  void syncForest();
}

export async function loadForest() {
  const saved = await getMeta<{ forest: ForestState } | null>('forest', null);
  if (saved) useForest.setState({ forest: normalizeForest(saved.forest) });
  await save(registerLogin(useForest.getState().forest, Date.now()));
}

/** Add sunlight; `id` makes the drop unique across devices (e.g. pomo-<record id>). */
export async function sunlight(source: SunSource, grams: number, id?: string) {
  await save(addDrop(useForest.getState().forest, source, grams, Date.now(), id));
}

export async function collect(): Promise<number> {
  const r = collectReady(useForest.getState().forest, Date.now());
  if (r.grams) await save(r.state);
  return r.grams;
}

let syncing: Promise<void> | null = null;

/**
 * The server merges what we send with what it has (union of drops and the
 * collection ledger) and returns the result, so nothing is lost or counted twice.
 */
export function syncForest(): Promise<void> {
  if (!useAuth.getState().auth) return Promise.resolve();
  if (syncing) return syncing;
  syncing = (async () => {
    try {
      const sent = useForest.getState().forest;
      const r = await api<{ state: ForestState }>('/forest', { method: 'PUT', body: { state: sent } });
      // Merge again in case the local state changed during the request.
      await setLocal(mergeForest(useForest.getState().forest, r.state));
    } catch {
      /* offline: retried on the next change or sync */
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}
