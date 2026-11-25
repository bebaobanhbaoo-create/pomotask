/**
 * UI strings. The app ships in Vietnamese only; `en.ts` defines the key set
 * (and serves as fallback for any key missing from `vi.ts`).
 */
import { en, type Key } from './en';
import { vi } from './vi';

export function t(key: Key, ...args: (string | number)[]): string {
  const s = vi[key] ?? en[key] ?? key;
  return args.length ? s.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? '')) : s;
}

/** Kept as a hook so components read the same way as before. */
export function useT() {
  return t;
}

export const weekdayShort = () => t('wd_short').split(',');
export const weekdayMid = () => t('wd_mid').split(',');
export const monthNames = () => t('months').split(',');

export type { Key };
