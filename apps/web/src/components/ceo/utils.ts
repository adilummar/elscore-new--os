import { BUSINESS_TIMEZONE } from '@/lib/time';

export type PeriodParams = { from?: string; to?: string; period?: string };

/** The Sales Head and CEO screens all open on this month, so their figures match the Sales report. */
export const DEFAULT_PERIOD = 'month';

const LABELS: Record<string, string> = { today: 'Today', '7d': 'Last 7 days', month: 'This month', '30d': 'Last 30 days' };
const DAY_MS = 86_400_000;

export const periodLabel = (params: PeriodParams): string =>
  params.from ? 'Selected period' : LABELS[params.period ?? DEFAULT_PERIOD] ?? LABELS[DEFAULT_PERIOD]!;

/** Whole UAE days. from is included and to is not; the last 7 or 30 days include today. */
export function resolvePeriod(params: PeriodParams, now = new Date()): { from: string; to: string } {
  if (params.from) return { from: params.from, to: params.to || now.toISOString() };
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(now).split('-').map(Number) as [number, number, number];
  // The UAE is always four hours ahead of UTC.
  const uae = (month: number, day: number) => new Date(Date.UTC(y, month - 1, day, -4));
  const tomorrow = uae(m, d + 1);
  const range = (from: Date, to: Date) => ({ from: from.toISOString(), to: to.toISOString() });
  switch (params.period) {
    case 'today': return range(uae(m, d), tomorrow);
    case '7d': return range(new Date(tomorrow.getTime() - 7 * DAY_MS), tomorrow);
    case '30d': return range(new Date(tomorrow.getTime() - 30 * DAY_MS), tomorrow);
    default: return range(uae(m, 1), uae(m + 1, 1));
  }
}

export function resolvePeriodToQueryString(params: PeriodParams): string {
  return `?${new URLSearchParams(resolvePeriod(params))}`;
}
