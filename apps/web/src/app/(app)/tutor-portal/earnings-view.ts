import type { EarningsData } from '../mentoring/class-view';
import { addDays, shiftDate } from '../mentoring/timetable-view';

/** Where a class stands for the tutor's pay: consumed, waiting on the tutor, or waiting on the Mentor. */
export type PayState = 'CONSUMED' | 'YOURS' | 'MENTOR';
export const PAY_STATES: readonly PayState[] = ['CONSUMED', 'YOURS', 'MENTOR'];

export interface PayEntry {
  id: string;
  date: string;
  subject: string;
  state: PayState;
  minutes: number;
  /** Set only for a consumed class. */
  verified?: EarningsData['verified'][number];
  /** The Mentor sent the update back, so it has to be corrected rather than finished. */
  returned?: boolean;
}

export function payEntries(data: EarningsData): PayEntry[] {
  return [
    ...data.verified.map((v): PayEntry => ({ id: v.sessionId, date: v.date, subject: v.subject, state: 'CONSUMED', minutes: v.verifiedMinutes, verified: v })),
    ...data.pending.map((p): PayEntry => ({
      id: p.sessionId, date: p.date, subject: p.subject, minutes: p.pendingMinutes,
      state: p.status === 'AWAITING_MENTOR_VERIFICATION' ? 'MENTOR' : 'YOURS', returned: p.status === 'RETURNED_FOR_CORRECTION',
    })),
  ];
}

export const minutesIn = (entries: readonly PayEntry[], state: PayState) => entries.filter((e) => e.state === state).reduce((n, e) => n + e.minutes, 0);

/** The day shown first: the earliest one with work for the tutor, else the latest one with a class. */
export function firstDay(entries: readonly PayEntry[]): string | null {
  const days = (list: readonly PayEntry[]) => list.map((e) => e.date).sort();
  return days(entries.filter((e) => e.state === 'YOURS'))[0] ?? days(entries).at(-1) ?? null;
}

/** The first and last date of the month a date is in. */
export function monthOf(date: string): { from: string; to: string } {
  const from = `${date.slice(0, 7)}-01`;
  return { from, to: addDays(`${addDays(from, 31).slice(0, 7)}-01`, -1) };
}

/** The first date of the month before or after. */
export const shiftMonth = (date: string, direction: 1 | -1) => shiftDate('monthly', date, direction);

/** Blank days before the 1st in a calendar that starts on Monday. */
export const leadingBlanks = (from: string) => (new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7;
