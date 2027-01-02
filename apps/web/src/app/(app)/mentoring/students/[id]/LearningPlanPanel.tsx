"use client";

import * as React from 'react';
import { CalendarClock } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { mentoringApi } from '../../mentoring-client';
import { linkButton } from '../../mentoring-ui';
import { LearningPlanData, LearningPlanSubject, OVERALL_LABELS, PlanDraft, SubjectDraft, draftOf, formatDate, isDirty, payloadOf, saveProblem } from '../../learning-plan-view';

const AREA = 'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-50 disabled:text-slate-600';
const OVERALL_TONE: Record<LearningPlanData['status'], 'default' | 'success' | 'warning' | 'danger' | 'info'> = {
  NOT_STARTED: 'default', DRAFT: 'warning', PENDING_REVIEW_DATE: 'info', READY_FOR_REVIEW: 'info', APPROVED: 'success',
};

// ─── The one start and end date ──────────────────────────────────────────────────────────────────────────────────
export function PlanDates({ draft, latest, canEdit, onChange }: { draft: PlanDraft; latest?: string | null; canEdit: boolean; onChange: (dates: Partial<Pick<PlanDraft, 'startsOn' | 'endsOn'>>) => void }) {
  return (
    <div className="grid gap-3 rounded-md border border-slate-200 bg-white p-3 sm:grid-cols-2" data-testid="plan-dates">
      {([['startsOn', 'Start date'], ['endsOn', 'End date']] as const).map(([key, label]) => (
        <div key={key} className="text-sm">
          {canEdit ? (
            <label className="block" htmlFor={`plan-${key}`}>
              <span className="mb-1 block font-medium text-slate-700">{label}</span>
              <Input id={`plan-${key}`} type="date" value={draft[key]} min={key === 'endsOn' ? draft.startsOn || undefined : undefined} max={latest ?? undefined} onChange={(e) => onChange({ [key]: e.target.value })} />
            </label>
          ) : (
            <><p className="text-xs text-slate-500">{label}</p><p className="font-semibold text-slate-900">{formatDate(draft[key]) || 'Not set'}</p></>
          )}
        </div>
      ))}
    </div>
  );
}

// ─── The monthly review meeting ──────────────────────────────────────────────────────────────────────────────────
/** Scheduling the review meeting is a section of its own, not a small link, so it is not missed. */
export function ReviewMeetingCard({ date, href }: { date: string | null; href: string }) {
  return (
    <section aria-labelledby="plan-review-meeting" data-testid="plan-review-meeting" data-scheduled={date ? 'true' : undefined}
      className={`flex flex-col gap-4 rounded-lg border p-5 sm:flex-row sm:items-center ${date ? 'border-slate-200 bg-white' : 'border-brand-300 bg-brand-50'}`}>
      <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-700"><CalendarClock className="h-6 w-6" /></span>
      <div className="min-w-0 flex-1">
        <h3 id="plan-review-meeting" className="text-base font-semibold text-slate-900">{date ? `Monthly review meeting: ${formatDate(date)}` : 'Schedule the monthly review meeting'}</h3>
      </div>
      <a href={href} className={`${linkButton(date ? 'secondary' : 'primary')} min-h-11 w-full px-5 text-base sm:w-auto`}>{date ? 'Open the meeting' : 'Schedule the meeting'}</a>
    </section>
  );
}

// ─── One subject ─────────────────────────────────────────────────────────────────────────────────────────────────
const FIELDS: Array<[keyof SubjectDraft, string]> = [['objectives', 'Objectives'], ['topics', 'Topics'], ['outcomes', 'Expected outcome']];

export function SubjectPlanCard({ subject, draft, canEdit, onChange }: { subject: Pick<LearningPlanSubject, 'subjectId' | 'subjectName' | 'gradeName'>; draft: SubjectDraft; canEdit: boolean; onChange: (next: SubjectDraft) => void }) {
  return (
    <section aria-label={`${subject.subjectName} learning plan`} className="rounded-md border border-slate-200 bg-white p-3" data-testid="subject-plan" data-subject={subject.subjectId}>
      <h3 className="mb-2 text-sm font-semibold text-slate-900">{subject.subjectName}<span className="ml-2 font-normal text-slate-500">{subject.gradeName}</span></h3>
      <div className="grid gap-3 md:grid-cols-3">
        {FIELDS.map(([key, label]) => (
          <label key={key} className="block text-sm" htmlFor={`plan-${subject.subjectId}-${key}`}>
            <span className="mb-1 block font-medium text-slate-700">{label}</span>
            <textarea id={`plan-${subject.subjectId}-${key}`} rows={4} className={AREA} value={draft[key]} onChange={(e) => onChange({ ...draft, [key]: e.target.value })} disabled={!canEdit} />
          </label>
        ))}
      </div>
    </section>
  );
}

// ─── The page section ────────────────────────────────────────────────────────────────────────────────────────────
/** The learning plan: one start and end date, and the objectives, topics and expected outcome of every subject. */
export function LearningPlanPanel({ activationId, onChanged }: { activationId: string; onChanged?: () => void }) {
  const [data, setData] = React.useState<LearningPlanData | null>(null);
  const [draft, setDraft] = React.useState<PlanDraft | null>(null);
  const [busy, setBusy] = React.useState<'save' | 'approve' | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const base = `/mentoring/students/${activationId}/learning-plan`;

  const show = (next: LearningPlanData) => { setData(next); setDraft(draftOf(next)); };
  const load = React.useCallback(async () => {
    try {
      show(await mentoringApi(base));
      setError(null);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The learning plan could not be loaded.');
    }
  }, [base]);
  React.useEffect(() => { void load(); }, [load]);

  const act = async (key: 'save' | 'approve', run: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await run();
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'That could not be saved.');
    }
    setBusy(null);
  };
  const save = () => act('save', async () => show(await mentoringApi(base, 'PUT', payloadOf(draft as PlanDraft))));
  const approve = () => act('approve', async () => {
    if (data?.planStatus === 'DRAFT') await mentoringApi(`${base}/ready`, 'POST', {});
    await mentoringApi(`${base}/approve`, 'POST', {});
    show(await mentoringApi(base));
  });

  if (error && !draft) return <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>;
  if (!data || !draft) return <p className="text-sm text-slate-500">Loading the learning plan</p>;
  const dirty = isDirty(draft, data);
  const problem = saveProblem(draft);
  return (
    <section aria-label="Individual learning plan" className="space-y-3" data-testid="stage-learning-plan">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-semibold text-slate-900">{data.student.name}, learning plan</h2>
        <Badge variant={OVERALL_TONE[data.status]} data-testid="plan-status">{OVERALL_LABELS[data.status]}</Badge>
      </div>
      {!data.canEdit && <p className="text-xs text-slate-500">{data.stageStatus === 'NOT_STARTED' ? 'Start this stage to write the plan.' : 'View only. The assigned Mentor writes this plan.'}</p>}
      {data.subjects.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-300 p-3 text-sm text-slate-700">No subject has a schedule yet. Set the days and times in the Meeting with Parents step first.</p>
      ) : (
        <>
          <PlanDates draft={draft} latest={data.meeting?.date} canEdit={data.canEdit} onChange={(dates) => setDraft({ ...draft, ...dates })} />
          {data.subjects.map((s) => (
            <SubjectPlanCard key={s.subjectId} subject={s} draft={draft.subjects[s.subjectId]} canEdit={data.canEdit} onChange={(next) => setDraft({ ...draft, subjects: { ...draft.subjects, [s.subjectId]: next } })} />
          ))}
        </>
      )}
      {data.canEdit && !dirty && data.status !== 'NOT_STARTED' && data.problems.length > 0 && (
        <ul role="list" aria-label="What is still needed" className="space-y-0.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="plan-problems">
          {data.problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
      {error && <p role="alert" className="text-sm font-medium text-red-600">{error}</p>}
      {data.canEdit && data.subjects.length > 0 && (
        <div className="flex flex-wrap items-start gap-2">
          <Button type="button" isLoading={busy === 'save'} disabled={busy !== null} blockedReason={problem ?? (!dirty && data.planStatus !== null && 'Nothing is changed yet.')} onClick={save}>Save plan</Button>
          {data.planStatus !== null && data.planStatus !== 'APPROVED' && (
            <Button type="button" variant="outline" isLoading={busy === 'approve'} disabled={busy !== null} blockedReason={dirty ? 'Save the plan first.' : data.problems.length > 0 && 'Finish what is still needed first.'} onClick={approve}>Approve plan</Button>
          )}
        </div>
      )}
      {data.canEdit && data.subjects.length > 0 && data.stageStatus !== 'COMPLETED' && <ReviewMeetingCard date={data.meeting?.date ?? null} href={`/mentoring/students/${activationId}?panel=review`} />}
    </section>
  );
}
