/**
 * Class hours as agreed with the parent: an amount per week, per two weeks or per month. The system stores the amount for a month of four
 * weeks together with the period it was agreed in, so 4 hours a week is kept as 16 and always reads back as 4 a week.
 */
import { FREQUENCIES, Frequency, PERIODS_IN_MONTH } from '@/app/(app)/mentoring/subject-schedule';

export type HoursPeriod = Frequency;

export const PERIOD_OPTIONS: ReadonlyArray<{ value: HoursPeriod; label: string }> = [
  { value: 'WEEKLY', label: 'per week' },
  { value: 'BIWEEKLY', label: 'per 2 weeks' },
  { value: 'MONTHLY', label: 'per month' },
];

/** The stored period; hours from before periods were recorded read as per month. */
export const periodOf = (value: unknown): HoursPeriod => FREQUENCIES.find((f) => f === value) ?? 'MONTHLY';

/** What is stored: the hours in a month of four weeks. */
export const toMonthly = (hours: number, period: HoursPeriod): number => Math.round(hours * PERIODS_IN_MONTH[period] * 100) / 100;

/** The amount that was agreed, from what is stored. Null when no hours are set. */
export function toAgreed(monthlyHours: unknown, period: HoursPeriod): number | null {
  const n = Number(monthlyHours);
  return Number.isFinite(n) && n > 0 ? Math.round((n / PERIODS_IN_MONTH[period]) * 10_000) / 10_000 : null;
}

const WORDS: Record<HoursPeriod, string> = { WEEKLY: 'a week', BIWEEKLY: 'every 2 weeks', MONTHLY: 'a month' };

/** "4 h a week", or null when no hours are set. */
export function agreedLabel(monthlyHours: unknown, period: unknown): string | null {
  const p = periodOf(period);
  const n = toAgreed(monthlyHours, p);
  return n === null ? null : `${n} h ${WORDS[p]}`;
}
