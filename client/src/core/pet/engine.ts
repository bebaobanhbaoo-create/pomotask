/**
 * Pet economy engine (pure).
 *
 * Coins *earned* are derived from the synced focus records and tasks, so two
 * devices never disagree and nothing is counted twice. Everything the user
 * *spends or receives* (packs, crafting, fusing, feeding) is an append-only
 * event with a deterministic id; merging two devices is a union by id and
 * replaying in timestamp order. The pack contents are decided by the device
 * that opened it and travel inside the event, so a replay is deterministic.
 */
import { dayKey } from '../dates';
import type { DayKey, Pomodoro, Task } from '../types';
import { CARDS, CARD_BY_ID, ECONOMY as E, PETS, PET_BY_ID, PET_CARD, RARITIES, SKIN_CARD, type CardDef, type PackKind, type PetId, type Rarity } from './config';

// ---------------------------------------------------------------- earning

export interface DayEarn {
  day: DayKey;
  minutes: number;
  coins: number;
  goalMet: boolean;
}

/** Coins earned on one day from its focus minutes and completed tasks. */
export function dayCoins(minutes: number, tasksDone: number, goalMet: boolean, streakDay: number): number {
  const C = E.coins;
  if (minutes < C.minSessionMin) return 0;
  const full = Math.min(minutes, C.halfRateAfterMin);
  const over = Math.max(0, minutes - C.halfRateAfterMin);
  const units = Math.floor(minutes / C.unitMinutes);
  let coins = full * C.perMinute + over * C.perMinute * 0.5;
  coins += Math.min(minutes, C.firstMinutes) * C.firstMinutesBonus;
  coins += units * C.perUnit + Math.floor(units / 4) * C.comboEvery4;
  coins += Math.min(tasksDone, C.taskCap) * C.perTask;
  if (goalMet) coins += C.dailyGoal;
  if (streakDay === 3) coins += C.streak3;
  return Math.round(coins);
}

export interface EarnInput {
  pomodoros: Pomodoro[];
  tasks: Task[];
  dailyGoalHours: number;
}

/** Total coins earned so far, plus a per-day breakdown (most recent first). */
export function earnings(inp: EarnInput): { total: number; days: DayEarn[]; streak: number; coinsByDay: Record<DayKey, number>; focusDays: Set<DayKey>; firstDay: DayKey | null } {
  const minutesByDay = new Map<DayKey, number>();
  for (const p of inp.pomodoros) {
    if (p.deleted || p.manual) continue; // manual records earn nothing (anti-cheat)
    const d = dayKey(p.end);
    minutesByDay.set(d, (minutesByDay.get(d) ?? 0) + p.duration / 60);
  }
  const tasksByDay = new Map<DayKey, number>();
  for (const t of inp.tasks) {
    if (t.deleted || !t.completed || !t.completedAt) continue;
    const d = dayKey(t.completedAt);
    tasksByDay.set(d, (tasksByDay.get(d) ?? 0) + 1);
  }
  const goalMin = Math.max(1, inp.dailyGoalHours * 60);
  const days = [...new Set([...minutesByDay.keys(), ...tasksByDay.keys()])].sort();
  let total = 0;
  let streak = 0;
  const out: DayEarn[] = [];
  for (const [i, day] of days.entries()) {
    const minutes = Math.round(minutesByDay.get(day) ?? 0);
    const active = minutes >= E.coins.minSessionMin;
    streak = active && i > 0 && isPrevDay(days[i - 1], day) ? streak + 1 : active ? 1 : 0;
    const goalMet = minutes >= goalMin;
    const coins = dayCoins(minutes, tasksByDay.get(day) ?? 0, goalMet, streak);
    total += coins;
    out.push({ day, minutes, coins, goalMet });
  }
  const coinsByDay: Record<DayKey, number> = {};
  for (const d of out) coinsByDay[d.day] = d.coins;
  const focusDays = new Set(out.filter((d) => d.minutes >= E.coins.minSessionMin).map((d) => d.day));
  return { total, days: out.reverse(), streak, coinsByDay, focusDays, firstDay: days[0] ?? null };
}

const isPrevDay = (a: DayKey, b: DayKey) => {
  const d = new Date(`${b}T00:00`);
  d.setDate(d.getDate() - 1);
  return dayKey(d) === a;
};

/** Free pack tickets: one per day the daily goal was met, kept as pending until opened. */
export function freeTickets(days: DayEarn[]): number {
  return days.filter((d) => d.goalMet).length;
}

// ---------------------------------------------------------------- events

export type PetEvent =
  | { id: string; at: number; kind: 'pack'; pack: PackKind; paid: 'coins' | 'ticket' | 'milestone' | 'dust'; cards: string[]; wishPick?: string }
  | { id: string; at: number; kind: 'craft'; card: string; dust: number }
  | { id: string; at: number; kind: 'grant'; dust: number }
  | { id: string; at: number; kind: 'fuse'; spent: Record<string, number>; got: string }
  | { id: string; at: number; kind: 'feed'; pet: PetId }
  | { id: string; at: number; kind: 'feeder'; pet: PetId }
  | { id: string; at: number; kind: 'select'; pet: PetId }
  | { id: string; at: number; kind: 'skin'; pet: PetId; on: boolean };

export interface PetState {
  events: PetEvent[];
}
export const initialPet = (): PetState => ({ events: [] });

/** Union by id, ordered by time — commutative, so two devices converge. */
export function mergePet(a: PetState | null | undefined, b: PetState | null | undefined): PetState {
  const byId = new Map<string, PetEvent>();
  for (const e of [...(a?.events ?? []), ...(b?.events ?? [])]) if (e && e.id && !byId.has(e.id)) byId.set(e.id, e);
  return { events: [...byId.values()].sort((x, y) => x.at - y.at || x.id.localeCompare(y.id)) };
}

// ---------------------------------------------------------------- derived view

export interface Collection {
  /** cardId → copies owned. */
  cards: Record<string, number>;
  distinct: number;
  dust: number;
  wish: number;
  coinsSpent: number;
  ticketsUsed: number;
  packsOpened: number;
  /** Packs since the last epic / legendary (pity counters). */
  sinceEpic: number;
  sinceLegendary: number;
  pets: PetId[];
  /** When each pet was unlocked (for the care simulation). */
  unlockedAt: Record<string, number>;
  activePet: PetId;
  skinOn: Record<string, boolean>;
  milestonesClaimed: number[];
}

/** Packs that can also be paid for with star dust, and what they cost. */
export const DUST_FOR_PACK: Partial<Record<PackKind, number>> = { bronze: 100, silver: 300 };

export function collection(state: PetState): Collection {
  const col: Collection = {
    cards: {},
    distinct: 0,
    dust: 0,
    wish: 0,
    coinsSpent: 0,
    ticketsUsed: 0,
    packsOpened: 0,
    sinceEpic: 0,
    sinceLegendary: 0,
    pets: ['tomi'],
    unlockedAt: {},
    activePet: 'tomi',
    skinOn: {},
    milestonesClaimed: [],
  };
  let at = 0;
  const add = (cardId: string) => {
    const def = CARD_BY_ID[cardId];
    if (!def) return;
    const had = col.cards[cardId] ?? 0;
    if (had === 0) {
      col.cards[cardId] = 1;
      col.distinct++;
      const pet = PET_CARD[def.pet];
      if (def.isPet && pet === cardId && !col.pets.includes(def.pet)) {
        col.pets.push(def.pet);
        col.unlockedAt[def.pet] = at;
      }
    } else {
      // Duplicates turn straight into star dust.
      col.cards[cardId] = had + 1;
      col.dust += E.dust.value[def.rarity];
    }
  };
  for (const e of state.events) {
    at = e.at;
    switch (e.kind) {
      case 'pack': {
        const p = E.packs[e.pack];
        col.packsOpened++;
        if (e.paid === 'coins') col.coinsSpent += p.price;
        if (e.paid === 'ticket') col.ticketsUsed++;
        if (e.paid === 'dust') col.dust = Math.max(0, col.dust - (DUST_FOR_PACK[e.pack] ?? 0));
        const weight = e.pack === 'gold' ? 2 : 1;
        col.sinceEpic += weight;
        col.sinceLegendary += weight;
        for (const id of e.cards) {
          add(id);
          const r = CARD_BY_ID[id]?.rarity;
          if (r === 'legendary') col.sinceLegendary = 0;
          if (r === 'epic' || r === 'legendary') col.sinceEpic = 0;
        }
        col.wish += p.wish;
        if (e.wishPick) {
          col.wish = Math.max(0, col.wish - E.wishThreshold);
          add(e.wishPick);
        }
        break;
      }
      case 'craft':
        col.dust = Math.max(0, col.dust - e.dust);
        add(e.card);
        break;
      case 'grant':
        col.dust += e.dust;
        break;
      case 'fuse': {
        // Two devices can fuse the same duplicates while offline. Replaying the
        // second one must not hand out a free card, so it only pays out when
        // every duplicate it names is still there.
        const covered = Object.entries(e.spent).every(([id, n]) => (col.cards[id] ?? 0) - n >= 1);
        if (covered) {
          for (const [id, n] of Object.entries(e.spent)) col.cards[id] = (col.cards[id] ?? 0) - n;
          add(e.got);
        }
        break;
      }
      case 'feed':
        break;
      case 'feeder':
        col.coinsSpent += E.feederCost;
        break;
      case 'select':
        if (col.pets.includes(e.pet)) col.activePet = e.pet;
        break;
      case 'skin':
        col.skinOn[e.pet] = e.on;
        break;
    }
    if (e.id.startsWith('ms-')) {
      const n = Number(e.id.slice(3).split('-')[0]);
      if (n && !col.milestonesClaimed.includes(n)) col.milestonesClaimed.push(n);
    }
  }
  return col;
}

export interface Wallet {
  coins: number;
  tickets: number;
}

export function wallet(earned: number, tickets: number, col: Collection): Wallet {
  return { coins: Math.max(0, Math.round(earned - col.coinsSpent)), tickets: Math.max(0, tickets - col.ticketsUsed) };
}

/** Care events for computeCare: unlocks (Tomi from the start) plus feeds and selections. */
export function careEvents(state: PetState, col: Collection, startedAt: number): import('./care').CareEvent[] {
  const out: import('./care').CareEvent[] = [{ at: startedAt, kind: 'unlock', pet: 'tomi' }];
  for (const [pet, t] of Object.entries(col.unlockedAt)) out.push({ at: t, kind: 'unlock', pet: pet as PetId });
  for (const e of state.events) {
    if (e.kind === 'feed' || e.kind === 'select' || e.kind === 'feeder') out.push({ at: e.at, kind: e.kind, pet: e.pet });
  }
  return out.sort((a, b) => a.at - b.at);
}

// ---------------------------------------------------------------- opening packs

export type Rng = () => number;

/** Deterministic RNG so a pack can be replayed in a test. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const byRarity: Record<Rarity, CardDef[]> = { common: [], rare: [], epic: [], legendary: [] };
for (const c of CARDS) byRarity[c.rarity].push(c);

function rollRarity(rand: Rng, min: Rarity | null): Rarity {
  const x = rand();
  const r = x < E.rates.legendary ? 'legendary' : x < E.rates.legendary + E.rates.epic ? 'epic' : x < E.rates.legendary + E.rates.epic + E.rates.rare ? 'rare' : 'common';
  return min && RARITIES.indexOf(r) < RARITIES.indexOf(min) ? min : r;
}

function pickCard(rand: Rng, rarity: Rarity, owned: Record<string, number>): CardDef {
  const pool = byRarity[rarity];
  const missing = pool.filter((c) => !owned[c.id]);
  const from = missing.length && rand() < E.newCardBias ? missing : pool;
  const weights = from.map((c) => (c.isPet || c.isSkin ? PET_BY_ID[c.pet].petCardWeight : 1));
  let x = rand() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < from.length; i++) if ((x -= weights[i]) <= 0) return from[i];
  return from[from.length - 1];
}

/** Roll one pack's cards. `col` is the collection before opening (for pity and new-card bias). */
export function rollPack(pack: PackKind, col: Collection, rand: Rng): string[] {
  const p = E.packs[pack];
  const weight = pack === 'gold' ? 2 : 1;
  const rarities: Rarity[] = [];
  for (let i = 0; i < p.cards; i++) rarities.push(rollRarity(rand, null));
  if (p.guarantee && !rarities.some((r) => RARITIES.indexOf(r) >= RARITIES.indexOf(p.guarantee!))) rarities[0] = p.guarantee;
  if (col.sinceLegendary + weight >= E.pity.legendary && !rarities.includes('legendary')) rarities[0] = 'legendary';
  else if (col.sinceEpic + weight >= E.pity.epic && !rarities.some((r) => r === 'epic' || r === 'legendary')) rarities[0] = 'epic';
  const owned = { ...col.cards };
  const out: string[] = [];
  for (const r of rarities) {
    const card = pickCard(rand, r, owned);
    owned[card.id] = (owned[card.id] ?? 0) + 1;
    out.push(card.id);
  }
  return out;
}

/** One card of a given rarity, preferring cards not owned yet (used by the fusing forge). */
export function pickOfRarity(col: Collection, rarity: Rarity, rand: Rng): string {
  return pickCard(rand, rarity, col.cards).id;
}

/**
 * The pet card the wish counter should grant, if it is full. Cards the pack
 * itself just produced don't count: 150 packs of patience must not be spent on
 * a card the player got anyway.
 */
export function wishPick(col: Collection, afterPack: PackKind, pulled: string[] = []): string | null {
  if (col.wish + E.packs[afterPack].wish < E.wishThreshold) return null;
  const missing = CARDS.filter((c) => c.isPet && !col.cards[c.id] && !pulled.includes(c.id));
  if (!missing.length) return null;
  return missing.sort((a, b) => RARITIES.indexOf(b.rarity) - RARITIES.indexOf(a.rarity))[0].id;
}

// ---------------------------------------------------------------- costs

export const craftCost = (cardId: string): number => {
  const c = CARD_BY_ID[cardId];
  return Math.round(E.dust.craft[c.rarity] * (c.isPet || c.isSkin ? E.dust.petCraftMult : 1));
};

/** Duplicates of one rarity that can be fused (keeps one copy of every card). */
export function fusableCount(col: Collection, rarity: Rarity): number {
  return byRarity[rarity].reduce((a, c) => a + Math.max(0, (col.cards[c.id] ?? 0) - 1), 0);
}

/** Which duplicates to spend to fuse one card of the next rarity up. */
export function fuseSpend(col: Collection, rarity: Rarity): Record<string, number> | null {
  if (RARITIES.indexOf(rarity) >= 3 || fusableCount(col, rarity) < E.fuse) return null;
  const spent: Record<string, number> = {};
  let need = E.fuse;
  for (const c of byRarity[rarity]) {
    const spare = Math.max(0, (col.cards[c.id] ?? 0) - 1);
    const take = Math.min(spare, need);
    if (take > 0) {
      spent[c.id] = take;
      need -= take;
    }
    if (!need) break;
  }
  return need ? null : spent;
}

export const nextRarity = (r: Rarity): Rarity => RARITIES[Math.min(3, RARITIES.indexOf(r) + 1)];

/** Progress of each pet's card set. */
export function setProgress(col: Collection): { pet: PetId; have: number; total: number }[] {
  return PETS.map((p) => {
    const all = CARDS.filter((c) => c.pet === p.id);
    return { pet: p.id, have: all.filter((c) => col.cards[c.id]).length, total: all.length };
  });
}

export const hasSkin = (col: Collection, pet: PetId) => !!col.cards[SKIN_CARD[pet]];
