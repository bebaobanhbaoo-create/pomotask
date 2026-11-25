/**
 * Forest / sunlight rules (per the reference app's in-app guide):
 * - a completed pomodoro creates sunlight equal to its minutes (25 min → 25 g)
 * - a completed task creates 5 g
 * - first launch of the day creates 30 g; an N-day login streak adds N×6 g (N ≤ 80)
 * - sunlight ripens 24 h after creation and expires 24 h after ripening
 * - at most 800 g can be collected per day
 * - the tree grows through 12 stages based on total collected sunlight
 */
import { addDays, dayKey } from './dates';
import type { DayKey } from './types';

export const DAY_MS = 86_400_000;
export const DAILY_COLLECT_CAP = 800;
export const TASK_SUN = 5;
export const LOGIN_SUN = 30;
export const STREAK_SUN_PER_DAY = 6;
export const STREAK_CAP = 80;

export type SunSource = 'pomodoro' | 'task' | 'login' | 'streak';

export interface SunDrop {
  id: string;
  source: SunSource;
  grams: number;
  createdAt: number;
  collectedAt: number | null;
}

export interface ForestState {
  drops: SunDrop[];
  /** Total collected (all-time). */
  collected: number;
  /** Collected per day, for the daily cap. */
  collectedByDay: Record<DayKey, number>;
  lastLoginDay: DayKey | null;
  streak: number;
}

export const initialForest = (): ForestState => ({ drops: [], collected: 0, collectedByDay: {}, lastLoginDay: null, streak: 0 });

export type DropStatus = 'growing' | 'ready' | 'expired' | 'collected';

export function dropStatus(d: SunDrop, now: number): DropStatus {
  if (d.collectedAt !== null) return 'collected';
  if (now < d.createdAt + DAY_MS) return 'growing';
  if (now < d.createdAt + 2 * DAY_MS) return 'ready';
  return 'expired';
}

let seq = 0;
const newId = (now: number) => `${now.toString(36)}-${(seq++).toString(36)}`;

export function addDrop(f: ForestState, source: SunSource, grams: number, now: number): ForestState {
  if (grams <= 0) return f;
  return { ...f, drops: [...f.drops, { id: newId(now), source, grams: Math.round(grams), createdAt: now, collectedAt: null }] };
}

/** Called on app start; generates login + streak sunlight once per day. */
export function registerLogin(f: ForestState, now: number): ForestState {
  const today = dayKey(now);
  if (f.lastLoginDay === today) return f;
  const streak = f.lastLoginDay === addDays(today, -1) ? f.streak + 1 : 1;
  let next: ForestState = { ...f, lastLoginDay: today, streak };
  next = addDrop(next, 'login', LOGIN_SUN, now);
  next = addDrop(next, 'streak', Math.min(streak, STREAK_CAP) * STREAK_SUN_PER_DAY, now);
  return next;
}

/** Collect every ripe drop, respecting the daily cap. Returns grams collected. */
export function collectReady(f: ForestState, now: number): { state: ForestState; grams: number } {
  const today = dayKey(now);
  let room = DAILY_COLLECT_CAP - (f.collectedByDay[today] ?? 0);
  let got = 0;
  const drops = f.drops.map((d) => {
    if (room <= 0 || dropStatus(d, now) !== 'ready' || d.grams > room) return d;
    room -= d.grams;
    got += d.grams;
    return { ...d, collectedAt: now };
  });
  // Prune expired/old collected drops older than a week to keep state small.
  const pruned = drops.filter((d) => now - d.createdAt < 7 * DAY_MS);
  return {
    state: { ...f, drops: pruned, collected: f.collected + got, collectedByDay: { ...f.collectedByDay, [today]: (f.collectedByDay[today] ?? 0) + got } },
    grams: got,
  };
}

/** Cumulative grams needed to reach each of the 12 tree stages. */
export const STAGE_THRESHOLDS = [0, 100, 300, 600, 1000, 1600, 2400, 3400, 4600, 6000, 8000, 10500];

export function treeStage(collected: number): number {
  let s = 0;
  for (let i = 0; i < STAGE_THRESHOLDS.length; i++) if (collected >= STAGE_THRESHOLDS[i]) s = i;
  return s;
}

/** Earliest time a growing drop will ripen (for the "x h y m still needed" tip). */
export function nextRipeIn(f: ForestState, now: number): number | null {
  const growing = f.drops.filter((d) => dropStatus(d, now) === 'growing');
  if (!growing.length) return null;
  return Math.min(...growing.map((d) => d.createdAt + DAY_MS - now));
}
