"use client";

import * as React from 'react';
import Link from 'next/link';
import { AlertTriangle, CalendarDays, Check, ChevronRight, Clock } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

import {
  MEETING_QUEUES, MeetingRow, MeetingsData, dayText, examSummaryText, goalsSummaryText, meetingsQuery, nextStep, preparationText, queueCount, reviewSteps, whenText,
} from '../meetings-view';
import { mentoringApi } from '../mentoring-client';
import {
  Empty, FIELD_LABEL, FOCUS, ListSkeleton, Notice, PANEL, PageHeader, QueueTabs, StatusChip, TABLE, TABLE_WRAP, TD, TH, THEAD, TR, chipTone, linkButton,
} from '../mentoring-ui';
import { MEETING_TONE, timeLabel } from '../review-view';

const meetingHref = (r: MeetingRow) => `/mentoring/meetings/${encodeURIComponent(r.activationId)}`;

function Steps({ r }: { r: MeetingRow }) {
  const steps = reviewSteps(r);
  const prep = preparationText(r);
  if (steps.length === 0) return <span className="text-slate-600">{prep.text}</span>;
  const done = steps.filter((s) => s.done).length;
  return (
    <div className="min-w-[13rem]">
      <p className="mb-1 text-xs font-semibold text-slate-700">{done} of {steps.length} parts in place</p>
      <ul className="space-y-0.5">
        {steps.map((s) => (
          <li key={s.key} className={`flex items-start gap-1.5 text-xs ${s.done ? 'text-emerald-900' : 'text-slate-700'}`} data-done={s.done}>
            {s.done ? <Check className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" /> : <Clock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />}
            <span><span className="font-medium">{s.label}:</span> {s.detail}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The card's version of the review progress: a bar of the six parts, the next open step, and the full list on request. */
function Progress({ r }: { r: MeetingRow }) {
  const steps = reviewSteps(r);
  if (steps.length === 0) return <p className="text-sm text-slate-700">{preparationText(r).text}</p>;
  const done = steps.filter((s) => s.done).length;
  const next = nextStep(r);
  return (
    <div data-testid="meeting-progress">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-slate-900">{done} of {steps.length} parts in place</p>
        {next && <p className="text-sm text-slate-700">Next: <span className="font-medium text-slate-900">{next.action}</span></p>}
      </div>
      <div className="mt-1.5 flex gap-1" role="img" aria-label={`${done} of ${steps.length} parts of the review are in place`}>
        {steps.map((s) => <span key={s.key} className={`h-1.5 flex-1 rounded-full ${s.done ? 'bg-emerald-600' : 'bg-slate-200'}`} />)}
      </div>
      <details className="group mt-2">
        <summary className={`inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded text-sm font-medium text-brand-700 ${FOCUS}`}>
          <ChevronRight className="h-4 w-4 transition-transform motion-safe:duration-150 group-open:rotate-90" aria-hidden="true" />See each part
        </summary>
        <Steps r={r} />
      </details>
    </div>
  );
}

function Status({ r }: { r: MeetingRow }) {
  return (
    <div>
      <StatusChip tone={chipTone(MEETING_TONE[r.state])}>{r.stateLabel}</StatusChip>
      {r.overdue && <div className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-red-800"><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />{r.state === 'NOT_CONDUCTED' ? 'Needs a new date' : 'Overdue'}</div>}
    </div>
  );
}

/**
 * The monthly parent meetings of the Mentor's students, each tied to the student's Individual Learning Plan: when, the state, which parts of
 * the review are in place, the exam record of the period and the goals. Opening one shows the whole review (the existing workflow,
 * unchanged) and the learning plan. Parent communication stays in its own fields, apart from the Mentor's and the tutor's observations.
 */
export function MeetingsWorkspaceClient() {
  const [queue, setQueue] = React.useState('all');
  const [student, setStudent] = React.useState('');
  const [debounced, setDebounced] = React.useState('');
  const [data, setData] = React.useState<MeetingsData | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => { const t = setTimeout(() => setDebounced(student), 300); return () => clearTimeout(t); }, [student]);

  const state = MEETING_QUEUES.find((q) => q.key === queue)?.state ?? '';
  const load = React.useCallback(async () => {
    try {
      setData(await mentoringApi(`/mentoring/reviews${meetingsQuery({ state, student: debounced, from: '', to: '' })}`));
      setError(null);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The meetings could not be loaded.');
    }
  }, [state, debounced]);
  React.useEffect(() => { void load(); }, [load]);

  const filtered = !!student || queue !== 'all';

  return (
    <div className="mx-auto max-w-7xl space-y-5" data-testid="meetings-workspace">
      <PageHeader title="Meetings" subtitle="Monthly parent reviews. Each one reviews the student's current learning plan, and completing it starts the next plan." />

      <section aria-label="Filters" className={`${PANEL} p-4`}>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm"><span className={FIELD_LABEL}>Student name</span><Input type="search" value={student} onChange={(e) => setStudent(e.target.value)} /></label>
          {filtered && <div className="flex items-end"><Button type="button" size="sm" variant="ghost" onClick={() => { setStudent(''); setQueue('all'); }}>Clear the filters</Button></div>}
        </div>
      </section>

      <QueueTabs label="Meeting queues" value={queue} onChange={setQueue}
        items={MEETING_QUEUES.map((q) => ({ key: q.key, label: q.label, count: data ? queueCount(q, data) : undefined, urgent: q.key === 'schedule' || q.key === 'overdue' || q.key === 'progress' }))} />

      {error && <Notice tone="error">{error} <button type="button" className={`rounded font-semibold underline ${FOCUS}`} onClick={() => void load()}>Try again</button></Notice>}
      {!data && !error && <ListSkeleton rows={3} label="Loading the meetings" />}
      {data && data.rows.length === 0 && (
        <Empty title={filtered ? 'No meetings match these filters' : 'No meetings to show yet'} testId="no-meetings">
          {filtered ? 'Clear a filter or choose another queue.' : 'A student appears here once their learning plan is running.'}
        </Empty>
      )}

      {data && data.rows.length > 0 && (
        <>
          <div className={`${TABLE_WRAP} hidden xl:block`}>
            <table className={TABLE} data-testid="meeting-table">
              <caption className="sr-only">Monthly parent meetings</caption>
              <thead className={THEAD}><tr>{['Meeting', 'Student and parent', 'Status', 'Review progress', 'Exam performance', 'Goals', ''].map((h, i) => <th key={`${h}-${i}`} scope="col" className={TH}>{h || <span className="sr-only">Open</span>}</th>)}</tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.meetingId ?? `${r.activationId}-new`} className={TR} data-testid="meeting-row" data-state={r.state}>
                    <td className={`${TD} whitespace-nowrap ${r.overdue || r.state === 'NOT_SCHEDULED' ? 'shadow-[inset_3px_0_0_0_#d97706]' : ''}`}>
                      <div className="font-medium text-slate-900">{whenText(r)}</div>
                      {r.originalDate && r.date && r.originalDate !== r.date ? <div className="text-xs text-slate-600">moved from {r.originalDate}</div> : null}
                      <div className="mt-0.5 text-xs text-slate-600">{r.mentorName ? `Mentor: ${r.mentorName}` : 'No Mentor assigned'}</div>
                    </td>
                    <td className={TD}><div className="font-medium text-slate-900">{r.studentName}</div><div className="text-slate-700">{r.parentName ?? 'Parent not recorded'}</div></td>
                    <td className={TD}><Status r={r} /></td>
                    <td className={TD}><Steps r={r} /></td>
                    <td className={`${TD} text-slate-700`}>{examSummaryText(r.exams)}</td>
                    <td className={`${TD} text-slate-700`}>{goalsSummaryText(r.goals)}</td>
                    <td className={`${TD} text-right`}><Link href={meetingHref(r)} className={linkButton(r.state === 'NOT_SCHEDULED' ? 'primary' : 'secondary')} aria-label={`${r.state === 'NOT_SCHEDULED' ? 'Schedule' : 'Open'} the meeting of ${r.studentName}`}>{r.state === 'NOT_SCHEDULED' ? 'Schedule' : 'Open'}</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="space-y-4 xl:hidden" aria-label="Meetings">
            {data.rows.map((r) => {
              const urgent = r.overdue || r.state === 'NOT_SCHEDULED';
              const noExams = r.exams.total === 0;
              const noGoals = r.goals.total === 0;
              return (
                <li key={r.meetingId ?? `${r.activationId}-new`} className={`${PANEL} overflow-hidden ${urgent ? 'border-l-4 border-l-amber-600' : ''}`} data-testid="meeting-card">
                  <div className="space-y-4 p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-lg font-semibold leading-tight text-slate-900">{r.studentName}</p>
                        <p className="text-sm text-slate-700">{r.parentName ? `Parent: ${r.parentName}` : 'Parent not recorded'}</p>
                      </div>
                      <Status r={r} />
                    </div>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-base font-medium text-slate-900">
                      <CalendarDays className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
                      {r.date ? <><span>{dayText(r.date)}</span><span className="font-normal text-slate-700">{timeLabel(r.startMinute, r.endMinute)}</span></> : <span>No date yet</span>}
                    </p>
                    <Progress r={r} />
                    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                      <div><dt className="text-xs font-medium text-slate-600">Exam performance</dt><dd className={noExams ? 'text-slate-700' : 'font-medium text-slate-900'}>{examSummaryText(r.exams)}</dd></div>
                      <div><dt className="text-xs font-medium text-slate-600">Goals</dt><dd className={noGoals ? 'text-slate-700' : 'font-medium text-slate-900'}>{goalsSummaryText(r.goals)}</dd></div>
                    </dl>
                  </div>
                  <div className="border-t border-slate-100 bg-slate-50 p-3 sm:px-5">
                    <Link href={meetingHref(r)} className={linkButton(r.state === 'NOT_SCHEDULED' || r.overdue ? 'primary' : 'secondary', true)}>{r.state === 'NOT_SCHEDULED' ? 'Schedule the meeting' : 'Open the meeting'}</Link>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {data && data.pages > 1 && <p className="text-sm text-slate-700">Showing the first {data.rows.length} of {data.total} meetings. Narrow the list with a student name or a queue.</p>}
    </div>
  );
}
