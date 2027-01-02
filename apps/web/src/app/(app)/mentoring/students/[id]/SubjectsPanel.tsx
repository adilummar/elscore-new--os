"use client";

import * as React from 'react';
import { Plus } from 'lucide-react';
import { AgreedHoursInput } from '@/components/AgreedHoursInput';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { HoursPeriod, toMonthly } from '@/lib/agreed-hours';
import { AssignmentView, TutorTools } from '../../tutor-types';
import { TutorSelectionModal } from './TutorPanel';
import { isScheduleValue } from '../../subject-schedule';
import { cardDetail, scheduleLine, subjectLines, subjectProblem, subjectsSummary, subjectState, SubjectLine } from '../../subjects-panel-view';

/** Opens the subject's card in the timetable below (adding it first when it is not there), where frequency, days, times and the tutor are set. */
const openSchedule = (subjectId: string | null) => {
  if (subjectId) window.dispatchEvent(new CustomEvent('mentoring:schedule-add-subject', { detail: { subjectId } }));
  window.setTimeout(() => {
    const el = (subjectId && document.querySelector(`[data-assigned-tutor="${subjectId}"]`)) || document.querySelector('[data-subsection="C. Preferred timetable"]');
    if (el && 'scrollIntoView' in el) (el as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, 250);
};

interface Props {
  /** The `academic.subjects` list from the handover: what Sales entered, plus what the Mentor added. */
  lines: unknown;
  assignments: AssignmentView[];
  /** The stored subject schedule (`timetable.schedule`), shown under each subject. */
  schedule: unknown;
  /** Subjects the Mentor may add. Empty hides the form. */
  options: Array<{ id: string; name: string }>;
  canAdd: boolean;
  onAdd?: (subjectId: string, hours: { monthlyHours: number; hoursPeriod: HoursPeriod }, overCapacityReason?: string) => Promise<void>;
  /** The Mentoring Head can approve hours that go over the Mentor's limit, with a reason that is recorded. */
  canApproveOverCapacity?: boolean;
  /** Removes a subject the student no longer takes. A reason is required; the subject's history is kept. */
  onRemove?: (subjectId: string, reason: string) => Promise<void>;
  /** Choosing a tutor straight from a subject's card. Offered once the subject has a saved schedule, since tutors are matched against it. */
  tutorTools?: TutorTools;
  /** An Active student: adding a subject does not touch the activation, and classes of a new subject begin on a later day. */
  active?: boolean;
  /** Said instead of the usual note when nothing can be changed now. */
  readOnlyNote?: string;
}

/**
 * One place for a student's subjects. Each subject shows where it came from (Sales, or added by the Mentor with who and when), its
 * hours, its tutor and its schedule. The Mentor can add a subject the parent asked for later; its hours count toward the Mentor's
 * monthly capacity, and the API refuses it when they would not fit.
 */
export function SubjectsPanel({ lines, assignments, schedule, options, canAdd, onAdd, canApproveOverCapacity = false, tutorTools, onRemove, active = false, readOnlyNote }: Props) {
  const locked = new Set(tutorTools?.lockedSubjectIds ?? []);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const [picking, setPicking] = React.useState<{ subjectId: string; subject: string } | null>(null);
  const list: SubjectLine[] = subjectLines(lines);
  const taken = new Set(list.map((l) => l.subjectId).filter(Boolean));
  const choices = options.filter((o) => !taken.has(o.id));
  const [open, setOpen] = React.useState(false);
  const [subjectId, setSubjectId] = React.useState('');
  const [hours, setHours] = React.useState('');
  const [period, setPeriod] = React.useState<HoursPeriod>('WEEKLY');
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const problem = subjectProblem(subjectId, hours, period);
  const scheduleSubjects = isScheduleValue(schedule) ? schedule.subjects : [];
  const stateOf = (l: SubjectLine) => {
    const tutor = assignments.find((a) => a.subjectId === l.subjectId && a.status !== 'ENDED');
    return subjectState(!!tutor, !!scheduleSubjects.find((x) => x.subjectId === l.subjectId), tutor?.status === 'NEEDS_REVIEW');
  };
  const readyCount = list.filter((l) => stateOf(l).key === 'ready').length;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAdd || problem || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onAdd(subjectId, { monthlyHours: toMonthly(Number(hours), period), hoursPeriod: period }, canApproveOverCapacity && reason.trim() ? reason.trim() : undefined);
      setSubjectId('');
      setHours('');
      setReason('');
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'The subject could not be added.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4" data-testid="subjects-panel" data-subsection="Subjects">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1">
        <h4 className="text-sm font-semibold text-slate-800">Subjects ({list.length})</h4>
        {canAdd && choices.length > 0 && !open && (
          <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)} className="gap-1.5"><Plus className="h-4 w-4" aria-hidden="true" />Add subject</Button>
        )}
      </div>

      {list.length > 0 && <p className="mt-1 text-sm text-slate-800" data-testid="subjects-summary">{subjectsSummary(list, readyCount)}</p>}
      {!canAdd && <p className="mt-0.5 text-xs text-slate-600" data-testid="subjects-readonly-note">{readOnlyNote ?? 'View only.'}</p>}

      {list.length === 0 ? (
        <p className="mt-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-sm text-slate-700" data-testid="subjects-empty">
          No subjects yet.{canAdd ? ' Add the subjects the parent wants.' : ''}
        </p>
      ) : (
        <ul role="list" className="mt-2 grid gap-2 sm:grid-cols-2" aria-label="Subjects">
          {list.map((l) => {
            const tutor = assignments.find((a) => a.subjectId === l.subjectId && a.status !== 'ENDED');
            const plan = scheduleSubjects.find((x) => x.subjectId === l.subjectId);
            const state = stateOf(l);
            const demoTutor = tutorTools?.demoTutors?.find((d) => d.subjectId === l.subjectId);
            const coordinator = tutorTools?.demoCoordinators?.find((d) => d.subjectId === l.subjectId);
            return (
              <li key={l.key} className={`rounded-xl border bg-white p-3 text-sm ${state.key === 'ready' ? 'border-emerald-200' : 'border-slate-200'}`} data-testid="subject-card" data-origin={l.addedByMentor ? 'mentor' : 'sales'} data-state={state.key}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="text-base font-semibold text-slate-900">{l.subject}</p>
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${state.key === 'ready' ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}>
                    <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${state.key === 'ready' ? 'bg-emerald-600' : 'bg-amber-600'}`} />{state.label}
                  </span>
                </div>
                <p className="text-slate-800">{cardDetail(l, !!plan)}</p>
                {l.addedLater && <p className="text-xs text-sky-900">{l.origin}</p>}
                <dl className="mt-2 space-y-1">
                  <div className="flex gap-2"><dt className="w-32 shrink-0 text-slate-600">Tutor</dt><dd className="min-w-0 text-slate-900">{tutor ? tutor.tutorName : <span className="text-slate-600">None yet</span>}</dd></div>
                  {demoTutor && <div className="flex gap-2" data-testid="demo-tutor"><dt className="w-32 shrink-0 text-slate-600">Demo by</dt><dd className="min-w-0 text-slate-900">{demoTutor.tutorName}</dd></div>}
                  {coordinator && <div className="flex gap-2" data-testid="demo-coordinator"><dt className="w-32 shrink-0 text-slate-600">Demo coordinator</dt><dd className="min-w-0 text-slate-900">{coordinator.coordinatorName}</dd></div>}
                  <div className="flex gap-2"><dt className="w-32 shrink-0 text-slate-600">Schedule</dt><dd className="min-w-0 text-slate-900">{plan ? scheduleLine(plan) : <span className="text-slate-600">Not set yet</span>}</dd></div>
                </dl>
                {canAdd && l.subjectId && locked.has(l.subjectId) && (
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                    {plan && tutorTools?.canAssign && (
                      <Button type="button" size="sm" variant={tutor && state.key !== 'needs-review' ? 'outline' : 'primary'} onClick={() => setPicking({ subjectId: l.subjectId!, subject: l.subject })}>{tutor ? 'Change tutor' : 'Select tutor'}</Button>
                    )}
                    <Button type="button" size="sm" variant="outline" onClick={() => openSchedule(l.subjectId)}>Edit schedule</Button>
                  </div>
                )}
                {canAdd && !(l.subjectId && locked.has(l.subjectId)) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {plan && tutorTools?.canAssign && l.subjectId ? (
                      <>
                        <Button type="button" size="sm" variant={tutor && state.key !== 'needs-review' ? 'outline' : 'primary'} onClick={() => setPicking({ subjectId: l.subjectId!, subject: l.subject })}>{tutor ? 'Change tutor' : 'Select tutor'}</Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => openSchedule(l.subjectId)}>Edit schedule</Button>
                      </>
                    ) : (
                      <Button type="button" size="sm" variant={state.key === 'ready' ? 'outline' : 'primary'} onClick={() => openSchedule(l.subjectId)}>{plan ? 'Edit schedule and tutor' : 'Set schedule and tutor'}</Button>
                    )}
                    {onRemove && l.subjectId && removing !== l.subjectId && (
                      <Button type="button" size="sm" variant="ghost" className="text-red-700 hover:bg-red-50" onClick={() => setRemoving(l.subjectId)}>Remove subject</Button>
                    )}
                  </div>
                )}
                {onRemove && l.subjectId && removing === l.subjectId && (
                  <RemoveSubjectForm subject={l.subject} onCancel={() => setRemoving(null)} onRemove={async (why) => { await onRemove(l.subjectId!, why); setRemoving(null); }} />
                )}
              </li>
            );
          })}
        </ul>
      )}

      {tutorTools && picking && (
        <TutorSelectionModal subjectId={picking.subjectId} subjectName={picking.subject} tools={tutorTools} open onClose={() => setPicking(null)} onChanged={() => undefined} />
      )}

      {open && (
        <form onSubmit={submit} className="mt-3 grid gap-3 rounded-xl border border-sky-200 bg-sky-50/50 p-3 sm:grid-cols-[1fr_auto_auto] sm:items-start" aria-label="Add a subject">
          <label className="text-sm"><span className="mb-1 block font-medium text-slate-800">Subject</span>
            <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              <option value="">Choose a subject</option>
              {choices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </Select>
          </label>
          <div className="text-sm"><label htmlFor="add-subject-hours" className="mb-1 block font-medium text-slate-800">Hours agreed with the parent</label>
            <AgreedHoursInput id="add-subject-hours" hours={hours} period={period} onHours={setHours} onPeriod={setPeriod} />
          </div>
          <div className="flex gap-2 sm:mt-7">
            <Button type="submit" size="sm" blockedReason={problem} isLoading={busy}>Add subject</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => { setOpen(false); setError(null); }}>Cancel</Button>
          </div>
          {canApproveOverCapacity && (
            <label className="text-sm sm:col-span-3"><span className="mb-1 block font-medium text-slate-800">Reason, only if these hours go over the Mentor&apos;s limit</span>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Recorded with your name and the time" />
            </label>
          )}
          <p className="text-xs text-slate-700 sm:col-span-3">{canApproveOverCapacity ? "Counts toward the Mentor's monthly hours." : 'Counts toward your monthly hours.'} {active ? 'Classes begin tomorrow, or on the start date you choose.' : 'Adding a subject returns this section to Not verified.'}</p>
          {error && <p role="alert" className="text-sm font-medium text-red-800 sm:col-span-3">{error}</p>}
        </form>
      )}
    </div>
  );
}

/** Asks why a subject is being removed. The subject's demos, quotations and history are kept; its schedule and tutor booking are released. */
function RemoveSubjectForm({ subject, onRemove, onCancel }: { subject: string; onRemove: (reason: string) => Promise<void>; onCancel: () => void }) {
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onRemove(reason.trim());
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'The subject could not be removed.');
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="mt-3 rounded-lg border border-red-200 bg-red-50/60 p-3" aria-label={`Remove ${subject}`} data-testid="remove-subject-form">
      <p className="text-sm font-medium text-red-900">Remove {subject}?</p>
      <p className="mt-0.5 text-xs text-red-900">Its schedule and tutor booking are released. Demos, quotations and history are kept.</p>
      <label className="mt-2 block text-sm">
        <span className="mb-1 block font-medium text-slate-800">Reason</span>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="e.g. Parent dropped this subject" autoFocus />
      </label>
      {error && <p role="alert" className="mt-1 text-xs font-medium text-red-700">{error}</p>}
      <div className="mt-2 flex gap-2">
        <Button type="submit" size="sm" variant="danger" blockedReason={!reason.trim() && 'Write a reason first.'} isLoading={busy}>Remove subject</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
      </div>
    </form>
  );
}
