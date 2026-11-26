/**
 * Pet state: an append-only event log kept locally and merged with the server,
 * plus the derived view (wallet, collection) the UI reads.
 */
import { create } from 'zustand';
import { ECONOMY as E, PACK_LABEL, PET_CARD, type PackKind, type PetId } from '@/core/pet/config';
import {
  collection,
  craftCost,
  earnings,
  freeTickets,
  fuseSpend,
  initialPet,
  mergePet,
  nextRarity,
  pickOfRarity,
  rollPack,
  seededRng,
  wallet,
  wishPick,
  type Collection,
  type PetEvent,
  type PetState,
  type Wallet,
} from '@/core/pet/engine';
import type { Rarity } from '@/core/pet/config';
import { api, useAuth } from '@/data/api';
import { getMeta, setMeta } from '@/data/db';
import { onLocalChange, settings, useData } from '@/data/store';
import { uuid } from '@/data/id';

interface Store {
  state: PetState;
  col: Collection;
  purse: Wallet;
  /** Cards from the pack being opened, for the reveal animation. */
  opening: { pack: PackKind; cards: string[]; wishPick?: string } | null;
}

const derive = (state: PetState): Pick<Store, 'col' | 'purse'> => {
  const col = collection(state);
  const s = useData.getState();
  const e = earnings({ pomodoros: Object.values(s.pomodoros), tasks: Object.values(s.tasks), dailyGoalHours: settings().dailyGoalHours });
  return { col, purse: wallet(e.total, freeTickets(e.days), col) };
};

export const usePet = create<Store>(() => ({ state: initialPet(), col: collection(initialPet()), purse: { coins: 0, tickets: 0 }, opening: null }));

async function save(state: PetState) {
  usePet.setState({ state, ...derive(state) });
  await setMeta('pet', { state });
  void syncPet();
}

/** Append one event (ignored if an event with that id is already recorded). */
async function append(e: PetEvent) {
  const cur = usePet.getState().state;
  if (cur.events.some((x) => x.id === e.id)) return;
  await save({ events: [...cur.events, e] });
}

export async function loadPet() {
  const saved = await getMeta<{ state: PetState } | null>('pet', null);
  const state = saved?.state?.events ? saved.state : initialPet();
  usePet.setState({ state, ...derive(state) });
  // Coins come from the synced records, so recompute whenever those change.
  onLocalChange(() => usePet.setState(derive(usePet.getState().state)));
  await grantMilestones();
}

/** Re-derive after a sync brought in new records. */
export function refreshPet() {
  usePet.setState(derive(usePet.getState().state));
  void grantMilestones();
}

// ---------------------------------------------------------------- actions

export type BuyError = 'coins' | 'tickets' | 'dust' | null;

/** Open a pack. `paid` 'ticket' uses a free daily-goal ticket. */
export async function openPack(pack: PackKind, paid: 'coins' | 'ticket' | 'dust' = 'coins'): Promise<BuyError> {
  const { col, purse } = usePet.getState();
  if (paid === 'coins' && purse.coins < E.packs[pack].price) return 'coins';
  if (paid === 'ticket' && purse.tickets < 1) return 'tickets';
  if (paid === 'dust') {
    const cost = pack === 'silver' ? 300 : 100;
    if (col.dust < cost) return 'dust';
  }
  const cards = rollPack(pack, col, seededRng((Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0));
  const pick = wishPick(col, pack) ?? undefined;
  const ev: PetEvent = { id: `pk-${uuid()}`, at: Date.now(), kind: 'pack', pack, paid, cards, ...(pick ? { wishPick: pick } : {}) };
  usePet.setState({ opening: { pack, cards, wishPick: pick } });
  await append(ev);
  return null;
}

export const closeOpening = () => usePet.setState({ opening: null });

/** Milestone rewards (free packs and dust) are granted once the album reaches them. */
async function grantMilestones() {
  for (const m of E.milestones) {
    const { col } = usePet.getState();
    if (col.distinct < m.cards || col.milestonesClaimed.includes(m.cards)) continue;
    const id = `ms-${m.cards}`;
    if (m.reward.dust) await append({ id, at: Date.now(), kind: 'grant', dust: m.reward.dust });
    else {
      const pack: PackKind = m.reward.gold ? 'gold' : 'silver';
      const c = usePet.getState().col;
      await append({ id, at: Date.now(), kind: 'pack', pack, paid: 'milestone', cards: rollPack(pack, c, seededRng((Date.now() ^ m.cards) >>> 0)) });
    }
  }
}

export async function craft(cardId: string): Promise<BuyError> {
  const { col } = usePet.getState();
  const cost = craftCost(cardId);
  if (col.cards[cardId]) return null;
  if (col.dust < cost) return 'dust';
  await append({ id: `cr-${cardId}-${uuid().slice(0, 8)}`, at: Date.now(), kind: 'craft', card: cardId, dust: cost });
  return null;
}

export async function fuse(rarity: Rarity): Promise<boolean> {
  const { col } = usePet.getState();
  const spent = fuseSpend(col, rarity);
  if (!spent) return false;
  const after: Collection = { ...col, cards: { ...col.cards } };
  for (const [id, n] of Object.entries(spent)) after.cards[id] -= n;
  const got = pickOfRarity(after, nextRarity(rarity), seededRng((Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0));
  await append({ id: `fs-${uuid()}`, at: Date.now(), kind: 'fuse', spent, got });
  return true;
}

export async function feed(pet: PetId) {
  await append({ id: `fd-${pet}-${Date.now()}`, at: Date.now(), kind: 'feed', pet });
}

export async function selectPet(pet: PetId) {
  if (!usePet.getState().col.pets.includes(pet)) return;
  await append({ id: `sl-${pet}-${Date.now()}`, at: Date.now(), kind: 'select', pet });
}

export async function setSkin(pet: PetId, on: boolean) {
  await append({ id: `sk-${pet}-${Date.now()}`, at: Date.now(), kind: 'skin', pet, on });
}

export const packLabel = (p: PackKind) => PACK_LABEL[p];
export const petCardId = (p: PetId) => PET_CARD[p];

// ---------------------------------------------------------------- sync

let syncing: Promise<void> | null = null;

/** The server merges our events with its own and returns the union. */
export function syncPet(): Promise<void> {
  if (!useAuth.getState().auth) return Promise.resolve();
  if (syncing) return syncing;
  syncing = (async () => {
    try {
      const sent = usePet.getState().state;
      const r = await api<{ state: PetState }>('/pet', { method: 'PUT', body: { state: sent } });
      const merged = mergePet(usePet.getState().state, r.state);
      usePet.setState({ state: merged, ...derive(merged) });
      await setMeta('pet', { state: merged });
    } catch {
      /* offline: retried on the next change or sync */
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}
