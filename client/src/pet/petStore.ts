/**
 * Pet state: an append-only event log kept locally and merged with the server,
 * plus the derived view (wallet, collection) the UI reads.
 */
import { create } from 'zustand';
import { CARE, ECONOMY as E, PACK_LABEL, PET_CARD, type Difficulty, type PackKind, type PetId } from '@/core/pet/config';
import { coinsAfterStarving, computeCare, foodAvailable, type CareResult } from '@/core/pet/care';
import {
  DUST_FOR_PACK,
  careEvents,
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
  care: CareResult;
  /** Portions of food in hand (one per recent finished pomodoro). */
  food: number;
  /** Cards from the pack being opened, for the reveal animation. */
  opening: { pack: PackKind; cards: string[]; wishPick?: string } | null;
}

const derive = (state: PetState): Pick<Store, 'col' | 'purse' | 'care' | 'food'> => {
  const col = collection(state);
  const s = useData.getState();
  const st = settings();
  const difficulty: Difficulty = st.petDifficulty ?? 'harsh';
  const pomos = Object.values(s.pomodoros).filter((p) => !p.deleted && !p.manual);
  const e = earnings({ pomodoros: Object.values(s.pomodoros), tasks: Object.values(s.tasks), dailyGoalHours: st.dailyGoalHours });
  const startedAt = petStart(pomos);
  const shown = (st.taskbarPets ?? []).filter((id): id is PetId => col.pets.includes(id as PetId));
  const care = computeCare({ events: careEvents(state, col, startedAt), focusDays: e.focusDays, firstDay: e.firstDay ?? undefined, difficulty, shown });
  const coins = coinsAfterStarving(e.coinsByDay, care.starvingHoursByDay, difficulty);
  const feeds = state.events.filter((x) => x.kind === 'feed').map((x) => x.at);
  const food = foodAvailable(pomos.map((p) => p.end), feeds, Date.now(), difficulty);
  return { col, purse: wallet(coins, freeTickets(e.days), col), care, food };
};

export const usePet = create<Store>(() => ({
  state: initialPet(),
  col: collection(initialPet()),
  purse: { coins: 0, tickets: 0 },
  care: { pets: {}, starvingHoursByDay: {} },
  food: 0,
  opening: null,
}));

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

/**
 * When the pet story begins: the first focus session ever recorded, kept in
 * memory so it cannot drift while the app is open (a reduce, not a spread —
 * Math.min(...xs) throws on very long histories).
 */
let started: number | null = null;
function petStart(pomos: { start: number }[]): number {
  const earliest = pomos.reduce((a, p) => (p.start < a ? p.start : a), Infinity);
  if (earliest !== Infinity) {
    started = started === null ? earliest : Math.min(started, earliest);
    return started;
  }
  started ??= Date.now();
  return started;
}

/**
 * Coins and care are derived from every focus record, so recomputing them is
 * not free. Never do it inside a write: a trailing timer keeps the UI fresh
 * without holding up the save that triggered it.
 */
let pending: ReturnType<typeof setTimeout> | null = null;
function scheduleRefresh(delay = 400) {
  if (pending) clearTimeout(pending);
  pending = setTimeout(() => {
    pending = null;
    usePet.setState(derive(usePet.getState().state));
    void grantMilestones();
  }, delay);
}

/** Throw the pet collection away, for "delete cloud data". */
export async function clearPet() {
  const state = initialPet();
  usePet.setState({ state, ...derive(state) });
  await setMeta('pet', { state });
}

export async function loadPet() {
  const saved = await getMeta<{ state: PetState } | null>('pet', null);
  const state = saved?.state?.events ? saved.state : initialPet();
  usePet.setState({ state, ...derive(state) });
  onLocalChange(() => scheduleRefresh());
  // Hunger and care points move with the clock, not only with the data.
  setInterval(() => scheduleRefresh(0), 60_000);
  await grantMilestones();
}

/** Re-derive after a sync brought in new records. */
export function refreshPet() {
  scheduleRefresh(0);
}

// ---------------------------------------------------------------- actions

export type BuyError = 'coins' | 'tickets' | 'dust' | 'owned' | null;

/** Open a pack. `paid` 'ticket' uses a free daily-goal ticket. */
export async function openPack(pack: PackKind, paid: 'coins' | 'ticket' | 'dust' = 'coins'): Promise<BuyError> {
  const { col, purse } = usePet.getState();
  if (paid === 'coins' && purse.coins < E.packs[pack].price) return 'coins';
  if (paid === 'ticket' && purse.tickets < 1) return 'tickets';
  if (paid === 'dust') {
    const cost = DUST_FOR_PACK[pack];
    if (cost === undefined) return 'dust';
    if (col.dust < cost) return 'dust';
  }
  const cards = rollPack(pack, col, seededRng((Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0));
  const pick = wishPick(col, pack, cards) ?? undefined;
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
  if (col.cards[cardId]) return 'owned';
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

export type FeedError = 'food' | 'full' | null;

/** Feed one portion. Food comes from finished pomodoros and spoils, so it can run out. */
export async function feed(pet: PetId): Promise<FeedError> {
  const { food, care } = usePet.getState();
  if (food < 1) return 'food';
  if ((care.pets[pet]?.hunger ?? 0) >= 100) return 'full';
  await append({ id: `fd-${pet}-${Date.now()}`, at: Date.now(), kind: 'feed', pet });
  return null;
}

/** Keeps a pet full for three days, paid for in coins. */
export async function buyFeeder(pet: PetId): Promise<BuyError> {
  const { purse } = usePet.getState();
  if (purse.coins < E.feederCost) return 'coins';
  await append({ id: `fe-${pet}-${Date.now()}`, at: Date.now(), kind: 'feeder', pet });
  return null;
}

export const careRules = () => CARE[settings().petDifficulty ?? 'harsh'];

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
