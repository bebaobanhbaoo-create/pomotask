import { create } from 'zustand';
import { addDrop, collectReady, initialForest, registerLogin, type ForestState, type SunSource } from '@/core/forest';
import { getMeta, setMeta } from '@/data/db';
import { api, useAuth } from '@/data/api';

interface Store {
  forest: ForestState;
  updatedAt: number;
}
export const useForest = create<Store>(() => ({ forest: initialForest(), updatedAt: 0 }));

async function save(forest: ForestState) {
  const updatedAt = Date.now();
  useForest.setState({ forest, updatedAt });
  await setMeta('forest', { forest, updatedAt });
  void pushForest();
}

export async function loadForest() {
  const saved = await getMeta<Store | null>('forest', null);
  if (saved) useForest.setState(saved);
  await pullForest();
  await save(registerLogin(useForest.getState().forest, Date.now()));
}

export async function sunlight(source: SunSource, grams: number) {
  await save(addDrop(useForest.getState().forest, source, grams, Date.now()));
}

export async function collect(): Promise<number> {
  const r = collectReady(useForest.getState().forest, Date.now());
  if (r.grams) await save(r.state);
  return r.grams;
}

/** Forest state is one document per account; last writer wins. */
async function pullForest() {
  if (!useAuth.getState().auth) return;
  try {
    const r = await api<{ updatedAt: number; state: ForestState | null }>('/forest');
    if (r.state && r.updatedAt > useForest.getState().updatedAt) {
      useForest.setState({ forest: r.state, updatedAt: r.updatedAt });
      await setMeta('forest', { forest: r.state, updatedAt: r.updatedAt });
    }
  } catch {
    /* offline */
  }
}

async function pushForest() {
  if (!useAuth.getState().auth) return;
  const { forest, updatedAt } = useForest.getState();
  try {
    await api('/forest', { method: 'PUT', body: { updatedAt, state: forest } });
  } catch {
    /* retried on next change */
  }
}

export const syncForest = async () => {
  await pullForest();
  await pushForest();
};
