"use client";

import * as React from 'react';
import Link from 'next/link';
import { CheckCircle2, ChevronLeft, ChevronRight, Clock, ListTodo, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { CLASS_UPDATES_HREF, hoursOf } from '@/components/dashboard/tutor-home-view';
import { cn } from '@/lib/utils';
import { EarningsData, hoursText } from '../mentoring/class-view';
import { InfoTip } from '../mentoring/mentoring-ui';
import { datesOf, dayLabel, longDayLabel } from '../mentoring/timetable-view';
import { todayIso } from '../tutors/[id]/TutorTimetable';
import { tutorPortalApi } from './client';
import { PAY_STATES, PayEntry, PayState, firstDay, leadingBlanks, minutesIn, monthOf, payEntries, shiftMonth } from './earnings-view';

const money = (n: number | null, currency: string | null) => (n === null ? 'No rate set' : `${currency ?? 'INR'} ${n.toFixed(2)}`);

/** One colour, icon and word per state, the same in the totals, the calendar and the day below it. */
const LOOK: Record<PayState, { label: string; icon: LucideIcon; box: string; text: string }> = {
  CONSUMED: { label: 'Consumed', icon: CheckCircle2, box: 'border-emerald-300 bg-emerald-100', text: 'text-emerald-800' },
  YOURS: { label: 'Finish your steps', icon: ListTodo, box: 'border-amber-300 bg-amber-100', text: 'text-amber-900' },
  MENTOR: { label: 'With your Mentor', icon: Clock, box: 'border-sky-300 bg-sky-100', text: 'text-sky-800' },
};
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';

/** The totals, which are also the key to the colours in the calendar. */
function Totals({ data, entries }: { data: EarningsData; entries: PayEntry[] }) {
  const estimate = money(data.totals.estimatedAmount, data.verified.find((v) => v.currency)?.currency ?? null);
  return (
    <dl className="grid gap-2 sm:grid-cols-3">
      {PAY_STATES.map((s) => {
        const look = LOOK[s];
        return (
          <div key={s} className={cn('flex items-baseline justify-between gap-2 rounded-lg border px-4 py-3 sm:block', look.box, look.text)}>
            <dt className="flex items-center gap-1.5 text-sm font-medium"><look.icon className="h-4 w-4 shrink-0" aria-hidden="true" />{look.label}</dt>
            <dd className="text-lg font-semibold tabular-nums sm:mt-1">{hoursText(minutesIn(entries, s))}{s === 'CONSUMED' && <span className="ml-2 text-sm font-medium">{estimate}</span>}</dd>
          </div>
        );
      })}
    </dl>
  );
}

function Payment({ v }: { v: EarningsData['verified'][number] }) {
  const paid = v.payroll
    ? `${v.payroll.paymentStatus === 'PAID' ? `Paid${v.payroll.paidAt ? ` ${dayLabel(v.payroll.paidAt.slice(0, 10))}` : ''}` : 'Unpaid'}, ${money(v.payroll.amount, v.payroll.currency)}${v.payroll.period ? ` (${v.payroll.period})` : ''}`
    : v.finance
      ? `${v.finance.paymentStatus === 'PAID' ? 'Paid' : v.finance.paymentStatus === 'PART_PAID' ? 'Part paid' : 'Unpaid'}, ${money(v.finance.amount, v.finance.currency)} (${v.finance.statementNumber}, ${v.finance.period})`
      : 'Not in payroll yet';
  return (
    <>
      <p className="text-sm text-slate-600">{money(v.estimatedAmount, v.currency)}{v.estimatedAmount === null ? '' : ' estimate'}. {paid}</p>
      {v.adjustments.map((a) => <p key={a.at} className="text-sm text-amber-800">Correction {a.deltaMinutes > 0 ? '+' : ''}{a.deltaMinutes} min: {a.reason}</p>)}
    </>
  );
}

/** The classes of the chosen day, each with what happens next. */
function DayPanel({ date, entries }: { date: string; entries: PayEntry[] }) {
  return (
    <section aria-label={longDayLabel(date)} className="rounded-lg border border-slate-200 bg-white" data-testid="earnings-day">
      <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900" aria-live="polite">{longDayLabel(date)}</h2>
      <ul className="divide-y divide-slate-100">
        {entries.map((e) => {
          const look = LOOK[e.state];
          return (
            <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <div className="mr-auto min-w-0">
                <p className="text-sm font-medium text-slate-900">{e.subject}, {hoursText(e.minutes)}</p>
                {e.verified && <Payment v={e.verified} />}
              </div>
              <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium', look.box, look.text)}><look.icon className="h-3.5 w-3.5" aria-hidden="true" />{e.returned ? 'Sent back to you' : look.label}</span>
              {e.state === 'YOURS' && <Link href={`${CLASS_UPDATES_HREF}?date=${e.date}`} className={cn('inline-flex min-h-11 items-center rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-900 hover:bg-slate-50', FOCUS)}>Open class</Link>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** One month of the tutor's classes as a calendar, coloured by where each stands for pay. Choosing a day shows its classes. */
export function EarningsView({ data }: { data: EarningsData }) {
  const entries = payEntries(data);
  const [picked, setPicked] = React.useState<string | null>(() => firstDay(entries));
  const today = todayIso();
  const on = (d: string) => entries.filter((e) => e.date === d);
  return (
    <div className="space-y-4" data-testid="earnings">
      <Totals data={data} entries={entries} />
      {data.totals.classesWithoutRate > 0 && <p className="text-sm text-amber-800">Classes with no rate set: {data.totals.classesWithoutRate}. HR sets the rate.</p>}

      <div className="rounded-lg border border-slate-200 bg-white p-2 sm:p-3">
        <div className="grid grid-cols-7 gap-1 pb-1 text-center text-xs font-medium text-slate-600" aria-hidden="true">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d}>{d}</span>)}
        </div>
        <div className="grid grid-cols-7 gap-1" data-testid="earnings-calendar">
          {Array.from({ length: leadingBlanks(data.from) }, (_, n) => <span key={`blank-${n}`} />)}
          {datesOf(data.from, data.to).map((d) => {
            const day = on(d);
            const states = PAY_STATES.filter((s) => day.some((e) => e.state === s));
            const number = <span className={cn('inline-flex h-6 w-6 items-center justify-center rounded-full text-xs tabular-nums', d === today ? 'bg-brand-700 font-semibold text-white' : day.length ? 'font-semibold text-slate-900' : 'text-slate-500')}>{Number(d.slice(8))}</span>;
            const cell = 'flex min-h-16 flex-col items-center gap-1 rounded-md border px-0.5 py-1 sm:min-h-20 sm:items-stretch sm:px-1';
            if (!day.length) return <div key={d} className={cn(cell, 'border-transparent bg-slate-50')}>{number}</div>;
            return (
              <button key={d} type="button" aria-pressed={picked === d} onClick={() => setPicked(d)}
                aria-label={`${longDayLabel(d)}: ${states.map((s) => `${hoursText(minutesIn(day, s))} ${LOOK[s].label.toLowerCase()}`).join(', ')}`}
                className={cn(cell, 'bg-white transition-colors hover:bg-slate-50', FOCUS, picked === d ? 'border-brand-700 ring-1 ring-brand-700' : 'border-slate-200')}>
                {number}
                {states.map((s) => {
                  const look = LOOK[s];
                  return <span key={s} className={cn('flex w-full items-center justify-center gap-1 whitespace-nowrap rounded border py-0.5 text-xs font-medium tabular-nums', look.box, look.text)}><look.icon className="hidden h-3.5 w-3.5 sm:block" aria-hidden="true" />{hoursOf(minutesIn(day, s))}</span>;
                })}
              </button>
            );
          })}
        </div>
        {entries.length === 0 && <p className="px-1 pt-3 text-center text-sm text-slate-600">No classes to show this month.</p>}
      </div>

      {picked && <DayPanel date={picked} entries={on(picked)} />}
    </div>
  );
}

/** The signed-in tutor's own classes and earnings, one month at a time. */
export function MyEarnings() {
  const [month, setMonth] = React.useState(() => monthOf(todayIso()).from);
  const [data, setData] = React.useState<EarningsData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    const { from, to } = monthOf(month);
    setData(null);
    setError(null);
    tutorPortalApi(`/tutor-portal/earnings?from=${from}&to=${to}`)
      .then((d: EarningsData) => !cancelled && setData(d))
      .catch((e: unknown) => !cancelled && setError(e instanceof Error && e.message ? e.message : 'Your earnings could not be loaded.'));
    return () => { cancelled = true; };
  }, [month]);
  const title = longDayLabel(month).replace(/^\w+, 1 /, '');
  return (
    <section aria-label="My earnings" className="space-y-4" data-testid="my-earnings">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-xl font-semibold text-slate-900">My earnings</h1>
        <InfoTip about="the amount">{data?.note ?? 'The amount is an estimate. The amount that is paid comes from the payroll run.'}</InfoTip>
        <div role="group" aria-label="Month" className="flex items-center gap-1 sm:ml-auto">
          <Button type="button" variant="outline" className="h-11 w-11 p-0" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></Button>
          <span className="w-36 text-center text-sm font-semibold text-slate-900" aria-live="polite">{title}</span>
          <Button type="button" variant="outline" className="h-11 w-11 p-0" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>
        </div>
      </div>
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {!data && !error && <p role="status" className="h-96 text-sm text-slate-600">Loading your earnings</p>}
      {data && <EarningsView key={data.from} data={data} />}
    </section>
  );
}
