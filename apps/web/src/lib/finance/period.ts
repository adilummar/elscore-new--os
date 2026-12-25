import { businessToday } from '@/lib/time';
/** Date-range presets for Finance. Dates are calendar days (YYYY-MM-DD); "today" is the business-timezone day, like the API. */

export const PERIODS = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'prev-month', label: 'Previous month' },
  { value: 'quarter', label: 'This quarter' },
  { value: 'year', label: 'This year' },
  { value: 'custom', label: 'Custom range' },
] as const;

export type PeriodValue = (typeof PERIODS)[number]['value'];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The from/to dates for a preset. Unknown presets fall back to this month; custom keeps valid dates. */
export function resolvePeriod(period: string | undefined, from?: string, to?: string, now = businessToday()): { period: PeriodValue; from: string; to: string } {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const today = utc(y, m, now.getUTCDate());
  switch (period) {
    case 'today':
      return { period, from: iso(today), to: iso(today) };
    case 'week': {
      const back = (today.getUTCDay() + 6) % 7; // weeks start on Monday
      return { period, from: iso(utc(y, m, today.getUTCDate() - back)), to: iso(today) };
    }
    case 'prev-month':
      return { period, from: iso(utc(y, m - 1, 1)), to: iso(utc(y, m, 0)) };
    case 'quarter':
      return { period, from: iso(utc(y, m - (m % 3), 1)), to: iso(today) };
    case 'year':
      return { period, from: iso(utc(y, 0, 1)), to: iso(today) };
    case 'custom':
      if (from && to && DAY.test(from) && DAY.test(to) && from <= to) return { period, from, to };
      return { period: 'month', from: iso(utc(y, m, 1)), to: iso(today) };
    default:
      return { period: 'month', from: iso(utc(y, m, 1)), to: iso(today) };
  }
}

/**
 * Date range for a list filter, where no period means "any date". A custom range without both dates
 * does not filter yet (the person is still picking).
 */
export function listRange(period: string | undefined, from?: string, to?: string, now = businessToday()): { from?: string; to?: string } {
  if (!period) return {};
  if (period === 'custom' && !(from && to && DAY.test(from) && DAY.test(to) && from <= to)) return {};
  const r = resolvePeriod(period, from, to, now);
  return { from: r.from, to: r.to };
}

/**
 * Period choices for Reports: the usual presets, then each of the last twelve months ("m:2026-11")
 * and the last three years ("y:2025"), then a custom range. No choice means the last six months.
 */
export function reportPeriods(now = businessToday()): Array<{ value: string; label: string }> {
  const y = now.getUTCFullYear();
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = utc(y, now.getUTCMonth() - i, 1);
    return { value: `m:${iso(d).slice(0, 7)}`, label: d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) };
  });
  const years = [y, y - 1, y - 2].map((yr) => ({ value: `y:${yr}`, label: yr === y ? `${yr} so far` : `Year ${yr}` }));
  return [...PERIODS.filter((p) => p.value !== 'custom'), ...months, ...years, { value: 'custom', label: 'Custom range' }];
}

/** The from/to dates for a Reports period choice. Nothing chosen gives no dates, so the API uses the last six months. */
export function reportRange(period: string | undefined, from?: string, to?: string, now = businessToday()): { from?: string; to?: string } {
  const month = /^m:(\d{4})-(\d{2})$/.exec(period ?? '');
  if (month) {
    const yr = Number(month[1]);
    const mo = Number(month[2]) - 1;
    return { from: iso(utc(yr, mo, 1)), to: iso(utc(yr, mo + 1, 0)) };
  }
  const year = /^y:(\d{4})$/.exec(period ?? '');
  if (year) {
    const yr = Number(year[1]);
    const end = utc(yr, 11, 31);
    const today = utc(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return { from: iso(utc(yr, 0, 1)), to: iso(end < today ? end : today) };
  }
  return listRange(period, from, to, now);
}

/** Due-date choices on the receivables list. */
export const DUE_PERIODS = [
  { value: 'today', label: 'Due today' },
  { value: 'week', label: 'Due this week' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'custom', label: 'Custom range' },
] as const;

/** The due-date range for a due-date choice. Overdue means due before today; an unfinished custom range filters nothing. */
export function dueRange(period: string | undefined, from?: string, to?: string, now = businessToday()): { from?: string; to?: string } {
  const today = utc(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (period === 'overdue') return { to: iso(utc(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 1)) };
  // Bills fall due later in the week too, so this one runs to Sunday instead of stopping today.
  if (period === 'week') {
    const monday = today.getUTCDate() - ((today.getUTCDay() + 6) % 7);
    return { from: iso(utc(today.getUTCFullYear(), today.getUTCMonth(), monday)), to: iso(utc(today.getUTCFullYear(), today.getUTCMonth(), monday + 6)) };
  }
  if (period === 'today' || period === 'custom') return listRange(period, from, to, now);
  return {};
}

/** The last twelve billing months and the next two, newest first, as YYYY-MM. */
export function billingMonthOptions(now = businessToday()): Array<{ value: string; label: string }> {
  return Array.from({ length: 15 }, (_, i) => {
    const d = utc(now.getUTCFullYear(), now.getUTCMonth() + 2 - i, 1);
    return { value: iso(d).slice(0, 7), label: d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) };
  });
}

/** Charts need a trend, so they always cover at least the six months ending with the period. */
export function chartStart(from: string, to: string): string {
  const end = new Date(`${to}T00:00:00Z`);
  const sixBack = iso(utc(end.getUTCFullYear(), end.getUTCMonth() - 5, 1));
  return from < sixBack ? from : sixBack;
}

export function describeRange(from: string, to: string): string {
  const f = new Date(`${from}T00:00:00Z`);
  const t = new Date(`${to}T00:00:00Z`);
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', timeZone: 'UTC' };
  if (from === to) return f.toLocaleDateString('en-GB', { ...opts, year: 'numeric' });
  const sameYear = f.getUTCFullYear() === t.getUTCFullYear();
  return `${f.toLocaleDateString('en-GB', sameYear ? opts : { ...opts, year: 'numeric' })} to ${t.toLocaleDateString('en-GB', { ...opts, year: 'numeric' })}`;
}
