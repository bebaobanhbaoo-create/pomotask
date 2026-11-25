/**
 * Forest / sunlight rules (per the reference app's in-app guide):
 * - a completed pomodoro creates sunlight equal to its minutes (25 min → 25 g)
 * - a completed task creates 5 g
 * - first launch of the day creates 30 g; an N-day login streak adds N×6 g (N ≤ 80)
 * - sunlight ripens 24 h after creation and expires 24 h after ripening
 * - at most 800 g can be collected per day
 * - the tree grows through 12 stages based on total collected sunlight
 *
 * Multi-device: every drop has a deterministic id (login-<day>, pomo-<record id>,
 * task-<task id>) and every collected drop is written to a ledger, so two
 * devices' states can be merged without double-counting or losing sunlight.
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
  /** dropId → grams, for every collected drop (never pruned). */
  ledger: Record<string, number>;
  /** Total collected = sum of the ledger (kept for display/ranking). */
  collected: number;
  /** Collected per day, for the daily cap. */
  collectedByDay: Record<DayKey, number>;
  lastLoginDay: DayKey | null;
  streak: number;
}

export const initialForest = (): ForestState => ({ drops: [], ledger: {}, collected: 0, collectedByDay: {}, lastLoginDay: null, streak: 0 });

/** Accept states saved by earlier versions (no ledger). */
export function normalizeForest(f: Partial<ForestState> | null | undefined): ForestState {
  const base = initialForest();
  if (!f) return base;
  const ledger = f.ledger ?? (f.collected ? { legacy: f.collected } : {});
  return { ...base, ...f, ledger, collected: sumLedger(ledger) };
}

const sumLedger = (l: Record<string, number>) => Object.values(l).reduce((a, b) => a + b, 0);

export type DropStatus = 'growing' | 'ready' | 'expired' | 'collected';

export function dropStatus(d: SunDrop, now: number): DropStatus {
  if (d.collectedAt !== null) return 'collected';
  if (now < d.createdAt + DAY_MS) return 'growing';
  if (now < d.createdAt + 2 * DAY_MS) return 'ready';
  return 'expired';
}

let seq = 0;
const randomId = (now: number) => `${now.toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/** Add a drop; a drop with the same id is never added twice. */
export function addDrop(f: ForestState, source: SunSource, grams: number, now: number, id?: string): ForestState {
  if (grams <= 0) return f;
  const dropId = id ?? randomId(now);
  if (f.drops.some((d) => d.id === dropId) || dropId in f.ledger) return f;
  return { ...f, drops: [...f.drops, { id: dropId, source, grams: Math.round(grams), createdAt: now, collectedAt: null }] };
}

/** Called on app start; generates login + streak sunlight once per day. */
export function registerLogin(f: ForestState, now: number): ForestState {
  const today = dayKey(now);
  if (f.lastLoginDay === today) return f;
  const streak = f.lastLoginDay === addDays(today, -1) ? f.streak + 1 : 1;
  let next: ForestState = { ...f, lastLoginDay: today, streak };
  next = addDrop(next, 'login', LOGIN_SUN, now, `login-${today}`);
  next = addDrop(next, 'streak', Math.min(streak, STREAK_CAP) * STREAK_SUN_PER_DAY, now, `streak-${today}`);
  return next;
}

/** Collect every ripe drop, respecting the daily cap. Returns grams collected. */
export function collectReady(f: ForestState, now: number): { state: ForestState; grams: number } {
  const today = dayKey(now);
  let room = DAILY_COLLECT_CAP - (f.collectedByDay[today] ?? 0);
  let got = 0;
  const ledger = { ...f.ledger };
  const drops = f.drops.map((d) => {
    if (room <= 0 || dropStatus(d, now) !== 'ready' || d.grams > room) return d;
    room -= d.grams;
    got += d.grams;
    ledger[d.id] = d.grams;
    return { ...d, collectedAt: now };
  });
  // Prune drops older than a week to keep state small (the ledger keeps totals).
  const pruned = drops.filter((d) => now - d.createdAt < 7 * DAY_MS);
  return {
    state: { ...f, drops: pruned, ledger, collected: sumLedger(ledger), collectedByDay: { ...f.collectedByDay, [today]: (f.collectedByDay[today] ?? 0) + got } },
    grams: got,
  };
}

/** Merge two devices' forest states (commutative; nothing is counted twice). */
export function mergeForest(a: ForestState, b: ForestState): ForestState {
  const x = normalizeForest(a);
  const y = normalizeForest(b);
  const ledger = { ...x.ledger };
  for (const [k, g] of Object.entries(y.ledger)) ledger[k] = Math.max(ledger[k] ?? 0, g);
  const drops = new Map<string, SunDrop>();
  for (const d of [...x.drops, ...y.drops]) {
    const cur = drops.get(d.id);
    if (!cur) drops.set(d.id, d);
    else if (d.collectedAt !== null && (cur.collectedAt === null || d.collectedAt < cur.collectedAt)) drops.set(d.id, d);
  }
  // A drop in the ledger is collected even if this copy didn't know it.
  for (const [id, d] of drops) if (d.collectedAt === null && id in ledger) drops.set(id, { ...d, collectedAt: d.createdAt + DAY_MS });
  const collectedByDay = { ...x.collectedByDay };
  for (const [k, v] of Object.entries(y.collectedByDay)) collectedByDay[k] = Math.max(collectedByDay[k] ?? 0, v);
  const later = (x.lastLoginDay ?? '') >= (y.lastLoginDay ?? '') ? x : y;
  const other = later === x ? y : x;
  return {
    drops: [...drops.values()].sort((p, q) => p.createdAt - q.createdAt),
    ledger,
    collected: sumLedger(ledger),
    collectedByDay,
    lastLoginDay: later.lastLoginDay,
    streak: later.lastLoginDay === other.lastLoginDay ? Math.max(x.streak, y.streak) : later.streak,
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
