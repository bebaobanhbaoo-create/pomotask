/**
 * Raising a pet: fullness, care points, levelling up — and down.
 *
 * Feeding is the only thing that raises a pet, and food only comes from
 * finished pomodoros, so the pet grows exactly as fast as you focus. Neglect
 * runs the other way: once fullness hits zero the pet loses points every hour
 * and can fall back to an earlier form.
 *
 * The whole thing is replayed from the event log plus the focus records, so
 * nothing has to be stored or synced beyond the events themselves. Days and the
 * sleep window are read in local time, so devices in the same timezone agree;
 * across timezones the numbers drift by the offset.
 */
import { addDays, dayKey } from '../dates';
import type { DayKey } from '../types';
import { CARE, ECONOMY, type CareRules, type Difficulty, type PetId } from './config';

const HOUR = 3_600_000;

export interface PetCare {
  /** 0–100. */
  hunger: number;
  /** Care points; levels come from these. */
  points: number;
  /** 0, 1 or 2 — which form the pet is in. */
  level: 0 | 1 | 2;
  /** Fullness is empty and the pet is losing points. */
  starving: boolean;
  /** Portions eaten today that counted for points. */
  fedToday: number;
  /** Points to the next form, or null at the final one. */
  nextAt: number | null;
  /** Points at which this form is lost, or null at form 1. */
  loseAt: number | null;
  /** Fullness is protected until this time by an auto feeder. */
  feederUntil: number | null;
}

export interface CareEvent {
  at: number;
  kind: 'unlock' | 'feed' | 'select' | 'feeder';
  pet: PetId;
}

export interface CareInput {
  events: CareEvent[];
  /** Pets standing on the taskbar right now: always awake, and hungrier for it. */
  shown?: PetId[];
  /** Days that had at least one real focus session. */
  focusDays: Set<DayKey>;
  /** The day the user first used the app (no penalties before it). */
  firstDay?: DayKey;
  difficulty?: Difficulty;
  now?: number;
}

export interface CareResult {
  pets: Record<string, PetCare>;
  /** Hours the active pet spent starving, per day — used to dock coins. */
  starvingHoursByDay: Record<DayKey, number>;
}

const emptyCare = (r: CareRules): PetCare => ({ hunger: r.startHunger, points: 0, level: 0, starving: false, fedToday: 0, nextAt: r.levelUp[1], loseAt: null, feederUntil: null });

/** Level with a gap between gaining and losing a form, so it cannot flicker. */
function applyLevel(c: PetCare, r: CareRules) {
  while (c.level < 2 && c.points >= r.levelUp[c.level + 1]) c.level++;
  while (c.level > 0 && c.points < r.levelDown[c.level]) c.level--;
  c.nextAt = c.level < 2 ? r.levelUp[c.level + 1] : null;
  c.loseAt = c.level > 0 ? r.levelDown[c.level] : null;
}

/**
 * Walk the timeline hour by hour. Steps are capped at an hour so a level change
 * lands on the right side of its threshold.
 */
export function computeCare(inp: CareInput): CareResult {
  const r = CARE[inp.difficulty ?? 'harsh'];
  const now = inp.now ?? Date.now();
  // A device whose clock runs ahead must not have its feeds disappear here.
  const events = inp.events.map((e) => (e.at > now ? { ...e, at: now } : e)).sort((a, b) => a.at - b.at);
  const pets: Record<string, PetCare> = {};
  const starvingHoursByDay: Record<DayKey, number> = {};
  const feedTimes: Record<string, number[]> = {};
  const shown = new Set(inp.shown ?? []);
  let active: PetId | null = null;
  let t = events.length ? events[0].at : now;
  let penalisedThrough = inp.firstDay ?? (events.length ? dayKey(events[0].at) : dayKey(now));

  /** Pets sleep at night: nothing drains while they do. */
  const asleep = (at: number) => {
    const h = new Date(at).getHours();
    return r.nightFrom > r.nightTo ? h >= r.nightFrom || h < r.nightTo : h >= r.nightFrom && h < r.nightTo;
  };

  /** Move every pet forward by `ms`. */
  const advance = (ms: number) => {
    if (ms <= 0 || asleep(t)) return;
    const hours = ms / HOUR;
    for (const [id, c] of Object.entries(pets)) {
      const onShow = shown.has(id as PetId);
      const factor = onShow ? r.shownFactor : id === active ? 1 : r.idleFactor;
      if (factor === 0) continue;
      const protectedByFeeder = c.feederUntil !== null && t < c.feederUntil;
      if (protectedByFeeder) {
        c.hunger = 100;
        continue;
      }
      const toEmpty = c.hunger / (r.hungerPerHour * factor);
      const starvingHours = Math.max(0, hours - toEmpty);
      c.hunger = Math.max(0, c.hunger - hours * r.hungerPerHour * factor);
      if (starvingHours > 0) {
        c.points = Math.max(0, c.points - starvingHours * r.pointsPerHourStarving * factor);
        if (id === active) {
          const d = dayKey(t);
          starvingHoursByDay[d] = (starvingHoursByDay[d] ?? 0) + starvingHours;
        }
      }
      c.starving = c.hunger <= 0;
      applyLevel(c, r);
    }
  };

  /** Days with no focus at all cost the active pet points. */
  const penaliseIdleDays = (until: number) => {
    if (!r.noFocusDayPenalty) return;
    const last = dayKey(until);
    let d = addDays(penalisedThrough, 1);
    while (d < last) {
      if (!inp.focusDays.has(d) && active && pets[active]) {
        pets[active].points = Math.max(0, pets[active].points - r.noFocusDayPenalty);
        applyLevel(pets[active], r);
      }
      penalisedThrough = d;
      d = addDays(d, 1);
    }
  };

  const step = (to: number) => {
    while (t < to) {
      const next = Math.min(to, t + HOUR);
      advance(next - t);
      t = next;
    }
    penaliseIdleDays(to);
  };

  for (const e of events) {
    step(e.at);
    if (e.kind === 'unlock') {
      pets[e.pet] ??= emptyCare(r);
      if (!active) active = e.pet;
    } else if (e.kind === 'select') {
      if (pets[e.pet]) active = e.pet;
    } else if (e.kind === 'feeder') {
      const c = (pets[e.pet] ??= emptyCare(r));
      c.feederUntil = e.at + ECONOMY.feederHours * HOUR;
      c.hunger = 100;
      c.starving = false;
    } else {
      const c = (pets[e.pet] ??= emptyCare(r));
      const day = dayKey(e.at);
      const times = (feedTimes[e.pet + day] ??= []);
      c.hunger = Math.min(100, c.hunger + r.feedHunger);
      c.starving = false;
      if (times.length < r.dailyFeedCap) c.points += r.feedPoints;
      times.push(e.at);
      applyLevel(c, r);
    }
  }
  step(now);

  const today = dayKey(now);
  for (const [id, c] of Object.entries(pets)) {
    c.fedToday = (feedTimes[id + today] ?? []).length;
    if (c.feederUntil !== null && c.feederUntil <= now) c.feederUntil = null;
  }
  return { pets, starvingHoursByDay };
}

/**
 * Food in hand: one portion per finished pomodoro that has not spoiled, minus
 * what has been fed since. `ends` are the end times of real (not manual) sessions.
 */
export function foodAvailable(ends: number[], feedTimes: number[], now: number, difficulty: Difficulty = 'harsh'): number {
  const since = now - CARE[difficulty].foodExpiryHours * HOUR;
  const earned = ends.filter((e) => e > since && e <= now).length;
  const used = feedTimes.filter((f) => f > since && f <= now).length;
  return Math.max(0, earned - used);
}

/** Coins kept after docking the days the active pet went hungry. */
export function coinsAfterStarving(coinsByDay: Record<DayKey, number>, starvingHoursByDay: Record<DayKey, number>, difficulty: Difficulty = 'harsh'): number {
  const penalty = CARE[difficulty].starvingCoinPenalty;
  let total = 0;
  for (const [day, coins] of Object.entries(coinsByDay)) {
    const share = Math.min(1, (starvingHoursByDay[day] ?? 0) / 24);
    total += coins * (1 - penalty * share);
  }
  return Math.round(total);
}
