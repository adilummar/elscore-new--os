"use client";

import * as React from 'react';
import Link from 'next/link';
import { CLASS_UPDATES_HREF, EXAMS_HREF } from '@/components/dashboard/tutor-home-view';
import { hoursText } from '../mentoring/class-view';
import { InfoTip } from '../mentoring/mentoring-ui';
import { todayIso } from '../tutors/[id]/TutorTimetable';
import { MonthPicker } from './MonthPicker';
import { tutorPortalApi } from './client';
import { monthOf } from './earnings-view';
import { Performance, Share, percentOf, performanceOf } from './performance-view';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';

function Total({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{value}</dd>
    </div>
  );
}

/** How much of one kind of work is done, with a way to the rest of it. */
function Progress({ label, share, none, href }: { label: string; share: Share; none: string; href: string }) {
  const left = share.of - share.done;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex items-baseline justify-between gap-2 text-sm">
          <span className="font-medium text-slate-900">{label}</span>
          <span className="tabular-nums text-slate-700">{share.of === 0 ? none : `${share.done} of ${share.of}`}</span>
        </div>
        {share.of > 0 && (
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
            <div className={left === 0 ? 'h-full bg-emerald-600' : 'h-full bg-amber-500'} style={{ width: `${percentOf(share)}%` }} />
          </div>
        )}
      </div>
      {left > 0 && <Link href={href} className={`inline-flex min-h-11 items-center rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-900 hover:bg-slate-50 ${FOCUS}`}>{left} left</Link>}
    </li>
  );
}

export function PerformanceView({ p, from, to }: { p: Performance; from: string; to: string }) {
  /** What is left opens on the same month. */
  const dates = `?from=${from}&to=${to}`;
  return (
    <div className="space-y-4" data-testid="performance">
      <dl className="grid grid-cols-2 gap-3">
        <Total label="Classes taught" value={String(p.classes)} />
        <Total label="Hours taught" value={hoursText(p.minutes)} />
      </dl>
      <section aria-label="Your work" className="rounded-lg border border-slate-200 bg-white">
        <ul className="divide-y divide-slate-100">
          <Progress label="Class updates sent" share={p.updates} none="No classes yet" href={`${CLASS_UPDATES_HREF}${dates}`} />
          <Progress label="Classes with every step done" share={p.steps} none="No classes yet" href={`${CLASS_UPDATES_HREF}${dates}`} />
          <Progress label="Exams evaluated" share={p.exams} none="No exams yet" href={`${EXAMS_HREF}${dates}`} />
        </ul>
      </section>
      {p.students.length > 0 && (
        <section aria-label="By student" className="rounded-lg border border-slate-200 bg-white">
          <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900">By student</h2>
          <ul className="divide-y divide-slate-100">
            {p.students.map((s) => (
              <li key={s.id} className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-3 text-sm">
                <span className="font-medium text-slate-900">{s.student}, {s.subject}</span>
                <span className="tabular-nums text-slate-700">{s.classes} {s.classes === 1 ? 'class' : 'classes'}, {hoursText(s.minutes)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** The signed-in tutor's own work, one month at a time. */
export function MyPerformance() {
  const thisMonth = monthOf(todayIso()).from;
  const [month, setMonth] = React.useState(thisMonth);
  const [data, setData] = React.useState<Performance | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    const { from, to } = monthOf(month);
    setData(null);
    setError(null);
    Promise.all([tutorPortalApi(`/tutor-portal/classes?from=${from}&to=${to}`), tutorPortalApi(`/tutor-portal/exams?from=${from}&to=${to}`)])
      .then(([classes, exams]) => { if (!cancelled) setData(performanceOf(classes, exams)); })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error && e.message ? e.message : 'Your performance could not be loaded.'); });
    return () => { cancelled = true; };
  }, [month]);
  return (
    <section aria-label="My performance" className="space-y-4" data-testid="my-performance">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-xl font-semibold text-slate-900">My performance</h1>
        <InfoTip about="the numbers">A class counts as taught once your Mentor verifies it.</InfoTip>
        <MonthPicker month={month} last={thisMonth} onChange={setMonth} />
      </div>
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {!data && !error && <p role="status" className="h-96 text-sm text-slate-600">Loading your performance</p>}
      {data && <PerformanceView p={data} {...monthOf(month)} />}
      <Link href="/settings/performance" className={`inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline ${FOCUS}`}>HR reviews and goals</Link>
    </section>
  );
}
