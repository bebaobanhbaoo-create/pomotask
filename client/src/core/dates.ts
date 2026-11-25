import type { DayKey } from './types';

const pad = (n: number) => String(n).padStart(2, '0');

export function dayKey(d: Date | number): DayKey {
  const x = typeof d === 'number' ? new Date(d) : d;
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

export function parseDay(k: DayKey): Date {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(k: DayKey, n: number): DayKey {
  const d = parseDay(k);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

/** Adds months, clamping the day to the target month's length (Jan 31 + 1m = Feb 28/29). */
export function addMonths(k: DayKey, n: number): DayKey {
  const d = parseDay(k);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return dayKey(d);
}

export function weekday(k: DayKey): number {
  return parseDay(k).getDay();
}

/** Monday-based start of week. */
export function startOfWeek(k: DayKey): DayKey {
  const wd = weekday(k);
  return addDays(k, -((wd + 6) % 7));
}

export function startOfMonth(k: DayKey): DayKey {
  return k.slice(0, 8) + '01';
}

export function startOfYear(k: DayKey): DayKey {
  return k.slice(0, 5) + '01-01';
}

export function diffDays(a: DayKey, b: DayKey): number {
  return Math.round((parseDay(a).getTime() - parseDay(b).getTime()) / 86400000);
}

export function dayStartMs(k: DayKey): number {
  return parseDay(k).getTime();
}

export function today(now = Date.now()): DayKey {
  return dayKey(now);
}

/** "1h 25m" / "25m" / "0m" from seconds. */
export function formatDuration(seconds: number): string {
  const totalMin = Math.floor(seconds / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

/** "mm:ss" or "h:mm:ss". */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}
