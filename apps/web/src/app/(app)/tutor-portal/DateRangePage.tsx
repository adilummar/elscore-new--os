"use client";

import * as React from 'react';
import { Input } from '@/components/ui/Input';
import { InfoTip } from '../mentoring/mentoring-ui';
import { addDays, todayIso } from '../tutors/[id]/TutorTimetable';

/** The dates a link can ask a list to open on: ?date= for one day, or ?from= and ?to=. */
export interface AskedDates { date?: string; from?: string; to?: string }
const isDate = (v?: string): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
export function askedRange(a: AskedDates = {}): { from: string; to: string } | null {
  if (isDate(a.date)) return { from: a.date, to: a.date };
  return isDate(a.from) && isDate(a.to) && a.from <= a.to ? { from: a.from, to: a.to } : null;
}

/** A tutor page that lists something for a range of dates: the title, the two dates, and the list below. */
export function DateRangePage({ title, daysBack, daysAhead, asked, info, children }: { title: string; daysBack: number; daysAhead: number; asked?: AskedDates; info?: string; children: (from: string, to: string) => React.ReactNode }) {
  const [range, setRange] = React.useState(() => askedRange(asked) ?? { from: addDays(todayIso(), -daysBack), to: addDays(todayIso(), daysAhead) });
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <header className="flex flex-wrap items-center gap-2">
        <div className="mr-auto flex items-center gap-2"><h1 className="text-xl font-semibold text-slate-900">{title}</h1>{info && <InfoTip about={title}>{info}</InfoTip>}</div>
        <div className="flex gap-2">
          <label className="text-sm"><span className="sr-only">From</span><Input type="date" className="h-9" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} /></label>
          <label className="text-sm"><span className="sr-only">To</span><Input type="date" className="h-9" value={range.to} min={range.from} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} /></label>
        </div>
      </header>
      {children(range.from, range.to)}
    </div>
  );
}
