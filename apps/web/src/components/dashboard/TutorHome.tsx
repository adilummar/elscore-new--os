"use client";

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, CalendarDays, CheckCircle2, ClipboardList, RefreshCw } from 'lucide-react';
import { tutorPortalApi } from '@/app/(app)/tutor-portal/client';
import { STATE_TONE, timeLabel, type ClassItem, type EarningsData } from '@/app/(app)/mentoring/class-view';
import type { ExamItem } from '@/app/(app)/mentoring/exam-view';
import { longDayLabel } from '@/app/(app)/mentoring/timetable-view';
import { addDays, todayIso } from '@/app/(app)/tutors/[id]/TutorTimetable';
import {
  Banner, Empty, FOCUS, ListSkeleton, MUTED, PANEL, PageHeader, Section, StatTile, StatusChip, chipTone, linkButton,
} from '@/app/(app)/mentoring/mentoring-ui';
import { CLASS_UPDATES_HREF, EARNINGS_HREF, EXAMS_HREF, LOOK_AHEAD_DAYS, LOOK_BACK_DAYS, classesOn, hoursOf, tutorTodo } from './tutor-home-view';

const monthStart = (day: string) => `${day.slice(0, 7)}-01`;

interface Data {
  classes: ClassItem[] | null;
  exams: ExamItem[] | null;
  earnings: EarningsData | null;
}

/**
 * A tutor's home: today's classes, what is waiting on them (updates to send or correct, exam papers to confirm and evaluate), and
 * this month's verified hours. Every request starts from who is signed in, so a tutor only ever sees their own work. Each part loads
 * on its own: one that fails says so by name instead of showing a zero.
 */
export default function TutorHome() {
  const [today] = React.useState(todayIso);
  const [data, setData] = React.useState<Data>({ classes: null, exams: null, earnings: null });
  const [failed, setFailed] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(async () => {
    setLoading(true);
    const from = addDays(today, -LOOK_BACK_DAYS);
    const [classes, exams, earnings] = await Promise.allSettled([
      tutorPortalApi(`/tutor-portal/classes?from=${from}&to=${today}`),
      tutorPortalApi(`/tutor-portal/exams?from=${from}&to=${addDays(today, LOOK_AHEAD_DAYS)}`),
      tutorPortalApi(`/tutor-portal/earnings?from=${monthStart(today)}&to=${today}`),
    ]);
    const value = <T,>(r: PromiseSettledResult<T>) => (r.status === 'fulfilled' ? r.value : null);
    setData({ classes: value(classes), exams: value(exams), earnings: value(earnings) });
    setFailed([
      classes.status === 'rejected' && 'your classes',
      exams.status === 'rejected' && 'your exams',
      earnings.status === 'rejected' && 'your hours this month',
    ].filter((x): x is string => Boolean(x)));
    setLoading(false);
  }, [today]);
  React.useEffect(() => { void load(); }, [load]);

  const todays = data.classes ? classesOn(data.classes, today) : [];
  const todo = tutorTodo(data.classes ?? [], data.exams ?? []);
  const updatesOwed = todo.filter((t) => !t.id.startsWith('receipt-') && !t.id.startsWith('evaluate-')).length;
  const examsOwed = todo.length - updatesOwed;
  const currency = data.earnings?.verified.find((v) => v.currency)?.currency ?? 'INR';
  const show = (v: number | string, part: unknown) => (part === null ? '–' : v);

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <PageHeader
        title="Your day"
        subtitle={longDayLabel(today)}
        actions={<Link href="/tutor-portal" className={linkButton('primary')}>Open my classes <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>}
      />

      {failed.length > 0 && <Banner tone="error" onRetry={load}>We could not load {failed.join(' and ')}.</Banner>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile value={show(todays.filter((c) => c.state !== 'CANCELLED').length, data.classes)} label="Classes today" href="/tutor-portal" testId="tile-today" />
        <StatTile value={show(updatesOwed, data.classes)} label="Updates to send" hint={`Last ${LOOK_BACK_DAYS} days`} attention={updatesOwed > 0} href={CLASS_UPDATES_HREF} testId="tile-updates" />
        <StatTile value={show(examsOwed, data.exams)} label="Exam papers to handle" attention={examsOwed > 0} href={EXAMS_HREF} testId="tile-exams" />
        <StatTile
          value={show(hoursOf(data.earnings?.totals.verifiedMinutes ?? 0), data.earnings)}
          label="Verified this month"
          hint={data.earnings ? `About ${currency} ${data.earnings.totals.estimatedAmount.toFixed(2)}${data.earnings.totals.pendingMinutes ? `, ${hoursOf(data.earnings.totals.pendingMinutes)} waiting` : ''}` : undefined}
          href={EARNINGS_HREF}
          testId="tile-hours"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Waiting on you" aside={todo.length ? `${todo.length} to do` : undefined}>
          {loading && !data.classes ? (
            <ListSkeleton rows={3} label="Loading what is waiting on you" />
          ) : todo.length === 0 ? (
            <Empty title="Nothing waiting on you">Every class update and exam paper is done.</Empty>
          ) : (
            <ul className={`${PANEL} divide-y divide-slate-100`} data-testid="tutor-todo">
              {todo.slice(0, 8).map((t) => (
                <li key={t.id}>
                  <Link href={t.href} className={`flex items-start gap-3 px-4 py-3 hover:bg-slate-50 ${FOCUS}`}>
                    <ClipboardList className={`mt-0.5 h-4 w-4 shrink-0 ${t.tone === 'danger' ? 'text-red-600' : 'text-amber-700'}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-slate-900">{t.title}</span>
                      <span className={`block text-xs ${MUTED}`}>{t.detail}</span>
                    </span>
                    <StatusChip tone={t.tone}>{t.tone === 'danger' ? 'Sent back' : 'To do'}</StatusChip>
                  </Link>
                </li>
              ))}
              {todo.length > 8 && <li className={`px-4 py-2 text-sm ${MUTED}`}>And {todo.length - 8} more in Class updates and Exams.</li>}
            </ul>
          )}
        </Section>

        <Section title="Today's classes" aside={<button type="button" onClick={load} className={`inline-flex min-h-11 items-center gap-1 rounded px-2 ${FOCUS}`}><RefreshCw className="h-4 w-4" aria-hidden="true" />Refresh</button>}>
          {loading && !data.classes ? (
            <ListSkeleton rows={3} label="Loading today's classes" />
          ) : todays.length === 0 ? (
            <Empty title="No classes today"><CalendarDays className="mx-auto mb-1 h-5 w-5 text-slate-400" aria-hidden="true" />Your week is in My classes.</Empty>
          ) : (
            <ul className={`${PANEL} divide-y divide-slate-100`} data-testid="tutor-today">
              {todays.map((c) => (
                <li key={c.key} className="flex items-center gap-3 px-4 py-3">
                  <span className="w-28 shrink-0 text-sm font-medium tabular-nums text-slate-900">{timeLabel(c)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-slate-900">{c.studentName}</span>
                    <span className={`block truncate text-xs ${MUTED}`}>{c.subjectName}</span>
                  </span>
                  <StatusChip tone={chipTone(STATE_TONE[c.state] === 'default' ? 'neutral' : STATE_TONE[c.state])}>
                    {c.state === 'VERIFIED' && <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />}
                    {c.stateLabel}
                  </StatusChip>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}
