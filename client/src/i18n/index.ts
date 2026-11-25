import { useSettings } from '@/data/store';
import { en, type Key } from './en';
import { vi } from './vi';

const dicts = { en, vi };
let current: 'en' | 'vi' = 'en';

export function setLanguage(l: 'en' | 'vi') {
  current = l;
}

export function t(key: Key, ...args: (string | number)[]): string {
  const s = dicts[current][key] ?? en[key] ?? key;
  return args.length ? s.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? '')) : s;
}

/** Re-render on language change. */
export function useT() {
  const lang = useSettings().language;
  current = lang;
  return t;
}

export const weekdayShort = () => t('wd_short').split(',');
export const weekdayMid = () => t('wd_mid').split(',');
export const monthNames = () => t('months').split(',');

export type { Key };
