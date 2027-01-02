"use client";

import * as React from 'react';
import { CalendarClock, CheckCircle2, Circle, Pencil, X } from 'lucide-react';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { fmtDateTime, indiaTodayIso } from '@/lib/time';
import { PopUp } from '../../PopUp';
import { mentoringApi } from '../../mentoring-client';
import { InfoTip } from '../../mentoring-ui';
import {
  ActualDraft, ATTENDEE_CHOICES, EXPECTATION_FIELDS, GoalDraft, MEETING_LENGTHS, MEETING_TONE, NEXT_PLAN_KIND_CHOICES, NextPlanDraft, PARTICIPATION_CHOICES, PARTICIPATION_SHORT, POST_MEETING_FIELDS, REMARK_FIELDS, RESULT_CHOICES, ReviewData, ReviewExam, ReviewGoal, ReviewPart, ReviewSubject,
  actualProblems, changedFields, dayAfter, draftOfActual, draftOfGoal, draftOfNextPlan, emptyGoalDraft, endAfter, meetingRecorded, nextPlanProblems, payloadOfActual, payloadOfGoal, percentLabel, resultLabel, reviewParts, sameDraft, tallyText, timeLabel,
} from '../../review-view';
import { dayLabel, longDayLabel } from '../../timetable-view';

const AREA = 'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-50';
const MORE = 'flex min-h-11 w-fit cursor-pointer items-center rounded text-sm font-medium text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';
/** A moment in business time, 12-hour, with India time beside it. */
const when = (iso: string | null | undefined) => (iso ? fmtDateTime(iso) : '');
const Required = () => <span className="text-red-600">required</span>;
type Meeting = NonNullable<ReviewData['meeting']>;

/** Runs one save, which may be several requests, says what was done and loads the review again. */
export type Act = (label: string, work: () => Promise<unknown>, done: string, after?: () => void) => void;
interface FormProps { d: ReviewData; busy: boolean; act: Act; onDone: () => void }

/** The save buttons of a pop-up. They stay in view while a long form scrolls. */
const Foot = ({ children }: { children: React.ReactNode }) => <div className="sticky bottom-0 -mx-5 -mb-5 flex flex-wrap items-start justify-end gap-2 border-t border-slate-200 bg-white px-5 py-3">{children}</div>;

/** One answer out of a few, as buttons. Real radio inputs, so the arrow keys work. */
export function Choice({ legend, name, options, value, onChange }: { legend: React.ReactNode; name: string; options: ReadonlyArray<readonly [string, string]>; value: string; onChange: (v: string) => void }) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm text-slate-700">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, l]) => (
          <label key={v} className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm focus-within:ring-2 focus-within:ring-brand-500 ${value === v ? 'border-brand-600 bg-brand-50 font-medium text-brand-900' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
            <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} className="h-4 w-4 accent-brand-600" />{l}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// ─── The meeting, at the top ────────────────────────────────────────────────────────────────────────────────────
export function ReviewDashboard({ d, actions }: { d: ReviewData; actions?: React.ReactNode }) {
  const m = d.meeting;
  const progress = d.subjects.some((s) => s.examAverage !== null || s.tally.total > s.tally.unevaluated);
  const facts: Array<[string, string]> = [
    ['Learning plan', d.period.start ? `${longDayLabel(d.period.start)} to ${d.period.end ? longDayLabel(d.period.end) : 'the next meeting, no date yet'}` : 'Not set'],
    ['Assigned Mentor', d.mentorName ?? 'Not assigned'],
    ...(m && m.date !== m.originalDate ? [['First scheduled date', longDayLabel(m.originalDate)] as [string, string]] : []),
  ];
  return (
    <section aria-label="Review meeting" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="review-dashboard">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold text-slate-900">{m ? `${longDayLabel(m.date)}, ${timeLabel(m.startMinute, m.endMinute)}` : 'Meeting not scheduled'}</h2>
        {m && <Badge variant={MEETING_TONE[m.state]} data-testid="meeting-state">{m.stateLabel}</Badge>}
        {actions && <div role="group" aria-label="Meeting actions" className="flex flex-wrap items-start gap-2 sm:ml-auto">{actions}</div>}
      </div>
      {m?.conducted === false && <p className="text-sm text-red-700">Not held: {m.notConductedReason}</p>}
      {m?.actual && <p className="flex items-start gap-2 rounded-lg bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900" data-testid="actual-summary"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>Held on {longDayLabel(m.actual.date)}, {timeLabel(m.actual.startMinute, m.actual.endMinute)}. Attended by {m.attendees.join(', ')}. {PARTICIPATION_CHOICES.find((p) => p[0] === m.participation)?.[1]}.{m.participationNote ? ` ${m.participationNote}` : ''}</span></p>}
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {facts.map(([k, v]) => <div key={k}><dt className="inline text-slate-600">{k}: </dt><dd className="inline font-medium text-slate-900">{v}</dd></div>)}
      </dl>
      {progress && (
        <table className="w-full text-sm" aria-label="Subject-wise learning progress">
          <thead className="text-left text-xs text-slate-600"><tr><th className="py-1 pr-2 font-medium">Subject</th><th className="py-1 pr-2 font-medium">Goals</th><th className="py-1 pr-2 font-medium">Exam average</th></tr></thead>
          <tbody>{d.subjects.map((s) => <tr key={s.subjectId} className="border-t border-slate-100"><td className="py-1 pr-2 text-slate-900">{s.subjectName}</td><td className="py-1 pr-2 text-slate-700">{tallyText(s.tally)}</td><td className="py-1 pr-2 text-slate-700">{percentLabel(s.examAverage)}</td></tr>)}</tbody>
        </table>
      )}
      {d.overall.percent !== null && <p className="text-xs text-slate-600" data-testid="overall">Overall: {tallyText(d.overall)}. {d.overall.percent}% of the evaluated goals achieved.</p>}
    </section>
  );
}

// ─── Scheduling, moving and cancelling ──────────────────────────────────────────────────────────────────────────
export function ScheduleForm({ busy = false, error = null, onSubmit }: { busy?: boolean; error?: string | null; onSubmit: (v: { date: string; start: string }) => void }) {
  const [v, setV] = React.useState({ date: '', start: '' });
  return (
    <section aria-label="Schedule the review meeting" className="rounded-md border border-slate-200 bg-slate-50 p-3" data-testid="schedule-form">
      <h3 className="mb-2 text-sm font-semibold text-slate-900">Schedule the monthly review meeting</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1 block text-slate-700">Meeting date</span><Input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></label>
        <label className="block text-sm"><span className="mb-1 block text-slate-700">Start time</span><Input type="time" value={v.start} onChange={(e) => setV({ ...v, start: e.target.value })} /></label>
      </div>
      <p className="mt-1 text-xs text-slate-600">The current learning plans end on this date.</p>
      <div className="mt-2"><Button type="button" size="sm" isLoading={busy} disabled={busy} blockedReason={(!v.date || !v.start) && 'Choose the date and time.'} onClick={() => onSubmit(v)}>Schedule the meeting</Button></div>
      {error && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{error}</p>}
    </section>
  );
}

export function ReviewMoveForm({ d, busy = false, onSubmit }: { d: ReviewData; busy?: boolean; onSubmit: (v: { newDate: string; newStart: string; reason: string }) => void }) {
  const m = d.meeting as Meeting;
  const clock = (x: number | null) => (x === null ? '' : `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`);
  const [v, setV] = React.useState({ newDate: m.date, newStart: clock(m.startMinute), reason: '' });
  const same = v.newDate === m.date && v.newStart === clock(m.startMinute);
  return (
    <div className="space-y-3" data-testid="review-move">
      <p className="text-sm text-slate-700">Now {longDayLabel(m.date)}, {timeLabel(m.startMinute, m.endMinute)}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1 block text-slate-700">New date</span><Input type="date" value={v.newDate} onChange={(e) => setV({ ...v, newDate: e.target.value })} /></label>
        <label className="block text-sm"><span className="mb-1 block text-slate-700">New start time</span><Input type="time" value={v.newStart} onChange={(e) => setV({ ...v, newStart: e.target.value })} /></label>
      </div>
      <label className="block text-sm"><span className="mb-1 block text-slate-700">Reason <Required /></span><textarea className={AREA} rows={2} maxLength={1000} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></label>
      <p className="text-xs text-slate-600">Tell the parent yourself.</p>
      <Foot><Button type="button" isLoading={busy} blockedReason={same || !v.newDate || !v.newStart ? 'Choose a new time.' : !v.reason.trim() && 'Write a reason first.'} onClick={() => onSubmit(v)}>Reschedule</Button></Foot>
    </div>
  );
}

export function ReviewCancelForm({ busy = false, onSubmit, onKeep }: { busy?: boolean; onSubmit: (reason: string) => void; onKeep: () => void }) {
  const [reason, setReason] = React.useState('');
  return (
    <div className="space-y-3" data-testid="review-cancel">
      <label className="block text-sm"><span className="mb-1 block text-slate-700">Reason <Required /></span><textarea className={AREA} rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <p className="text-xs text-slate-600">The learning plan loses its end date until a new meeting is scheduled.</p>
      <Foot>
        <Button type="button" variant="outline" onClick={onKeep}>Keep the meeting</Button>
        <Button type="button" variant="danger" isLoading={busy} blockedReason={!reason.trim() && 'Write a reason first.'} onClick={() => onSubmit(reason.trim())}>Cancel the meeting</Button>
      </Foot>
    </div>
  );
}

// ─── What happened at the meeting ───────────────────────────────────────────────────────────────────────────────
/** Held or not, and the details, in one form with one save. */
export function MeetingForm({ d, busy, act, onDone }: FormProps) {
  const m = d.meeting as Meeting;
  const base = `/mentoring/reviews/${m.id}`;
  const [held, setHeld] = React.useState(m.conducted === null ? '' : m.conducted ? 'YES' : 'NO');
  const [reason, setReason] = React.useState(m.notConductedReason ?? '');
  const [draft, setDraft] = React.useState<ActualDraft>(() => draftOfActual(m));
  const problems = actualProblems(draft);
  const save = () => act('meeting', async () => {
    if (held === 'NO') return mentoringApi(`${base}/conducted`, 'POST', { conducted: false, reason: reason.trim() });
    if (m.conducted !== true) await mentoringApi(`${base}/conducted`, 'POST', { conducted: true });
    return mentoringApi(`${base}/actual`, 'PUT', payloadOfActual(draft));
  }, 'The meeting details are saved.', onDone);
  return (
    <div className="space-y-4" data-testid="meeting-form">
      {m.conducted !== true && <Choice legend="Was the meeting held?" name="held" options={[['YES', 'Yes'], ['NO', 'No']]} value={held} onChange={setHeld} />}
      {held === 'NO' && <label className="block text-sm"><span className="mb-1 block text-slate-700">Reason <Required /></span><textarea className={AREA} rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
      {held === 'YES' && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-sm"><span className="mb-1 block text-slate-700">Date held</span><Input type="date" value={draft.actualDate} onChange={(e) => setDraft({ ...draft, actualDate: e.target.value })} /></label>
            <label className="block text-sm"><span className="mb-1 block text-slate-700">Start</span><Input type="time" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} /></label>
            <label className="block text-sm"><span className="mb-1 block text-slate-700">End</span><Input type="time" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} /></label>
          </div>
          {draft.start && (
            <div role="group" aria-label="Length of the meeting" className="flex flex-wrap gap-2">
              {MEETING_LENGTHS.map(([minutes, label]) => { const end = endAfter(draft.start, minutes); return end && <Button key={minutes} type="button" variant={draft.end === end ? 'secondary' : 'outline'} className="h-11" aria-pressed={draft.end === end} onClick={() => setDraft({ ...draft, end })}>{label}</Button>; })}
            </div>
          )}
          <Choice legend="Parent attended" name="participation" options={PARTICIPATION_SHORT} value={draft.participation} onChange={(participation) => setDraft({ ...draft, participation })} />
          <fieldset>
            <legend className="mb-1 text-sm text-slate-700">Who else attended</legend>
            <div className="flex flex-wrap gap-2">
              {ATTENDEE_CHOICES.map((a) => (
                <label key={a} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 focus-within:ring-2 focus-within:ring-brand-500">
                  <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={draft.who.includes(a)} onChange={(e) => setDraft({ ...draft, who: e.target.checked ? [...draft.who, a] : draft.who.filter((x) => x !== a) })} />{a}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm"><span className="mb-1 block text-slate-700">Others</span><Input value={draft.others} placeholder="Names, with commas between" onChange={(e) => setDraft({ ...draft, others: e.target.value })} /></label>
          <label className="block text-sm"><span className="mb-1 block text-slate-700">Note about the parent</span><Input maxLength={1000} value={draft.participationNote} onChange={(e) => setDraft({ ...draft, participationNote: e.target.value })} /></label>
        </>
      )}
      <Foot><Button type="button" isLoading={busy} blockedReason={!held ? 'Choose Yes or No.' : held === 'NO' ? !reason.trim() && 'Write a reason first.' : problems.length > 0 && `Still needed: ${problems.join(', ')}.`} onClick={save}>Save</Button></Foot>
    </div>
  );
}

// ─── The exam record of the period ──────────────────────────────────────────────────────────────────────────────
export function ExamRecord({ d, busy, act, onDone }: FormProps) {
  const m = d.meeting as Meeting;
  const [note, setNote] = React.useState(m.examsReviewed?.note ?? '');
  const groups = new Map<string, ReviewExam[]>();
  for (const e of d.exams.items) groups.set(e.subjectName, [...(groups.get(e.subjectName) ?? []), e]);
  return (
    <div className="space-y-3">
      {d.exams.message && <p className="text-sm text-slate-600" data-testid="no-exam-records">{d.exams.message}</p>}
      {d.exams.warnings.map((w) => <p key={w} className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">{w}</p>)}
      {[...groups].map(([subject, items]) => (
        <div key={subject} data-testid="exam-group">
          <h3 className="mb-1 text-sm font-medium text-slate-900">{subject}</h3>
          <ul className="space-y-2">
            {items.map((e) => (
              <li key={e.id} className="rounded-md border border-slate-200 p-2 text-sm" data-testid="exam-record">
                <p className="font-medium text-slate-900">{e.title}{e.kind === 'RE_EXAM' ? ' (re-exam)' : ''}, {longDayLabel(e.date)}</p>
                <p className="text-slate-700">{e.conducted === false ? 'Not conducted.' : e.marksObtained === null ? 'Marks not recorded.' : `Marks ${e.marksObtained} of ${e.maxMarks}, ${e.percentage}%.`}{e.chapters.length > 0 ? ` Chapters: ${e.chapters.join(', ')}.` : ''}{e.portion ? ` Portion: ${e.portion}.` : ''}</p>
                <dl className="mt-1 grid gap-x-4 gap-y-0.5 text-xs text-slate-600 sm:grid-cols-2">
                  {([['Areas of weakness', e.weaknesses], ['Topics to improve', e.topicsToImprove], ['Tutor suggestions', e.tutorSuggestions], ['Mentor remarks', e.mentorRemarks]] as Array<[string, string | null]>).map(([k, v]) => v ? <div key={k}><dt className="inline font-medium">{k}: </dt><dd className="inline">{v}</dd></div> : null)}
                </dl>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {m.examsReviewed ? <p className="text-sm text-emerald-700" data-testid="exams-reviewed">Reviewed {when(m.examsReviewed.at)}.{m.examsReviewed.note ? ` ${m.examsReviewed.note}` : ''}</p> : d.canWork && (
        <>
          <label className="block text-sm"><span className="mb-1 block text-slate-700">Note</span><Input maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <Foot><Button type="button" isLoading={busy} onClick={() => act('exams', () => mentoringApi(`/mentoring/reviews/${m.id}/exams-reviewed`, 'POST', { note }), 'The exams are marked as reviewed.', onDone)}>{d.exams.items.length === 0 ? 'No exams to review' : 'Mark as reviewed'}</Button></Foot>
        </>
      )}
    </div>
  );
}

// ─── Goals ──────────────────────────────────────────────────────────────────────────────────────────────────────
export function GoalCard({ g, draft, canWork, busy, onChange, onRemove }: { g: ReviewGoal; draft: GoalDraft; canWork: boolean; busy: boolean; onChange: (d: GoalDraft) => void; onRemove: () => void }) {
  const set = <K extends keyof GoalDraft>(k: K, v: GoalDraft[K]) => onChange({ ...draft, [k]: v });
  return (
    <li className="space-y-2 rounded-md border border-slate-200 p-3 text-sm" data-testid="goal" data-result={g.result ?? 'NONE'}>
      <p className="font-medium text-slate-900">{g.goal}</p>
      {canWork ? (
        <>
          <Choice legend={<>Goal achieved? <Required /></>} name={`goal-${g.id}`} options={RESULT_CHOICES} value={draft.result} onChange={(v) => set('result', v as GoalDraft['result'])} />
          <label className="block"><span className="mb-1 block text-slate-700">Actual progress <Required /></span><textarea className={AREA} rows={2} value={draft.actualProgress} onChange={(e) => set('actualProgress', e.target.value)} /></label>
          <details>
            <summary className={MORE}>More</summary>
            <div className="grid gap-2 sm:grid-cols-2">
              {([['expectedOutcome', 'Expected learning outcome'], ['evidence', 'Evidence or observation'], ['improvementAreas', 'Improvement areas'], ['remainingGaps', 'Remaining gaps']] as Array<['expectedOutcome' | 'evidence' | 'improvementAreas' | 'remainingGaps', string]>).map(([k, label]) => (
                <label key={k} className="block"><span className="mb-1 block text-slate-700">{label}</span><textarea className={AREA} rows={2} value={draft[k]} onChange={(e) => set(k, e.target.value)} /></label>
              ))}
            </div>
            <Button type="button" size="sm" variant="ghost" className="mt-2 text-red-700" disabled={busy} onClick={onRemove}>Remove this goal</Button>
          </details>
        </>
      ) : (
        <dl className="grid gap-x-4 gap-y-0.5 text-slate-700 sm:grid-cols-2">
          {([['Goal achieved', resultLabel(g.result)], ['Expected outcome', g.expectedOutcome], ['Actual progress', g.actualProgress], ['Evidence', g.evidence], ['Improvement areas', g.improvementAreas], ['Remaining gaps', g.remainingGaps]] as Array<[string, string | null]>).map(([k, v]) => v ? <div key={k}><dt className="inline font-medium">{k}: </dt><dd className="inline">{v}</dd></div> : null)}
        </dl>
      )}
    </li>
  );
}

export function GoalEvaluation({ d, busy, act, onDone }: FormProps) {
  const m = d.meeting as Meeting;
  const [drafts, setDrafts] = React.useState<Record<string, GoalDraft>>({});
  const [adding, setAdding] = React.useState<{ subjectId: string; draft: GoalDraft } | null>(null);
  const goals = d.subjects.flatMap((s) => s.goals);
  const draftFor = (g: ReviewGoal) => drafts[g.id] ?? draftOfGoal(g);
  /** Everything typed so far is saved with every button, so adding or removing a goal never loses it. */
  const saveTyped = async (except?: string) => {
    for (const g of goals) if (g.id !== except && !sameDraft(draftFor(g), draftOfGoal(g))) await mentoringApi(`/mentoring/review-goals/${g.id}`, 'PUT', payloadOfGoal(draftFor(g)));
  };
  return (
    <div className="space-y-4">
      {d.canWork && goals.length === 0 && d.subjects.length > 0 && <Button type="button" variant="outline" disabled={busy} onClick={() => act('seed', () => mentoringApi(`/mentoring/reviews/${m.id}/goals/from-plan`, 'POST', {}), 'The goals were taken from the learning plan.')}>Take the goals from the learning plan</Button>}
      {d.subjects.length === 0 && <p className="text-sm text-slate-600">There is no learning plan to evaluate.</p>}
      {d.subjects.map((s) => (
        <section key={s.subjectId} aria-label={s.subjectName} className="space-y-2" data-testid="goal-subject">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="mr-auto text-sm font-semibold text-slate-900">{s.subjectName}</h3>
            {s.tally.total > 0 && <span className="text-xs text-slate-600" data-testid="subject-tally">{tallyText(s.tally)}</span>}
          </div>
          {s.goals.length === 0 && <p className="text-sm text-slate-600">No goals yet.</p>}
          <ul className="space-y-2">
            {s.goals.map((g) => <GoalCard key={g.id} g={g} draft={draftFor(g)} canWork={d.canWork} busy={busy} onChange={(v) => setDrafts((x) => ({ ...x, [g.id]: v }))} onRemove={() => act('goal', async () => { await saveTyped(g.id); await mentoringApi(`/mentoring/review-goals/${g.id}/remove`, 'POST', {}); }, 'The goal was removed.')} />)}
          </ul>
          {d.canWork && (adding?.subjectId === s.subjectId ? (
            <div className="space-y-2 rounded-md bg-slate-50 p-3">
              <label className="block text-sm"><span className="mb-1 block text-slate-700">Goal <Required /></span><Input value={adding.draft.goal} onChange={(e) => setAdding({ ...adding, draft: { ...adding.draft, goal: e.target.value } })} /></label>
              <label className="block text-sm"><span className="mb-1 block text-slate-700">Expected learning outcome</span><Input value={adding.draft.expectedOutcome} onChange={(e) => setAdding({ ...adding, draft: { ...adding.draft, expectedOutcome: e.target.value } })} /></label>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" disabled={busy} blockedReason={!adding.draft.goal.trim() && 'Write the goal first.'} onClick={() => act('goal', async () => { await saveTyped(); await mentoringApi(`/mentoring/reviews/${m.id}/subjects/${s.subjectId}/goals`, 'POST', payloadOfGoal(adding.draft)); }, 'The goal was added.', () => setAdding(null))}>Add</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(null)}>Cancel</Button>
              </div>
            </div>
          ) : <Button type="button" size="sm" variant="ghost" onClick={() => setAdding({ subjectId: s.subjectId, draft: emptyGoalDraft() })}>Add a goal for {s.subjectName}</Button>)}
        </section>
      ))}
      {d.canWork && goals.length > 0 && <Foot><Button type="button" isLoading={busy} blockedReason={adding?.draft.goal.trim() ? 'Add the new goal first, or cancel it.' : null} onClick={() => act('goal', () => saveTyped(), 'The goals are saved.', onDone)}>Save</Button></Foot>}
    </div>
  );
}

// ─── Improvement areas, the parent and the observations ─────────────────────────────────────────────────────────
export function ImprovementAreas({ d, busy, act, onDone }: FormProps) {
  const m = d.meeting as Meeting;
  const [text, setText] = React.useState('');
  const [subjectId, setSubjectId] = React.useState('');
  const [reason, setReason] = React.useState(d.remarks.noImprovementReason ?? '');
  const [startOpen] = React.useState(!!reason);
  const all = [...d.subjects.flatMap((s) => s.improvementAreas.map((a) => ({ ...a, subject: s.subjectName }))), ...d.generalAreas.map((a) => ({ ...a, subject: 'The student as a whole' }))];
  return (
    <div className="space-y-4">
      {all.length === 0 && !d.canWork && <p className="text-sm text-slate-600" data-testid="no-areas">{d.remarks.noImprovementReason ? `None needed: ${d.remarks.noImprovementReason}` : 'None recorded.'}</p>}
      {all.length > 0 && (
        <ul className="divide-y divide-slate-100" aria-label="Improvement areas">
          {all.map((a) => <li key={a.id} className="flex items-center gap-2 py-1 text-sm" data-testid="area"><span className="mr-auto text-slate-900"><span className="font-medium">{a.subject}:</span> {a.area}</span>{d.canWork && <Button type="button" size="sm" variant="ghost" aria-label={`Remove ${a.area}`} disabled={busy} onClick={() => act('area', () => mentoringApi(`/mentoring/review-areas/${a.id}/remove`, 'POST', {}), 'The improvement area was removed.')}>Remove</Button>}</li>)}
        </ul>
      )}
      {d.canWork && (
        <div className="space-y-2">
          <label className="block text-sm"><span className="mb-1 block text-slate-700">Subject</span><Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}><option value="">The student as a whole</option>{d.subjects.map((s) => <option key={s.subjectId} value={s.subjectId}>{s.subjectName}</option>)}</Select></label>
          <label className="block text-sm"><span className="mb-1 block text-slate-700">Area to improve</span><Input maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /></label>
          <Button type="button" disabled={busy} blockedReason={!text.trim() && 'Write the area first.'} onClick={() => act('area', () => mentoringApi(`/mentoring/reviews/${m.id}/areas`, 'POST', { area: text, ...(subjectId ? { subjectId } : {}) }), 'The improvement area was added.', () => setText(''))}>Add</Button>
        </div>
      )}
      {d.canWork && all.length === 0 && (
        <details open={startOpen || undefined}>
          <summary className={MORE}>None needed</summary>
          <div className="space-y-2">
            <label className="block text-sm"><span className="mb-1 block text-slate-700">Reason <Required /></span><Input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
            <Button type="button" variant="outline" disabled={busy} blockedReason={!reason.trim() && 'Write a reason first.'} onClick={() => act('remarks', () => mentoringApi(`/mentoring/reviews/${m.id}/remarks`, 'PUT', { noImprovementReason: reason }), 'Recorded that no improvement area is needed.', onDone)}>Save the reason</Button>
          </div>
        </details>
      )}
    </div>
  );
}

/** Text boxes: the ones used every time are in view, the others open with More. They start open when something is written in them. */
export function FieldsGroup({ title, main, more, values, canWork, onChange }: { title: string; main: Array<[string, string]>; more: Array<[string, string]>; values: Record<string, string>; canWork: boolean; onChange: (k: string, v: string) => void }) {
  const [open] = React.useState(() => more.some(([k]) => values[k]));
  const box = ([k, label]: [string, string]) => <label key={k} className="block text-sm"><span className="mb-1 block text-slate-700">{label}</span><textarea className={AREA} rows={2} disabled={!canWork} value={values[k] ?? ''} onChange={(e) => onChange(k, e.target.value)} /></label>;
  return (
    <fieldset className="space-y-2">
      {title && <legend className="mb-1 text-sm font-semibold text-slate-900">{title}</legend>}
      {main.map(box)}
      {more.length > 0 && <details open={open || undefined}><summary className={MORE}>More</summary><div className="grid gap-2 sm:grid-cols-2">{more.map(box)}</div></details>}
    </fieldset>
  );
}

const textOf = (fields: Array<[string, string]>, values: Record<string, string | null>) => Object.fromEntries(fields.map(([k]) => [k, values[k] ?? '']));
/** The two parent texts that other screens count; the rest open with More. */
const PARENT_MAIN = ['parentCommunicated', 'parentFeedback'];

/** What is expected from the parent and what the parent said, with one save. What the parent said needs the meeting to have been held. */
export function ParentForm({ d, busy, act, onDone }: FormProps) {
  const m = d.meeting as Meeting;
  const held = m.conducted === true;
  const [before] = React.useState(() => ({ expect: textOf(EXPECTATION_FIELDS, d.remarks), said: textOf(POST_MEETING_FIELDS, d.postMeeting) }));
  const [v, setV] = React.useState(before);
  const save = () => act('parent', async () => {
    const expect = changedFields(before.expect, v.expect);
    const said = changedFields(before.said, v.said);
    if (Object.keys(expect).length > 0) await mentoringApi(`/mentoring/reviews/${m.id}/remarks`, 'PUT', expect);
    if (held && Object.keys(said).length > 0) await mentoringApi(`/mentoring/reviews/${m.id}/post-meeting`, 'PUT', said);
  }, 'Saved.', onDone);
  return (
    <div className="space-y-4">
      <FieldsGroup title="What we expect from the parent" main={EXPECTATION_FIELDS.slice(0, 1)} more={EXPECTATION_FIELDS.slice(1)} values={v.expect} canWork={d.canWork} onChange={(k, x) => setV((o) => ({ ...o, expect: { ...o.expect, [k]: x } }))} />
      {held && <FieldsGroup title="What the parent said" main={POST_MEETING_FIELDS.filter(([k]) => PARENT_MAIN.includes(k))} more={POST_MEETING_FIELDS.filter(([k]) => !PARENT_MAIN.includes(k))} values={v.said} canWork={d.canWork} onChange={(k, x) => setV((o) => ({ ...o, said: { ...o.said, [k]: x } }))} />}
      {!held && d.canWork && <p className="text-sm text-slate-600">What the parent said opens after the meeting is recorded as held.</p>}
      {d.canWork && <Foot><Button type="button" isLoading={busy} onClick={save}>Save</Button></Foot>}
    </div>
  );
}

/** What improved, the Mentor's own observation and the tutor's for each subject, with one save. */
export function ObservationsForm({ d, busy, act, onDone }: FormProps) {
  const m = d.meeting as Meeting;
  const [before] = React.useState(() => ({ own: textOf(REMARK_FIELDS, d.remarks), tutor: Object.fromEntries(d.subjects.map((s) => [s.subjectId, s.tutorObservation?.note ?? ''])) as Record<string, string> }));
  const [v, setV] = React.useState(before);
  const emptied = d.subjects.find((s) => before.tutor[s.subjectId] && !(v.tutor[s.subjectId] ?? '').trim());
  const save = () => act('observations', async () => {
    const own = changedFields(before.own, v.own);
    if (Object.keys(own).length > 0) await mentoringApi(`/mentoring/reviews/${m.id}/remarks`, 'PUT', own);
    for (const [subjectId, note] of Object.entries(changedFields(before.tutor, v.tutor))) await mentoringApi(`/mentoring/reviews/${m.id}/subjects/${subjectId}/tutor-note`, 'PUT', { note });
  }, 'Saved.', onDone);
  return (
    <div className="space-y-4">
      <FieldsGroup title="" main={REMARK_FIELDS} more={[]} values={v.own} canWork={d.canWork} onChange={(k, x) => setV((o) => ({ ...o, own: { ...o.own, [k]: x } }))} />
      {d.subjects.map((s) => (
        <div key={s.subjectId} className="space-y-1" data-testid="tutor-subject">
          <label className="block text-sm"><span className="mb-1 block text-slate-700">Tutor observation, {s.subjectName}</span>
            <textarea className={AREA} rows={2} disabled={!d.canWork} value={v.tutor[s.subjectId] ?? ''} onChange={(e) => { const x = e.target.value; setV((o) => ({ ...o, tutor: { ...o.tutor, [s.subjectId]: x } })); }} /></label>
          {s.tutorFeedback.length > 0 && <ul className="text-xs text-slate-600" aria-label={`Tutor feedback, ${s.subjectName}`}>{s.tutorFeedback.map((f, i) => <li key={`${f.date}-${i}`}>{longDayLabel(f.date)}, {f.source}: {f.text}</li>)}</ul>}
        </div>
      ))}
      {d.canWork && <Foot><Button type="button" isLoading={busy} blockedReason={emptied && `The tutor observation for ${emptied.subjectName} cannot be empty.`} onClick={save}>Save</Button></Foot>}
    </div>
  );
}

// ─── The next plan ──────────────────────────────────────────────────────────────────────────────────────────────
const NEXT_PLAN_BOXES: Array<['description' | 'objectives' | 'topics' | 'outcomes', string, boolean]> = [
  ['description', 'Description', true], ['objectives', 'Subject-specific objectives', false], ['topics', 'Planned topics', false], ['outcomes', 'Expected outcomes', false],
];
export function NextPlanSubject({ s, draft, canWork, onChange }: { s: ReviewSubject; draft: NextPlanDraft; canWork: boolean; onChange: (d: NextPlanDraft) => void }) {
  return (
    <section aria-label={s.subjectName} className="space-y-2 rounded-md border border-slate-200 p-3" data-testid="next-plan-subject" data-written={s.nextPlan !== null}>
      <div className="flex flex-wrap items-center gap-2"><h3 className="mr-auto text-sm font-semibold text-slate-900">{s.subjectName}</h3><Badge variant={s.nextPlan ? 'success' : 'warning'}>{s.nextPlan ? 'Written' : 'Not written'}</Badge></div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-sm sm:col-span-2"><span className="mb-1 block text-slate-700">Goals are</span><Select disabled={!canWork} value={draft.kind} onChange={(e) => onChange({ ...draft, kind: e.target.value })}>{NEXT_PLAN_KIND_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></label>
        {NEXT_PLAN_BOXES.map(([k, label, required]) => <label key={k} className="block text-sm"><span className="mb-1 block text-slate-700">{label} {required && <Required />}</span><textarea className={AREA} rows={2} disabled={!canWork} value={draft[k]} onChange={(e) => onChange({ ...draft, [k]: e.target.value })} /></label>)}
      </div>
    </section>
  );
}

export function NextPlan({ d, busy, act, onDone }: FormProps) {
  const m = d.meeting as Meeting;
  const [drafts, setDrafts] = React.useState<Record<string, NextPlanDraft>>({});
  const draftFor = (s: ReviewSubject) => drafts[s.subjectId] ?? draftOfNextPlan(s);
  const changed = d.subjects.filter((s) => !sameDraft(draftFor(s), draftOfNextPlan(s)));
  const broken = changed.find((s) => nextPlanProblems(draftFor(s)).length > 0);
  const unwritten = d.subjects.find((s) => !s.nextPlan && !changed.includes(s));
  const wrong = broken ? `${broken.subjectName} still needs ${nextPlanProblems(draftFor(broken)).join(', ')}.` : null;
  const approved = m.nextPlanApproved !== null && changed.length === 0;
  const saveTyped = async () => { for (const s of changed) await mentoringApi(`/mentoring/reviews/${m.id}/subjects/${s.subjectId}/next-plan`, 'PUT', draftFor(s)); };
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-1 text-sm text-slate-700">Starts on {longDayLabel(dayAfter(m.date))}<InfoTip about="the next learning plan">It starts once this review is completed. To add a new subject, change the schedule first.</InfoTip></p>
      {d.canWork && d.subjects.length > 0 && d.subjects.every((s) => !s.nextPlan) && changed.length === 0 && <Button type="button" variant="outline" disabled={busy} onClick={() => act('next', () => mentoringApi(`/mentoring/reviews/${m.id}/next-plan/from-current`, 'POST', {}), 'The next plan was started from the current plan.')}>Start from the current plan</Button>}
      {d.subjects.map((s) => <NextPlanSubject key={s.subjectId} s={s} draft={draftFor(s)} canWork={d.canWork} onChange={(v) => setDrafts((x) => ({ ...x, [s.subjectId]: v }))} />)}
      {approved && <Badge variant="success" data-testid="next-plan-approved">Approved {when(m.nextPlanApproved?.at)}</Badge>}
      {d.canWork && !approved && (
        <Foot>
          <Button type="button" variant="outline" disabled={busy || changed.length === 0 || !!wrong} onClick={() => act('next', saveTyped, 'The next plan is saved.', onDone)}>Save</Button>
          <Button type="button" isLoading={busy} blockedReason={wrong ?? (d.subjects.length === 0 ? 'There are no subjects.' : unwritten && `Write the plan for ${unwritten.subjectName} first.`)} onClick={() => act('approve', async () => { await saveTyped(); await mentoringApi(`/mentoring/reviews/${m.id}/next-plan/approve`, 'POST', {}); }, 'The next plan is approved.', onDone)}>{changed.length > 0 ? 'Save and approve' : 'Approve'}</Button>
        </Foot>
      )}
    </div>
  );
}

// ─── The list of parts, and completing ──────────────────────────────────────────────────────────────────────────
/** Every part of the review on one line, with one button each. The next part to do has the filled button. */
export function ReviewList({ d, busy, onOpen, onComplete }: { d: ReviewData; busy: boolean; onOpen: (p: ReviewPart) => void; onComplete: () => void }) {
  const parts = reviewParts(d);
  const done = parts.filter((p) => p.done).length;
  const ready = meetingRecorded(d);
  const next = ready ? parts.find((p) => !p.done)?.key : undefined;
  return (
    <section aria-label="Review" className="rounded-xl border border-slate-200 bg-white shadow-sm" data-testid="review-list">
      <div className="flex items-center justify-between gap-2 px-4 pt-4"><h2 className="text-base font-semibold text-slate-900">Review</h2><span className="text-sm text-slate-600" data-testid="parts-count">{done} of {parts.length} done</span></div>
      <ul className="divide-y divide-slate-100 px-4 py-1">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-3 py-2" data-testid="review-part" data-done={p.done}>
            {p.done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" /> : <Circle className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />}
            <span className="mr-auto min-w-0 text-sm"><span className="font-medium text-slate-900">{p.title}</span><span className="sr-only">{p.done ? ', done' : ', to do'}</span>{p.note && <span className="block text-slate-600">{p.note}</span>}</span>
            <Button type="button" className="h-11 min-w-20" variant={d.canWork && p.key === next ? 'primary' : 'outline'} aria-label={`${d.canWork ? 'Edit' : 'View'} ${p.title}`} onClick={() => onOpen(p.key)}>{d.canWork ? 'Edit' : 'View'}</Button>
          </li>
        ))}
      </ul>
      {d.canWork && <div className="border-t border-slate-100 p-4"><Button type="button" isLoading={busy} blockedReason={!d.canComplete && (!ready ? 'Record the meeting first.' : `${parts.length - done} left to do.`)} onClick={onComplete}>Complete the review and start the next learning plan</Button></div>}
    </section>
  );
}

const PART_FORM: Record<ReviewPart, React.ComponentType<FormProps>> = { exams: ExamRecord, goals: GoalEvaluation, areas: ImprovementAreas, parent: ParentForm, observations: ObservationsForm, next: NextPlan };

// ─── The page section ───────────────────────────────────────────────────────────────────────────────────────────
type Open = ReviewPart | 'meeting' | 'move' | 'cancel' | null;
/** The monthly parent review for one student: the meeting at the top, then each part on one line. Every form opens in a pop-up. */
export function MonthlyReviewPanel({ activationId }: { activationId: string }) {
  const [data, setData] = React.useState<ReviewData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<Open>(null);
  const [saves, setSaves] = React.useState(0);
  const base = `/mentoring/students/${activationId}/review`;

  const load = React.useCallback(async () => {
    try {
      setData(await mentoringApi(base));
      setError(null);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The review could not be loaded.');
    }
  }, [base]);
  React.useEffect(() => { void load(); }, [load]);

  const run = async (label: string, work: () => Promise<unknown>, done: string, after?: () => void) => {
    setBusy(label);
    setActionError(null);
    setNotice(null);
    try {
      await work();
      setNotice(done);
      setSaves((n) => n + 1);
      after?.();
    } catch (e) {
      setActionError(e instanceof Error && e.message ? e.message : 'That could not be done.');
    }
    // Loaded again after a failure too: one save can be several requests, and the first ones may have gone through.
    await load();
    setBusy(null);
  };
  const act: Act = (label, work, done, after) => void run(label, work, done, after);
  const show = (o: Open) => { setActionError(null); setNotice(null); setOpen(o); };
  const close = () => { setActionError(null); setOpen(null); };

  const m = data?.meeting ?? null;
  const working = busy !== null;
  const canMove = !!data && !!m && data.canWork && m.conducted !== true;
  const early = !!m && m.conducted === null && m.date > indiaTodayIso();
  const title = open === 'meeting' ? 'Meeting details' : open === 'move' ? 'Reschedule the meeting' : open === 'cancel' ? 'Cancel the meeting?' : data && open ? reviewParts(data).find((p) => p.key === open)?.title ?? '' : '';
  const Form = open && open in PART_FORM ? PART_FORM[open as ReviewPart] : null;

  return (
    <section aria-label="Monthly review" className="space-y-3" data-testid="monthly-review">
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {notice && !open && <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
      {actionError && !open && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{actionError}</p>}
      {!data && !error && <p className="text-sm text-slate-600">Loading the review</p>}
      {data && (
        <ReviewDashboard d={data} actions={m && data.canWork ? (
          <>
            <Button type="button" className="h-11" variant={meetingRecorded(data) || m.conducted === false ? 'outline' : 'primary'} blockedReason={early && `From ${dayLabel(m.date)}`} onClick={() => show('meeting')}><Pencil className="mr-1.5 h-4 w-4" aria-hidden="true" />Edit</Button>
            {canMove && <Button type="button" className="h-11" variant={m.conducted === false ? 'primary' : 'outline'} onClick={() => show('move')}><CalendarClock className="mr-1.5 h-4 w-4" aria-hidden="true" />Reschedule</Button>}
            {canMove && <Button type="button" className="h-11 text-red-700" variant="outline" onClick={() => show('cancel')}><X className="mr-1.5 h-4 w-4" aria-hidden="true" />Cancel meeting</Button>}
          </>
        ) : undefined} />
      )}
      {data && !m && (data.canSchedule ?? data.canWork) && <ScheduleForm busy={working} error={null} onSubmit={(v) => act('schedule', () => mentoringApi(`${base}/schedule`, 'POST', { date: v.date, start: v.start }), 'The meeting is scheduled.')} />}
      {data && m && <ReviewList d={data} busy={busy === 'complete'} onOpen={show} onComplete={() => act('complete', () => mentoringApi(`/mentoring/reviews/${m.id}/complete`, 'POST', {}), 'The review is completed. The next learning plan is now active.')} />}

      <PopUp id="review" title={title} open={open !== null && !!data && !!m} onClose={close} guard={!!data?.canWork} savedKey={saves} wide={open === 'goals' || open === 'next'}>
        {notice && <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
        {actionError && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{actionError}</p>}
        {data && m && open === 'meeting' && <MeetingForm d={data} busy={working} act={act} onDone={close} />}
        {data && m && open === 'move' && <ReviewMoveForm d={data} busy={working} onSubmit={(v) => act('move', () => mentoringApi(`/mentoring/reviews/${m.id}/reschedule`, 'POST', v), 'The meeting was moved. The tutors were told in the app.', close)} />}
        {data && m && open === 'cancel' && <ReviewCancelForm busy={working} onKeep={close} onSubmit={(reason) => act('cancel', () => mentoringApi(`/mentoring/reviews/${m.id}/cancel`, 'POST', { reason }), 'The meeting was cancelled.', close)} />}
        {data && m && Form && <Form d={data} busy={working} act={act} onDone={close} />}
      </PopUp>

      {data && data.previous.length > 0 && (
        <section aria-label="Previous reviews" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="mb-2 text-base font-semibold text-slate-900">Previous reviews</h2>
          <ul className="space-y-0.5 text-sm">{data.previous.map((p) => <li key={p.meetingId} data-testid="previous-review">{p.periodStart && p.periodEnd ? `${longDayLabel(p.periodStart)} to ${longDayLabel(p.periodEnd)}` : longDayLabel(p.date)}, held {longDayLabel(p.date)}</li>)}</ul>
        </section>
      )}
    </section>
  );
}
