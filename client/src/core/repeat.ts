import { addDays, addMonths, weekday } from './dates';
import type { DayKey, RepeatRule } from './types';

/**
 * Next due date of a repeating task after `from` (the current due date,
 * or today when the task had none).
 */
export function nextOccurrence(rule: RepeatRule, from: DayKey): DayKey {
  const every = Math.max(1, rule.every);
  switch (rule.unit) {
    case 'day':
      return addDays(from, every);
    case 'month':
      return addMonths(from, every);
    case 'year':
      return addMonths(from, 12 * every);
    case 'week': {
      const days = [...new Set(rule.weekdays)].sort((a, b) => a - b);
      if (days.length === 0) return addDays(from, 7 * every);
      const wd = weekday(from);
      // Later weekday in the same week (weeks are Mon-based; Sunday = 7).
      const norm = (d: number) => (d === 0 ? 7 : d);
      const sorted = days.map(norm).sort((a, b) => a - b);
      const later = sorted.find((d) => d > norm(wd));
      if (later !== undefined) return addDays(from, later - norm(wd));
      // Otherwise first selected weekday of the week `every` weeks ahead.
      const mondayThisWeek = addDays(from, -(norm(wd) - 1));
      return addDays(mondayThisWeek, 7 * every + sorted[0] - 1);
    }
  }
}

export function describeRepeat(rule: RepeatRule, t: (k: string, ...a: (string | number)[]) => string, weekdayNames: string[]): string {
  const every = Math.max(1, rule.every);
  switch (rule.unit) {
    case 'day':
      return every === 1 ? t('tsk_every_day') : `${t('tsk_every')} ${every} ${t('tsk_days')}`;
    case 'week': {
      const names = [...rule.weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => weekdayNames[d]).join(', ');
      return every === 1 ? t('tsk_every_week', names) : t('tsk_every_weeks', names, every);
    }
    case 'month':
      return every === 1 ? t('tsk_every_month') : `${t('tsk_every')} ${every} ${t('tsk_months')}`;
    case 'year':
      return every === 1 ? t('tsk_every_year') : `${t('tsk_every')} ${every} ${t('tsk_years')}`;
  }
}
