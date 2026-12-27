"use client";

import * as React from 'react';
import { CalendarClock, Circle, CircleSlash, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import {
  ACTIVITIES, ATTENDANCE_CHOICES, ClassItem, PARTICIPATION_CHOICES, UpdateDraft, draftFromClass, hoursText, payloadOfUpdate, timeLabel, toggleActivity, updateProblems,
} from '../mentoring/class-view';
import { dayLabel, longDayLabel } from '../mentoring/timetable-view';

import { ClassWorkspaceDrawer } from '../mentoring/ClassWorkspaceDrawer';
import { tutorPortalApi } from './client';
import { cn } from '@/lib/utils';
import { ClassFilter, ClassGroup, canUpdate, classGroup, openingFilter, shortStep, workspaceTab } from './class-updates-view';
import { LOOK, Look } from './pay-look';

const AREA = 'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-600 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500';

// ─── The update form ─────────────────────────────────────────────────────────────────────────────────────────────
interface FormProps { c: ClassItem; draft: UpdateDraft; busy?: boolean; error?: string | null; onChange: (d: UpdateDraft) => void; onSubmit: () => void; onCancel: () => void }

export function ClassUpdateForm({ c, draft, busy = false, error = null, onChange, onSubmit, onCancel }: FormProps) {
  const set = <K extends keyof UpdateDraft>(k: K, v: UpdateDraft[K]) => onChange({ ...draft, [k]: v });
  const problems = updateProblems(draft);
  const conducted = draft.conducted === 'yes';
  const id = (k: string) => `update-${c.key}-${k}`;
  return (
    <section aria-label="Class update" className="rounded-md border border-slate-200 bg-slate-50 p-3" data-testid="update-form">
      <h3 className="mb-2 text-sm font-semibold text-slate-900">Class update, {c.subjectName}, {longDayLabel(c.date)}, {timeLabel(c)}</h3>
      <fieldset className="mb-2">
        <legend className="mb-1 text-sm font-medium text-slate-700">Was the class conducted?</legend>
        <div className="flex gap-4 text-sm">
          {([['yes', 'Yes, it was conducted'], ['no', 'No, it was not conducted']] as const).map(([v, label]) => (
            <label key={v} className="flex items-center gap-1.5"><input type="radio" name={id('conducted')} checked={draft.conducted === v} onChange={() => set('conducted', v)} />{label}</label>
          ))}
        </div>
      </fieldset>

      {draft.conducted === 'no' && (
        <label className="block text-sm" htmlFor={id('reason')}><span className="mb-1 block font-medium text-slate-700">Why was it not conducted? <span className="text-red-600">required</span></span><textarea id={id('reason')} rows={2} className={AREA} value={draft.notConductedReason} onChange={(e) => set('notConductedReason', e.target.value)} /></label>
      )}

      {conducted && (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="block text-sm" htmlFor={id('start')}><span className="mb-1 block font-medium text-slate-700">Actual start time <span className="text-red-600">required</span></span><Input id={id('start')} type="time" value={draft.actualStart} onChange={(e) => set('actualStart', e.target.value)} /></label>
            <label className="block text-sm" htmlFor={id('end')}><span className="mb-1 block font-medium text-slate-700">Actual end time <span className="text-red-600">required</span></span><Input id={id('end')} type="time" value={draft.actualEnd} onChange={(e) => set('actualEnd', e.target.value)} /></label>
            <div className="text-sm"><span className="mb-1 block font-medium text-slate-700">Actual teaching duration</span><p className="rounded-md bg-white px-3 py-2 text-slate-900" data-testid="actual-duration">{draft.actualStart && draft.actualEnd && draft.actualEnd > draft.actualStart ? hoursText(minutesBetween(draft.actualStart, draft.actualEnd)) : 'Worked out from the times'}</p></div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-sm" htmlFor={id('subject')}><span className="mb-1 block font-medium text-slate-700">Subject covered</span><Input id={id('subject')} value={draft.subjectCovered} placeholder={c.subjectName} onChange={(e) => set('subjectCovered', e.target.value)} /></label>
            <label className="block text-sm" htmlFor={id('topics')}><span className="mb-1 block font-medium text-slate-700">Topics covered <span className="text-red-600">required</span></span><Input id={id('topics')} value={draft.topicsCovered} onChange={(e) => set('topicsCovered', e.target.value)} /></label>
            <label className="block text-sm" htmlFor={id('attendance')}><span className="mb-1 block font-medium text-slate-700">Attendance <span className="text-red-600">required</span></span>
              <select id={id('attendance')} className={AREA} value={draft.attendance} onChange={(e) => set('attendance', e.target.value)}><option value="">Choose</option>{ATTENDANCE_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label className="block text-sm" htmlFor={id('participation')}><span className="mb-1 block font-medium text-slate-700">Student participation <span className="text-red-600">required</span></span>
              <select id={id('participation')} className={AREA} value={draft.participation} onChange={(e) => set('participation', e.target.value)}><option value="">Choose</option>{PARTICIPATION_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          </div>

          <label className="block text-sm" htmlFor={id('chapters')}><span className="mb-1 block font-medium text-slate-700">Chapters covered, one to a line</span>
            <textarea id={id('chapters')} rows={2} className={AREA} value={draft.chapters} placeholder="Each chapter on its own line. A weekly exam chooses its chapters from these." onChange={(e) => set('chapters', e.target.value)} /></label>
          <label className="block text-sm" htmlFor={id('portions')}><span className="mb-1 block font-medium text-slate-700">Portions completed <span className="text-red-600">required</span></span>
            <textarea id={id('portions')} rows={2} className={AREA} value={draft.portionsCompleted} onChange={(e) => set('portionsCompleted', e.target.value)} /></label>
          <label className="block text-sm" htmlFor={id('homework')}><span className="mb-1 block font-medium text-slate-700">Homework or assignments given <span className="text-red-600">required, write None if there is none</span></span>
            <textarea id={id('homework')} rows={2} className={AREA} value={draft.homework} onChange={(e) => set('homework', e.target.value)} /></label>

          <fieldset>
            <legend className="mb-1 text-sm font-medium text-slate-700">Post-class activities (choose as many as apply)</legend>
            <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
              {ACTIVITIES.map(([code, label]) => (
                <label key={code} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={draft.activities.includes(code)} onChange={() => set('activities', toggleActivity(draft.activities, code))} />{label}</label>
              ))}
            </div>
            {draft.activities.includes('OTHER') && (
              <label className="mt-2 block text-sm" htmlFor={id('other')}><span className="mb-1 block font-medium text-slate-700">Describe the other activity <span className="text-red-600">required</span></span><Input id={id('other')} value={draft.otherActivity} onChange={(e) => set('otherActivity', e.target.value)} /></label>
            )}
          </fieldset>

          <label className="block text-sm" htmlFor={id('evaluation')}><span className="mb-1 block font-medium text-slate-700">Remarks, class evaluation</span>
            <textarea id={id('evaluation')} rows={3} className={AREA} value={draft.evaluationRemarks} placeholder="Understanding, attention and participation, progress, difficulties, how effective the class was, what to improve" onChange={(e) => set('evaluationRemarks', e.target.value)} /></label>
          <label className="block text-sm" htmlFor={id('covered')}><span className="mb-1 block font-medium text-slate-700">Remarks, topics covered in class</span>
            <textarea id={id('covered')} rows={3} className={AREA} value={draft.coveredRemarks} placeholder="Topics taught, chapters, exercises done, activities, homework given, topics remaining" onChange={(e) => set('coveredRemarks', e.target.value)} /></label>
          <label className="block text-sm" htmlFor={id('notes')}><span className="mb-1 block font-medium text-slate-700">Additional remarks <span className="text-red-600">required, write None if there are none</span></span><textarea id={id('notes')} rows={2} className={AREA} value={draft.classNotes} onChange={(e) => set('classNotes', e.target.value)} /></label>
        </div>
      )}

      {draft.resubmitting && (
        <label className="mt-3 block text-sm" htmlFor={id('resubmit')}><span className="mb-1 block font-medium text-slate-700">What did you change? <span className="text-red-600">required</span></span>
          <textarea id={id('resubmit')} rows={2} className={AREA} value={draft.resubmitReason} onChange={(e) => set('resubmitReason', e.target.value)} /></label>
      )}

      {draft.conducted !== '' && (
        <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={draft.voiceSent} onChange={(e) => set('voiceSent', e.target.checked)} /><span>I have sent my voice update to the Mentor. <span className="text-slate-600">The Mentor confirms when it arrives. Nothing is recorded or stored here.</span></span></label>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" isLoading={busy} disabled={busy || problems.length > 0} onClick={onSubmit}>Submit class update</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        {problems.length > 0 && <p className="text-xs text-slate-600" data-testid="update-missing">Still needed: {problems.join(', ')}.</p>}
      </div>
      <p className="mt-1 text-xs text-slate-600">The Mentor decides whether the class counts. You are paid once it is verified and your steps are done.</p>
      {error && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{error}</p>}
    </section>
  );
}

const minutesBetween = (a: string, b: string) => Number(b.slice(0, 2)) * 60 + Number(b.slice(3, 5)) - (Number(a.slice(0, 2)) * 60 + Number(a.slice(3, 5)));

// ─── One of my classes ───────────────────────────────────────────────────────────────────────────────────────────
const EDGE: Record<ClassGroup, string> = { CONSUMED: 'border-l-emerald-500', YOURS: 'border-l-amber-500', MENTOR: 'border-l-sky-500', UPCOMING: 'border-l-slate-300', CLOSED: 'border-l-slate-300' };
const PLAIN = { box: 'border-slate-200 bg-slate-100', text: 'text-slate-700' };

export function MyClassCard({ c, onUpdate, onWorkspace }: { c: ClassItem; onUpdate: () => void; onWorkspace?: () => void }) {
  const group = classGroup(c);
  const returned = c.state === 'RETURNED_FOR_CORRECTION';
  const look: Look = returned
    ? { label: 'Sent back to you', icon: Undo2, box: 'border-red-300 bg-red-100', text: 'text-red-800' }
    : group === 'UPCOMING' ? { ...PLAIN, label: 'Upcoming', icon: CalendarClock } : group === 'CLOSED' ? { ...PLAIN, label: c.stateLabel, icon: CircleSlash } : LOOK[group];
  // The button for the next step stands out; the other one stays plain.
  const updateFirst = group === 'YOURS' && (returned || !c.update);
  return (
    <article aria-label={`${c.subjectName} ${timeLabel(c)}`} className={cn('rounded-lg border border-l-4 border-slate-200 bg-white p-4', returned ? 'border-l-red-500' : EDGE[group])} data-testid="my-class" data-state={c.state} data-group={group}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="mr-auto min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">{c.studentName}, {c.subjectName}</h2>
          <p className="mt-0.5 text-sm text-slate-600">{dayLabel(c.date)}, {timeLabel(c)}{c.moved ? ' (moved)' : ''}{c.verified ? `. Mentor verified ${hoursText(c.verified.minutes)}` : ''}</p>
        </div>
        <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium', look.box, look.text)}><look.icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{look.label}</span>
      </div>
      {c.returned && <p role="alert" className="mt-2 text-sm text-red-800">Mentor: {c.returned.reason}</p>}
      {(c.blockers ?? []).length > 0 && (
        <ul aria-label="Steps left" className="mt-2 flex flex-wrap gap-1.5" data-testid="tutor-steps">
          {(c.blockers ?? []).map((m) => <li key={m} className="inline-flex items-center gap-1.5 rounded-md bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900"><Circle className="h-3 w-3 shrink-0" aria-hidden="true" />{shortStep(m)}</li>)}
        </ul>
      )}
      {(canUpdate(c) || (onWorkspace && c.status !== 'CANCELLED')) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {canUpdate(c) && <Button type="button" className="h-11" variant={updateFirst ? 'primary' : 'outline'} onClick={onUpdate}>{c.update ? 'Correct update' : 'Send class update'}</Button>}
          {onWorkspace && c.status !== 'CANCELLED' && <Button type="button" className="h-11" variant={group === 'YOURS' && !updateFirst ? 'primary' : 'outline'} onClick={onWorkspace}>Class workspace</Button>}
        </div>
      )}
    </article>
  );
}

/** The counts per state, which also choose which classes are listed. */
export function ClassFilters({ classes, value, onChange }: { classes: readonly ClassItem[]; value: ClassFilter; onChange: (f: ClassFilter) => void }) {
  const options: Array<[ClassFilter, Pick<Look, 'label' | 'box' | 'text'> & { icon?: Look['icon'] }]> = [...(['YOURS', 'MENTOR', 'CONSUMED'] as const).map((s): [ClassFilter, Look] => [s, LOOK[s]]), ['ALL', { ...PLAIN, label: 'All classes' }]];
  return (
    <div role="group" aria-label="Show" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {options.map(([key, look]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
          className={cn('rounded-lg border px-3 py-2 text-left transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500', look.box, look.text, value === key ? 'ring-2 ring-brand-700' : 'hover:shadow-sm')}>
          <span className="flex items-center gap-1.5 text-sm font-medium">{look.icon && <look.icon className="h-4 w-4 shrink-0" aria-hidden="true" />}{look.label}</span>
          <span className="block text-lg font-semibold tabular-nums">{key === 'ALL' ? classes.length : classes.filter((c) => classGroup(c) === key).length}</span>
        </button>
      ))}
    </div>
  );
}

/** The signed-in tutor's own classes for a range, each with its update form. */
export function MyClasses({ from, to }: { from: string; to: string }) {
  const [classes, setClasses] = React.useState<ClassItem[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);
  const [workspace, setWorkspace] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<UpdateDraft | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  /** Null until the tutor chooses, so the page keeps opening on what needs them. */
  const [chosen, setChosen] = React.useState<ClassFilter | null>(null);

  const load = React.useCallback(async () => {
    try {
      setClasses(await tutorPortalApi(`/tutor-portal/classes?from=${from}&to=${to}`));
      setError(null);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Your classes could not be loaded.');
    }
  }, [from, to]);
  React.useEffect(() => { setChosen(null); void load(); }, [load]);

  const submit = async (c: ClassItem) => {
    if (!draft) return;
    setBusy(true);
    setFormError(null);
    try {
      await tutorPortalApi(`/tutor-portal/classes/${c.key}/update`, 'PUT', payloadOfUpdate(draft));
      setNotice('Your class update was sent to your Mentor.');
      setOpen(null);
      await load();
    } catch (e) {
      setFormError(e instanceof Error && e.message ? e.message : 'The update could not be sent.');
    }
    setBusy(false);
  };

  const filter = chosen ?? openingFilter(classes ?? []);
  // A class being worked on stays in the list even when finishing a step moves it to another state.
  const shown = (classes ?? []).filter((c) => filter === 'ALL' || classGroup(c) === filter || c.key === workspace || c.key === open);
  return (
    <section aria-label="My class updates" className="space-y-3" data-testid="my-classes">
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
      {!classes && !error && <p role="status" className="text-sm text-slate-600">Loading your classes</p>}
      {classes && classes.length > 0 && <ClassFilters classes={classes} value={filter} onChange={setChosen} />}
      {classes && classes.length > 0 && shown.length === 0 && <p className="rounded-md border border-dashed border-slate-300 p-3 text-sm text-slate-600">No classes here.</p>}
      {classes && classes.length === 0 && <p className="rounded-md border border-dashed border-slate-300 p-3 text-sm text-slate-600">You have no classes in these dates.</p>}
      {shown.map((c) => (
        <div key={c.key} className="space-y-2">
          <MyClassCard c={c} onUpdate={() => { setNotice(null); setFormError(null); setDraft(draftFromClass(c)); setOpen(c.key); }} onWorkspace={() => setWorkspace(workspace === c.key ? null : c.key)} />
          {workspace === c.key && <ClassWorkspaceDrawer role="TUTOR" classKey={c.key} initialTab={workspaceTab(c)} onClose={() => setWorkspace(null)} onChanged={() => void load()} />}
          {open === c.key && draft && <ClassUpdateForm c={c} draft={draft} busy={busy} error={formError} onChange={setDraft} onSubmit={() => void submit(c)} onCancel={() => setOpen(null)} />}
        </div>
      ))}
    </section>
  );
}
