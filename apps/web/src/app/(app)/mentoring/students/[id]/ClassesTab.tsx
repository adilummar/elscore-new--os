"use client";

import * as React from 'react';
import { Badge } from '@/components/ui/Badge';
import { audioUrl } from '../../workspace-view';
import { ClassWorkspaceDrawer } from '../../ClassWorkspaceDrawer';
import { mentoringApi } from '../../mentoring-client';
import { ClassCounts, ClassRecord, ClassesData, TONES, TONE_ORDER, Window, clock, dateText, minutesText, shiftAnchor, weekdayOf, windowOf } from '../../student-hub-view';
import { TutorPay, studentConsumed, tutorConsumptionText, tutorStepsPending } from '../../consumption-view';

/** The colour of each tone's dot in the key, matching the left bar of its records. */
const DOT: Record<string, string> = { grey: 'bg-slate-500', blue: 'bg-blue-500', amber: 'bg-amber-500', red: 'bg-red-500', neutral: 'border border-dashed border-slate-500 bg-white' };
const SEG = 'min-h-10 px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500';
const NAV = 'min-h-10 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';

const STATE_FILTERS: Array<[string, string]> = [
  ['', 'Any status'], ['AWAITING_TUTOR_UPDATE', 'Awaiting tutor update'], ['AWAITING_MENTOR_VERIFICATION', 'Awaiting Mentor verification'], ['RETURNED_FOR_CORRECTION', 'Returned for correction'],
  ['VERIFIED', 'Verified'], ['NOT_CONDUCTED', 'Not conducted'], ['RESCHEDULED', 'Rescheduled'], ['CANCELLED', 'Cancelled'], ['SCHEDULED', 'Scheduled'],
];

/**
 * The Classes tab: every class record the system holds, nothing synthesised. The five figures are kept apart. Verifying, returning and marking
 * a class incomplete are done in the existing class workspace opened from the drawer, which the API checks again for who may do it.
 */
export function ClassesTab({ activationId }: { activationId: string }) {
  const [data, setData] = React.useState<ClassesData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [state, setState] = React.useState('');
  const [view, setView] = React.useState<Window>('month');
  const [anchor, setAnchor] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [open, setOpen] = React.useState<ClassRecord | null>(null);
  const [reload, setReload] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    const w = windowOf(view, anchor);
    const q = [state ? `state=${encodeURIComponent(state)}` : '', w ? `from=${w.from}&to=${w.to}` : ''].filter(Boolean).join('&');
    mentoringApi(`/mentoring/mentor-students/${activationId}/classes${q ? `?${q}` : ''}`)
      .then((d: ClassesData) => { if (live) { setData(d); setError(null); } })
      .catch((e: unknown) => { if (live) setError(e instanceof Error && e.message ? e.message : 'The classes could not be loaded.'); });
    return () => { live = false; };
  }, [activationId, state, view, anchor, reload]);

  if (error) return <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error} <button type="button" className="underline" onClick={() => setReload((n) => n + 1)}>Try again</button></p>;
  if (!data) return <p className="text-sm text-slate-500">Loading the classes</p>;
  const b = data.balance;
  const c = data.counts.period;
  /** The timetable holds more class time this month than the subjects' monthly hours allow. */
  const overScheduled = b.allocatedMinutes !== null && b.scheduledMinutes !== null && b.scheduledMinutes > b.allocatedMinutes;

  return (
    <div className="space-y-4" data-testid="classes-tab">
      <HoursPanel b={b} period={data.period} overScheduled={overScheduled} awaitingYou={c.awaitingMentor} />

      <div className="space-y-3 rounded-lg bg-white p-3 shadow-sm ring-1 ring-slate-200">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Timeline range" className="inline-flex overflow-hidden rounded-md border border-slate-300 bg-white">
            {([['week', 'Week'], ['month', 'Month'], ['all', 'All time']] as Array<[Window, string]>).map(([k, label], i) => (
              <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} className={`${SEG} ${i > 0 ? 'border-l border-slate-300' : ''} ${view === k ? 'bg-brand-50 font-semibold text-brand-700' : 'text-slate-700 hover:bg-slate-50'}`}>{label}</button>
            ))}
          </div>
          {view !== 'all' && (
            <>
              <button type="button" className={NAV} aria-label={view === 'week' ? 'Previous week' : 'Previous month'} onClick={() => setAnchor(shiftAnchor(view, anchor, -1))}>‹ Previous</button>
              <button type="button" className={NAV} onClick={() => setAnchor(new Date().toISOString().slice(0, 10))}>Today</button>
              <button type="button" className={NAV} aria-label={view === 'week' ? 'Next week' : 'Next month'} onClick={() => setAnchor(shiftAnchor(view, anchor, 1))}>Next ›</button>
              <span className="text-sm font-medium text-slate-900" data-testid="timeline-range">{dateText(windowOf(view, anchor)!.from)} to {dateText(windowOf(view, anchor)!.to)}</span>
            </>
          )}
          <select aria-label="Show classes" className="ml-auto min-h-10 rounded-md border border-slate-300 bg-white px-2 text-sm" value={state} onChange={(e) => setState(e.target.value)}>
            {STATE_FILTERS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-slate-100 pt-2">
          <Totals all={data.counts.allTime} />
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600" aria-label="Colour key">
            {TONE_ORDER.map((t) => <li key={t} className="inline-flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-full ${DOT[t]}`} aria-hidden="true" />{TONES[t].label}</li>)}
          </ul>
        </div>
      </div>

      {data.records.length === 0
        ? <p className="rounded-md border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600" data-testid="classes-empty">{view === 'all' ? 'No class records yet.' : 'No class records in this period.'}</p>
        : (
          <ol className="space-y-4" aria-label="Class timeline">
            {groupByDate(data.records).map(([date, records]) => (
              <li key={date}>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{weekdayOf(date)}, {dateText(date)}</h3>
                <ul className="space-y-2">
                  {records.map((r) => (
                    <li key={r.key}>
                      <button type="button" onClick={() => setOpen(r)} data-testid="class-record" data-tone={r.tone} data-key={r.key}
                        className={`flex min-h-11 w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-l-4 border-slate-200 bg-white p-3 text-left text-sm shadow-sm transition-colors hover:border-brand-300 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${TONES[r.tone].bar}`}>
                        <span className="font-medium text-slate-900">{clock(r.startMinute)} to {clock(r.endMinute)} <span className="font-normal text-slate-600">({minutesText(r.scheduledMinutes)})</span></span>
                        <span className={r.tone === 'neutral' ? 'line-through' : ''}>{r.subjectName}</span>
                        <span className="text-slate-600">{r.tutorName}</span>
                        <Badge className={`ml-auto ${TONES[r.tone].chip}`}>{r.stateLabel}</Badge>
                        <span className="w-full text-xs text-slate-600">
                          {studentConsumed(r) ? `Consumed: ${minutesText(r.verifiedMinutes)} verified` : 'Not consumed'}
                          {tutorStepsPending(r) && <span className="font-medium text-amber-900" data-testid="tutor-steps-pending"> · Tutor steps pending</span>}
                          {r.moved ? ' · Moved from its original time' : ''}
                          {r.tutorSubmitted ? ' · Tutor update sent' : ''}
                          {r.voiceShared ? ' · Voice recording shared' : ''}
                          {r.returned ? ` · Returned: ${r.returned.reason}` : ''}
                          {r.cancelled ? ` · Cancelled: ${r.cancelled.reason}` : ''}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      {data.truncated && <p className="text-xs text-amber-800">Only the 500 most recent records are shown.</p>}
      {open && <ClassDrawer record={data.records.find((r) => r.key === open.key) ?? open} canVerify={data.canVerify} onClose={() => setOpen(null)} onChanged={() => setReload((n) => n + 1)} />}
    </div>
  );
}

/** Hours as "4 h" or "1 h 30 min", with zero as "0 h" so every figure on the panel uses the same unit. */
const hrs = (m: number | null) => (m === null ? 'Not set' : m === 0 ? '0 h' : minutesText(m));

/**
 * This month's hours in one panel. Allocated is the budget (monthly hours on the subjects); the bar shows how much of it is consumed (verified)
 * and how much is waiting for verification. Scheduled is what the timetable holds, compared with the budget. Remaining is budget minus consumed.
 */
function HoursPanel({ b, period, overScheduled, awaitingYou }: { b: ClassesData['balance']; period: { from: string; to: string }; overScheduled: boolean; awaitingYou: number }) {
  const a = b.allocatedMinutes;
  const pct = (m: number) => (a ? Math.min(100, Math.round((m / a) * 100)) : 0);
  const consumedPct = pct(b.consumedMinutes);
  const pendingPct = Math.min(100 - consumedPct, pct(b.pendingMinutes));
  const month = new Date(`${period.from}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const Stat = ({ id, label, value, hint, tone = 'plain' }: { id: string; label: string; value: string; hint?: string; tone?: 'plain' | 'warn' }) => (
    <div data-testid={`balance-${id}`} className="min-w-0">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-0.5 text-xl font-semibold tabular-nums ${tone === 'warn' ? 'text-amber-700' : 'text-slate-900'}`}>{value}</p>
      {hint && <p className={`text-xs ${tone === 'warn' ? 'text-amber-800' : 'text-slate-500'}`}>{hint}</p>}
    </div>
  );
  return (
    <section aria-label="Class balance this month" className="rounded-lg bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Hours in {month}</h3>
        <p className="text-sm text-slate-700">
          {a === null
            ? <span className="font-medium text-amber-800">No monthly hours set on the subjects</span>
            : <><span className="font-semibold text-slate-900">{hrs(b.consumedMinutes)}</span> of {hrs(a)} used</>}
        </p>
      </div>
      {a !== null && (
        <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${hrs(b.consumedMinutes)} consumed and ${hrs(b.pendingMinutes)} awaiting verification, of ${hrs(a)} allocated`}>
          <div className="bg-brand-600" style={{ width: `${consumedPct}%` }} />
          <div className="bg-amber-400" style={{ width: `${pendingPct}%` }} />
        </div>
      )}
      {a !== null && (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600" aria-hidden="true">
          <li className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-brand-600" />Consumed</li>
          <li className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-400" />Awaiting verification</li>
          <li className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-slate-200" />Not used yet</li>
        </ul>
      )}
      <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-3 lg:grid-cols-5">
        <Stat id="allocated" label="Allocated" value={hrs(a)} hint={a === null ? 'Add monthly hours to the subjects' : undefined} tone={a === null ? 'warn' : 'plain'} />
        <Stat id="scheduled" label="Scheduled" value={hrs(b.scheduledMinutes)} hint={overScheduled ? `${hrs((b.scheduledMinutes ?? 0) - (a ?? 0))} more than allocated` : undefined} tone={overScheduled ? 'warn' : 'plain'} />
        <Stat id="consumed" label="Consumed" value={hrs(b.consumedMinutes)} hint={`${b.consumedClasses} verified class${b.consumedClasses === 1 ? '' : 'es'}`} />
        <Stat id="pending" label="Awaiting verification" value={hrs(b.pendingMinutes)} hint={awaitingYou > 0 ? `${awaitingYou} waiting for you` : undefined} tone={awaitingYou > 0 ? 'warn' : 'plain'} />
        <Stat id="remaining" label="Remaining" value={hrs(b.remainingMinutes)} hint={a === null ? 'Needs allocated hours' : b.over ? 'Over the allocated hours' : undefined} tone={b.over ? 'warn' : 'plain'} />
      </div>
    </section>
  );
}

/** All-time totals. Only the counts that are not zero are named, after the record count, so the line reads at a glance. */
function Totals({ all }: { all: ClassCounts }) {
  const parts = ([[all.consumedClasses, 'consumed'], [all.awaitingMentor, 'awaiting Mentor'], [all.awaitingTutor, 'awaiting tutor'], [all.returned, 'returned'], [all.notConducted, 'not conducted'], [all.cancelled, 'cancelled']] as Array<[number, string]>).filter(([n]) => n > 0);
  return (
    <p className="text-sm text-slate-700" data-testid="class-totals">
      <span className="font-semibold text-slate-900">{all.records} record{all.records === 1 ? '' : 's'}</span> in all{parts.map(([n, label]) => ` · ${n} ${label}`).join('')}
    </p>
  );
}

interface Detail {
  sessionId: string; date: string; startMinute: number; endMinute: number; status: string; moved: boolean; subjectName: string; tutorName: string; stateLabel: string; meetLink: string | null;
  update: null | { actualStartMinute: number | null; actualEndMinute: number | null; actualMinutes: number | null; attendance: string | null; participation: string | null; topicsCovered: string | null; homework: string | null; portionsCompleted: string | null; classNotes: string | null; evaluationRemarks: string | null; notConductedReason: string | null; submittedAt: string | null; version: number };
  voice: { uploaded: boolean; shared: boolean; fileName: string | null; attachmentId: string | null };
  verified: { at: string; minutes: number } | null;
  returned: { reason: string; kind: string } | null;
  mentorRemarks: string | null;
  consumption: 'CONSUMED' | 'NOT_CONSUMED';
  tutorPay?: TutorPay;
  /** What the tutor still has to do. Shown only: it changes nothing for the student. */
  blockers?: string[];
  history: Array<{ kind: string; at: string; reason: string | null; from: string | null; to: string | null }>;
  adjustments: Array<{ at: string; previousMinutes: number; newMinutes: number; deltaMinutes: number; reason: string; appliedToRecord: boolean }>;
}

/** The drawer's heading. The class as just loaded wins, because the list may no longer hold it after it was moved to another month. */
export function drawerHeading(record: ClassRecord, d: Pick<Detail, 'date' | 'startMinute' | 'endMinute' | 'stateLabel'> | null) {
  const at = d ?? record;
  return { when: `${dateText(at.date)}, ${clock(at.startMinute)} to ${clock(at.endMinute)}`, stateLabel: at.stateLabel, chip: at.stateLabel === record.stateLabel ? TONES[record.tone].chip : 'bg-slate-100 text-slate-800' };
}

/**
 * The right-side drawer. The assigned Mentor opens a class to work through its steps and verify it, so for them Verify and manage comes first and is
 * open on arrival; Details is the second tab. Everyone else reads the class, so Details comes first for them.
 */
export function ClassDrawer({ record, canVerify, onClose, onChanged }: { record: ClassRecord; canVerify: boolean; onClose: () => void; onChanged: () => void }) {
  const verifyFirst = canVerify && !!record.sessionId;
  const [tab, setTab] = React.useState<'summary' | 'workspace'>(verifyFirst ? 'workspace' : 'summary');
  const tabs = verifyFirst
    ? ([['workspace', 'Verify and manage'], ['summary', 'Details']] as const)
    : ([['summary', 'Details'], ['workspace', canVerify ? 'Verify and manage' : 'Class workspace']] as const);
  const [d, setD] = React.useState<Detail | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  /** Goes up after every change made in the drawer, so the heading and the details are loaded again. */
  const [version, setVersion] = React.useState(0);
  const heading = drawerHeading(record, d);
  React.useEffect(() => {
    if (!record.sessionId) return;
    let live = true;
    mentoringApi(`/mentoring/classes/${record.sessionId}`).then((x: Detail) => { if (live) { setD(x); setError(null); } }).catch((e: unknown) => { if (live) setError(e instanceof Error && e.message ? e.message : 'The class could not be opened.'); });
    return () => { live = false; };
  }, [record.sessionId, version]);
  React.useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  return (
    <div className="fixed inset-x-0 bottom-0 top-[var(--god-view-bar,0px)] z-40 flex justify-end bg-slate-900/30" onClick={onClose} data-testid="class-drawer">
      <aside role="dialog" aria-modal="true" aria-label="Class details" className="h-full w-full max-w-2xl overflow-y-auto bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start gap-3">
          <div className="mr-auto">
            <h2 className="text-lg font-semibold text-slate-900">{record.subjectName}</h2>
            <p className="text-sm text-slate-600">{heading.when} · {record.tutorName}</p>
          </div>
          <Badge className={heading.chip}>{heading.stateLabel}</Badge>
          <button type="button" className="rounded border px-2 py-1 text-sm" onClick={onClose} aria-label="Close class details">Close</button>
        </div>
        <div role="tablist" className="mb-3 flex gap-1 border-b border-slate-200">
          {tabs.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`px-3 py-1.5 text-sm ${tab === k ? 'border-b-2 border-brand-600 font-semibold text-brand-700' : 'text-slate-600'}`}>{label}</button>
          ))}
        </div>
        {!canVerify && <p className="mb-3 rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-700">View only. The assigned Mentor verifies this class.</p>}
        {tab === 'summary' && (error ? <p role="alert" className="text-sm text-red-700">{error}</p> : !d ? <p className="text-sm text-slate-500">Loading the class</p> : <Summary d={d} />)}
        {tab === 'workspace' && record.sessionId && <ClassWorkspaceDrawer role="MENTOR" classKey={record.key} layout="sections" onClose={onClose} onChanged={() => { setVersion((n) => n + 1); onChanged(); }} />}
      </aside>
    </div>
  );
}

const Row = ({ k, v }: { k: string; v: React.ReactNode }) => <div><dt className="text-xs text-slate-500">{k}</dt><dd className="text-sm text-slate-900">{v ?? 'Not recorded'}</dd></div>;

function Summary({ d }: { d: Detail }) {
  const moves = d.history.filter((h) => h.kind.includes('RESCHEDULE') || h.to === 'RESCHEDULED');
  return (
    <div className="space-y-4 text-sm">
      <section aria-label="Schedule"><h3 className="mb-1 font-semibold">Schedule</h3>
        <dl className="grid grid-cols-2 gap-2">
          <Row k="Date and time" v={`${dateText(d.date)}, ${clock(d.startMinute)} to ${clock(d.endMinute)}`} />
          <Row k="Scheduled length" v={minutesText(d.endMinute - d.startMinute)} />
          <Row k="Meet link" v={d.meetLink ? <a className="text-brand-700 underline" href={d.meetLink} target="_blank" rel="noreferrer">Open</a> : 'None added'} />
        </dl>
        <ul className="mt-2 space-y-1 text-xs text-slate-600" aria-label="Reschedule history">
          {moves.length === 0 ? <li>Never rescheduled.</li> : moves.map((h, i) => <li key={i}>{dateText(h.at)}: {h.kind.replace(/_/g, ' ').toLowerCase()}{h.reason ? `, ${h.reason}` : ''}</li>)}
        </ul>
      </section>
      <section aria-label="Delivery"><h3 className="mb-1 font-semibold">Delivery</h3>
        {d.update
          ? <dl className="grid grid-cols-2 gap-2">
              <Row k="Actual time" v={d.update.actualStartMinute !== null && d.update.actualEndMinute !== null ? `${clock(d.update.actualStartMinute)} to ${clock(d.update.actualEndMinute)} (${minutesText(d.update.actualMinutes)})` : null} />
              {d.update.attendance && <Row k="Attendance" v={d.update.attendance} />}{d.update.participation && <Row k="Participation" v={d.update.participation} />}
              {d.update.notConductedReason && <Row k="Not conducted because" v={d.update.notConductedReason} />}
            </dl>
          : <p className="text-slate-500">The tutor has not reported this class.</p>}
      </section>
      <section aria-label="Tutor submission"><h3 className="mb-1 font-semibold">Tutor submission</h3>
        {d.update
          ? <dl className="grid grid-cols-2 gap-2">
              <Row k="Topics covered" v={d.update.topicsCovered} /><Row k="Portions completed" v={d.update.portionsCompleted} /><Row k="Homework" v={d.update.homework} />
              <Row k="Remarks" v={d.update.evaluationRemarks} />{d.update.classNotes && <Row k="Additional remarks" v={d.update.classNotes} />}<Row k="Version" v={`${d.update.version}`} />
            </dl>
          : <p className="text-slate-500">Nothing submitted yet.</p>}
        {d.voice.uploaded && d.voice.attachmentId
          ? <div className="mt-2"><p className="text-xs text-slate-500">Voice recording{d.voice.fileName ? `: ${d.voice.fileName}` : ''}{d.voice.shared ? ' · shared in the group' : ''}</p><audio controls preload="none" className="mt-1 w-full" src={audioUrl('MENTOR', d.voice.attachmentId)} /></div>
          : <p className="mt-2 text-xs text-slate-500">{d.voice.shared ? 'Voice recording shared in the group.' : 'Voice recording not shared yet.'}</p>}
      </section>
      <section aria-label="Mentor verification"><h3 className="mb-1 font-semibold">Mentor verification</h3>
        <dl className="grid grid-cols-2 gap-2">
          <Row k="Status" v={d.stateLabel} />
          <Row k="Verified" v={d.verified ? `${dateText(d.verified.at)}, ${minutesText(d.verified.minutes)}` : 'Not verified'} />
          {d.returned && <Row k="Returned to the tutor" v={d.returned.reason} />}
          <Row k="Mentor remarks" v={d.mentorRemarks} />
        </dl>
      </section>
      <section aria-label="Consumption and compensation"><h3 className="mb-1 font-semibold">Consumption and compensation</h3>
        <p data-testid="drawer-consumption">{studentConsumed(d) ? `Student: consumed, ${minutesText(d.verified?.minutes ?? 0)}` : 'Not consumed until the Mentor verifies it.'}</p>
        {studentConsumed(d) && <p data-testid="drawer-tutor-consumption">{tutorConsumptionText(d)}</p>}
        {tutorStepsPending(d) && <ul className="mt-1 list-disc pl-4 text-xs text-slate-600" aria-label="What the tutor still has to do">{(d.blockers ?? []).map((b) => <li key={b}>{b}</li>)}</ul>}
        {d.adjustments.length > 0 && <ul className="mt-1 space-y-1 text-xs text-slate-600">{d.adjustments.map((a, i) => <li key={i}>{dateText(a.at)}: {minutesText(a.previousMinutes)} to {minutesText(a.newMinutes)}. {a.reason}{a.appliedToRecord ? '' : ' (already in payroll, recorded separately)'}</li>)}</ul>}
      </section>
    </div>
  );
}

/** Groups records by day, oldest day first, keeping each day's classes in time order. */
export function groupByDate(records: ClassRecord[]): Array<[string, ClassRecord[]]> {
  const days = new Map<string, ClassRecord[]>();
  for (const r of records) days.set(r.date, [...(days.get(r.date) ?? []), r]);
  return [...days.entries()].sort((x, y) => x[0].localeCompare(y[0])).map(([d, list]) => [d, [...list].sort((p, q) => p.startMinute - q.startMinute)]);
}
