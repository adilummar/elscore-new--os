import { businessTodayIso } from '@/lib/time';

export interface DateRange {
  from: string;
  to: string;
}

const DAY_MS = 86_400_000;
const shift = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * The quick date filters on the Leads page, as UAE calendar days (YYYY-MM-DD). Worked out from the date text, never from the
 * computer's own midnight: converting that to UTC moved the 1st back to the last day of the month before.
 */
export const LEAD_DATE_FILTERS: ReadonlyArray<{ label: string; getRange: (now?: Date) => DateRange }> = [
  { label: 'Today', getRange: (now) => { const t = businessTodayIso(now); return { from: t, to: t }; } },
  { label: 'Yesterday', getRange: (now) => { const y = shift(businessTodayIso(now), -1); return { from: y, to: y }; } },
  {
    label: 'This Week',
    getRange: (now) => {
      const t = businessTodayIso(now);
      return { from: shift(t, -((new Date(`${t}T00:00:00Z`).getUTCDay() + 6) % 7)), to: t };
    },
  },
  // From the 1st of the current month to today: on 5 December, 1 to 5 December (owner decision 2026-12-29).
  { label: 'This Month', getRange: (now) => { const t = businessTodayIso(now); return { from: `${t.slice(0, 7)}-01`, to: t }; } },
];
