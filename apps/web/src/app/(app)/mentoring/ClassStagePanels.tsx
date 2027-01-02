"use client";

import * as React from 'react';
import { AlertTriangle } from 'lucide-react';

import { Button } from '@/components/ui/Button';

import { MeetLinkDisplay } from './ClassSections';
import { afterChecklist, timingHistory } from './class-sections-view';
import {
  AFTER_ITEMS, ActualDraft, AfterDraft, RescheduleDraft, actualDraftOf, actualNoPayload, actualPayload, actualProblems, actualYesPayload, afterDraftOf, afterPayload, afterProblems, beforePayload, beforeProblems, canAskException, nextStep, reschedulePayload,
  rescheduleDraftOf, rescheduleProblems, StepId, submissionNote, submissionOf, timeInputOf, timeLines, toggleCode, tutorUpdateFull, verifyAfterTime, visibleChoices, BEFORE_ITEM, STEP_LABELS,
} from './class-stepper-view';
import { longDayLabel } from './timetable-view';
import { hoursText, timeLabel } from './class-view';
import { FOCUS, InfoTip, PANEL, StatusChip } from './mentoring-ui';
import { mentoringApi } from './mentoring-client';
import type { WorkspaceData } from './workspace-view';
import { VerifyLocked, payloadOfVerify } from './VerifyForm';
import { studentConsumptionText, tutorConsumptionText } from './consumption-view';
import { TimeInput12 } from '@/components/ui/TimeInput12';

export type Run = (label: string, fn: () => Promise<unknown>, done: string, then?: () => void) => void;
interface PanelProps { w: WorkspaceData; classKey: string; busy: boolean; canWork: boolean; run: Run; go: (id: StepId) => void }

const FIELD = 'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-600 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-50';
const BOX = 'mt-0.5 h-5 w-5 shrink-0 rounded border-slate-400 text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60';
const closed = (w: WorkspaceData) => ['CANCELLED', 'VERIFIED', 'NOT_CONDUCTED'].includes(w.class.status);

function StepHeading({ id, tip }: { id: StepId; tip?: string }) {
  return <div className="flex items-center gap-1"><h2 className="text-lg font-semibold text-slate-900">{STEP_LABELS[id]}</h2>{tip && <InfoTip about={STEP_LABELS[id]}>{tip}</InfoTip>}</div>;
}

function Problems({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return <ul className="space-y-0.5 text-sm text-amber-900" aria-label="Still needed" data-testid="still-needed">{items.map((p) => <li key={p} className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{p}</li>)}</ul>;
}

// ─── Before Class ────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * The Mentor's before-class checklist. The tick is their statement that the tutor sent the reminder; it is saved with who and when. It sits
 * inside the Class details card. The reminder message itself is copied and recorded on the tutor's own class page.
 */
export function BeforePanel({ w, classKey, busy, canWork, run, go }: PanelProps) {
  const saved = submissionOf(w, 'BEFORE');
  const [ticked, setTicked] = React.useState(!!saved);
  React.useEffect(() => { setTicked(!!saved); }, [saved?.version, saved?.submittedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const can = canWork && !closed(w);
  const problems = beforeProblems(ticked);
  const unchanged = !!saved && ticked;
  const submit = () => {
    if (unchanged) { go('after'); return; }
    run('submit-before', () => mentoringApi(`/mentoring/class-workspace/${encodeURIComponent(classKey)}/stages/BEFORE/submit`, 'POST', beforePayload(ticked)), 'Before Class is saved.', () => go('after'));
  };
  return (
    <div className="space-y-4" data-testid="stage-before">
      <StepHeading id="before" />
      <section aria-label="Class details" className={`${PANEL} p-4`}>
        <h3 className="text-sm font-semibold text-slate-900">Class details</h3>
        <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <div><dt className="text-xs font-medium text-slate-600">Date</dt><dd className="font-medium text-slate-900">{longDayLabel(w.class.date)}</dd></div>
          <div><dt className="text-xs font-medium text-slate-600">Scheduled time</dt><dd className="font-medium text-slate-900" data-testid="scheduled-time">{timeLabel(w.class)}</dd></div>
        </dl>
        <div className="mt-3 border-t border-slate-100 pt-3"><MeetLinkDisplay link={w.before.meetLink} source={w.before.meetLinkSource ?? null} /></div>
        <div role="group" aria-label="Before-class checklist" className="mt-3 border-t border-slate-100 pt-3" data-testid="before-checklist" data-submitted={!!saved}>
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-center gap-1"><h3 className="text-sm font-semibold text-slate-900">Before-class checklist</h3><InfoTip about="the before-class checklist">Your statement that the tutor sent the reminder. It does not prove the student read it. You can correct it and submit again; earlier versions are kept.</InfoTip></div>
            <StatusChip tone={saved ? 'success' : 'neutral'}>{saved ? 'Submitted' : 'Not submitted'}</StatusChip>
          </div>
          <label htmlFor="reminder-sent" className={`mt-3 flex items-start gap-3 rounded-lg border p-3 transition-colors ${ticked ? 'border-brand-300 bg-brand-50/60' : 'border-slate-200'} ${can && !busy ? 'cursor-pointer hover:border-brand-300' : ''}`}>
            <input id="reminder-sent" type="checkbox" className={BOX} checked={ticked} disabled={!can || busy} onChange={(e) => setTicked(e.target.checked)} />
            <span className="block min-w-0 flex-1">
              <span className="text-sm font-medium text-slate-900">{BEFORE_ITEM.label}</span>
              {saved && <span className="mt-1 block text-sm text-slate-700">{submissionNote(saved)}</span>}
            </span>
          </label>
          <div className="mt-4 space-y-2">
            {can ? (
              <Button type="button" disabled={busy || (!unchanged && problems.length > 0)} onClick={submit}>{unchanged ? 'Continue' : saved ? 'Save correction & Continue' : 'Submit & Continue'}</Button>
            ) : (
              <Button type="button" variant="outline" onClick={() => go('after')}>Continue to After Class</Button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

// ─── After Class ─────────────────────────────────────────────────────────────────────────────────────────────────
export function AfterPanel({ w, classKey, busy, canWork, run, go, evidence }: PanelProps & { evidence: React.ReactNode }) {
  const saved = submissionOf(w, 'AFTER');
  const [d, setD] = React.useState<AfterDraft>(() => afterDraftOf(saved));
  React.useEffect(() => { setD(afterDraftOf(saved)); }, [saved?.version, saved?.submittedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const can = canWork && !closed(w);
  const choices = visibleChoices(w.workflow?.activityChoices ?? []);
  const problems = afterProblems(d);
  const savedDraft = afterDraftOf(saved);
  const unchanged = !!saved && JSON.stringify(savedDraft.items) === JSON.stringify(d.items) && [...savedDraft.activities].sort().join() === [...d.activities].sort().join() && savedDraft.otherDescription.trim() === d.otherDescription.trim();
  const evidenceRows = afterChecklist(w);
  const update = tutorUpdateFull(w);
  const submit = () => {
    if (unchanged) { go('timing'); return; }
    run('submit-after', () => mentoringApi(`/mentoring/class-workspace/${encodeURIComponent(classKey)}/stages/AFTER/submit`, 'POST', afterPayload(d)), 'After Class is saved.', () => go('timing'));
  };
  return (
    <div className="space-y-4" data-testid="stage-after">
      <StepHeading id="after" />
      <section aria-label="After-class checklist" className={`${PANEL} p-4`} data-testid="after-checklist" data-submitted={!!saved}>
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-center gap-1"><h3 className="text-sm font-semibold text-slate-900">After-class checklist</h3><InfoTip about="the after-class checklist">You can correct it and submit again. Earlier versions are kept.</InfoTip></div>
          <StatusChip tone={saved ? 'success' : 'neutral'}>{saved ? 'Submitted' : 'Not submitted'}</StatusChip>
        </div>
        <ul className="mt-2 space-y-3">
          {AFTER_ITEMS.map((i) => {
            const proof = i.key === 'checklistShared' ? evidenceRows[0] : i.key === 'voiceShared' ? evidenceRows[1] : evidenceRows[2];
            // A saved tick is the Mentor's own word, so a missing record is not held against it.
            const note = proof.done || !savedDraft.items[i.key] ? `On file: ${proof.detail}` : null;
            return (
              <li key={i.key} className="flex items-start gap-3">
                <input id={`after-${i.key}`} type="checkbox" className={BOX} checked={!!d.items[i.key]} disabled={!can || busy} onChange={(e) => setD({ ...d, items: { ...d.items, [i.key]: e.target.checked } })} aria-describedby={note ? `after-${i.key}-note` : undefined} />
                <label htmlFor={`after-${i.key}`} className={`block min-w-0 flex-1 ${can && !busy ? 'cursor-pointer' : ''}`}>
                  <span className="text-sm font-medium text-slate-900">{i.label}</span>
                  {note && <span id={`after-${i.key}-note`} className="mt-0.5 block text-xs text-slate-600">{note}</span>}
                </label>
              </li>
            );
          })}
        </ul>

        <fieldset className="mt-4" disabled={!can || busy}>
          <legend className="text-sm font-medium text-slate-900">Activities given <span className="font-normal text-slate-600">(choose one or more)</span></legend>
          {choices.length === 0 && <p className="mt-1 text-sm text-slate-700">No activity options are set up. The Mentoring Head adds them in Settings.</p>}
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3" data-testid="activity-choices">
            {choices.map((c) => (
              <label key={c.code} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm ${d.activities.includes(c.code) ? 'border-brand-500 bg-brand-50 text-slate-900' : 'border-slate-300 bg-white text-slate-800'}`}>
                <input type="checkbox" className="h-4 w-4 rounded border-slate-400 text-brand-600 focus-visible:ring-2 focus-visible:ring-brand-500" checked={d.activities.includes(c.code)} onChange={() => setD({ ...d, activities: toggleCode(d.activities, c.code) })} />{c.label}
              </label>
            ))}
          </div>
          {d.activities.includes('OTHER') && (
            <label className="mt-3 block text-sm"><span className="mb-1 block font-medium text-slate-800">Describe the other activity</span><input className={FIELD} maxLength={200} value={d.otherDescription} onChange={(e) => setD({ ...d, otherDescription: e.target.value })} /></label>
          )}
        </fieldset>

        <div className="mt-4 space-y-2">
          {can && !unchanged && <Problems items={problems} />}
          {can ? <Button type="button" disabled={busy || (!unchanged && problems.length > 0)} onClick={submit}>{unchanged ? 'Continue' : saved ? 'Save correction & Continue' : 'Submit & Continue'}</Button> : <Button type="button" variant="outline" onClick={() => go('timing')}>Continue to Actual Time</Button>}
          {saved && <p className="text-xs text-slate-600">{submissionNote(saved)}</p>}
        </div>
      </section>

      <section aria-label="Update from the tutor" className={`${PANEL} p-4`} data-testid="tutor-update">
        <h3 className="text-sm font-semibold text-slate-900">Update from the tutor</h3>
        {update.length === 0
          ? <p className="mt-2 text-sm text-slate-700">Not submitted yet.</p>
          : <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">{update.map((r) => <div key={r.label}><dt className="text-xs font-medium text-slate-600">{r.label}</dt><dd className="whitespace-pre-wrap text-sm text-slate-900">{r.value}</dd></div>)}</dl>}
      </section>

      <section aria-label="What was shared" className="space-y-3">{evidence}</section>
    </div>
  );
}

// ─── Actual Time ─────────────────────────────────────────────────────────────────────────────────────────────────
/** Records the time the class took and verifies the class with it, in one press. The server still refuses it until the earlier steps are done. */
export function TimingPanel({ w, classKey, busy, canWork, run, go }: PanelProps) {
  const lines = timeLines(w);
  const mine = w.workflow?.mentorActual ?? null;
  const confirmed = w.workflow?.confirmedSchedule ?? null;
  const tutorU = w.class.update;
  const scheduledStart = w.class.startMinute;
  const scheduledEnd = w.class.endMinute;
  const start = mine?.startMinute ?? (tutorU?.conducted !== false ? tutorU?.actualStartMinute : null) ?? scheduledStart;
  const end = mine?.endMinute ?? (tutorU?.conducted !== false ? tutorU?.actualEndMinute : null) ?? scheduledEnd;

  const initialChoice = mine ? 'YES' : 'NO';
  const [choice, setChoice] = React.useState<'NO' | 'YES'>(initialChoice);
  const [d, setD] = React.useState<ActualDraft>({
    choice: initialChoice,
    start: timeInputOf(start),
    end: timeInputOf(end),
    reason: mine?.reason ?? '',
    confirmed: !!mine,
  });

  React.useEffect(() => {
    const nextChoice = mine ? 'YES' : 'NO';
    setChoice(nextChoice);
    setD({
      choice: nextChoice,
      start: timeInputOf(mine ? mine.startMinute : start),
      end: timeInputOf(mine ? mine.endMinute : end),
      reason: mine?.reason ?? '',
      confirmed: !!mine,
    });
  }, [mine?.startMinute, mine?.endMinute, mine?.at, confirmed?.at]); // eslint-disable-line react-hooks/exhaustive-deps

  const can = canWork && !closed(w);
  const problems = choice === 'YES' ? actualProblems(d) : [];
  const history = timingHistory(w);
  const path = `/mentoring/class-workspace/${encodeURIComponent(classKey)}/actual-time`;

  const [differs, setDiffers] = React.useState('');
  const check = verifyAfterTime(w, choice, d, differs);
  /** Saves the time first, then verifies with the same minutes. Pressing again after a failure is safe: the time is already saved. */
  const submit = () => {
    run(
      'verify',
      async () => {
        const saved = (await mentoringApi(path, 'PUT', choice === 'YES' ? actualYesPayload(d) : actualNoPayload())) as { sessionId: string };
        await mentoringApi(`/mentoring/classes/${saved.sessionId}/verify`, 'POST', payloadOfVerify(check.input));
      },
      'The class is verified.',
      () => go('verification')
    );
  };

  const removeMyActualTime = () => {
    run(
      'actual-time-clear',
      () => mentoringApi(path, 'PUT', { clear: true, reason: d.reason.trim() || 'Cleared by mentor' }),
      'Your actual time is removed. The tutor report is unchanged.',
      () => {
        setChoice('NO');
      }
    );
  };

  return (
    <div className="space-y-4" data-testid="stage-timing">
      <StepHeading
        id="timing"
        tip="Confirming verifies the class for these minutes. It never changes the schedule."
      />

      <section aria-label="Scheduled and actual time" className={`${PANEL} p-4`} data-testid="timing">
        <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {lines.map((l) => (
            <div key={l.label}>
              <dt className="text-xs font-medium text-slate-600">{l.label}</dt>
              <dd className={`mt-0.5 text-base ${l.differs ? 'font-semibold text-amber-900' : 'text-slate-900'}`}>{l.value}</dd>
              {l.note && <p className="text-xs text-slate-600">{l.note}</p>}
            </div>
          ))}
        </dl>
        {lines.some((l) => l.differs) && (
          <p className="mt-4 flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            The actual time differs from the schedule.
          </p>
        )}
        {history.length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-medium text-slate-700">Changes to the reported time</p>
            <ul className="mt-1 space-y-0.5 text-sm text-slate-700">
              {history.map((h) => (
                <li key={h.version}>Submission {h.version}, {h.at.slice(0, 16).replace('T', ' ')} UTC{h.by ? `, by ${h.by}` : ''}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {can && (
        <section aria-label="Record the actual time" className={`${PANEL} p-4`} data-testid="actual-form">
          <h3 className="text-sm font-semibold text-slate-900">Did the class time change?</h3>
          {check.missing.length > 0 && <div className="mt-3"><VerifyLocked missing={check.missing} /></div>}

          <div className="mt-3 space-y-2">
            <label className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm transition-colors ${choice === 'NO' ? 'border-brand-500 bg-brand-50/50' : 'border-slate-200 hover:bg-slate-50'}`}>
              <input
                type="radio"
                name="timeChangeQuestion"
                value="NO"
                checked={choice === 'NO'}
                onChange={() => setChoice('NO')}
                className="mt-0.5 h-4 w-4 text-brand-600 focus:ring-brand-500"
              />
              <div>
                <span className="font-medium text-slate-900">No, it was at the scheduled time</span>
              </div>
            </label>

            <label className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm transition-colors ${choice === 'YES' ? 'border-brand-500 bg-brand-50/50' : 'border-slate-200 hover:bg-slate-50'}`}>
              <input
                type="radio"
                name="timeChangeQuestion"
                value="YES"
                checked={choice === 'YES'}
                onChange={() => setChoice('YES')}
                className="mt-0.5 h-4 w-4 text-brand-600 focus:ring-brand-500"
              />
              <div>
                <span className="font-medium text-slate-900">Yes, the time was different</span>
              </div>
            </label>
          </div>

          {choice === 'NO' && (
            <div className="mt-4 rounded-md bg-slate-50 p-3 text-sm text-slate-800" data-testid="no-change-panel">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-600">Confirmed scheduled time:</p>
                  <p className="text-base font-semibold text-slate-900">{timeLabel(w.class)} ({hoursText(w.class.scheduledMinutes)})</p>
                </div>
                {confirmed && (
                  <span className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full font-medium">
                    Confirmed on record
                  </span>
                )}
              </div>
              {check.needsReason && (
                <label className="mt-3 block text-sm">
                  <span className="mb-1 block font-medium text-slate-800">Why does it differ from the tutor?</span>
                  <textarea className={FIELD} rows={2} maxLength={1000} value={differs} onChange={(e) => setDiffers(e.target.value)} />
                </label>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <Button type="button" disabled={busy || check.missing.length > 0} blockedReason={check.blocked} onClick={submit}>
                  Confirm & Verify class
                </Button>
                {mine && (
                  <Button type="button" variant="outline" disabled={busy} onClick={removeMyActualTime}>
                    Remove previous actual time correction
                  </Button>
                )}
              </div>
            </div>
          )}

          {choice === 'YES' && (
            <div className="mt-4 space-y-3" data-testid="time-change-form">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block text-sm">
                  <span className="mb-1 block font-medium text-slate-800">Actual start</span>
                  <TimeInput12 aria-label="Actual start" value={d.start} onChange={(e) => setD({ ...d, start: e.target.value })} />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block font-medium text-slate-800">Actual end</span>
                  <TimeInput12 aria-label="Actual end" value={d.end} onChange={(e) => setD({ ...d, end: e.target.value })} />
                </label>
                <div className="block text-sm">
                  <span className="mb-1 block font-medium text-slate-800">Scheduled reference</span>
                  <p className="py-2 text-sm text-slate-600">{timeLabel(w.class)}</p>
                </div>
                <label className="block text-sm sm:col-span-3">
                  <span className="mb-1 block font-medium text-slate-800">Reason for the difference</span>
                  <textarea
                    className={FIELD}
                    rows={2}
                    maxLength={1000}
                    placeholder="Why was the time different?"
                    value={d.reason}
                    onChange={(e) => setD({ ...d, reason: e.target.value })}
                  />
                </label>
              </div>

              <label className="flex items-start gap-2 pt-1 text-sm text-slate-800">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  checked={d.confirmed}
                  onChange={(e) => setD({ ...d, confirmed: e.target.checked })}
                />
                <span>I confirm this actual time is correct.</span>
              </label>

              <div className="mt-3 space-y-2">
                <Problems items={problems.length ? [`Still needed: ${problems.join(', ')}.`] : []} />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" disabled={busy || problems.length > 0 || check.missing.length > 0} blockedReason={check.blocked} onClick={submit}>
                    Save & Verify class
                  </Button>
                  {mine && (
                    <Button type="button" variant="outline" disabled={busy} onClick={removeMyActualTime}>
                      Remove my actual time
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {(!can || closed(w)) && (
        <Button type="button" variant="outline" onClick={() => go('verification')}>
          Continue to Verification
        </Button>
      )}
    </div>
  );
}

// ─── Verification ────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * The result of the verification, which happens in the Actual Time step. The rarer actions (send back to the tutor, exception)
 * have no other screen for an active student, so they stay here behind one closed line, shown only when there is something in it. It opens by
 * itself when the Head has to decide. Follow up, reschedule and cancel are buttons at the top of the page.
 */
export function VerificationPanel({ w, busy, canWork, run, go, children }: Omit<PanelProps, 'classKey'> & { children: React.ReactNode }) {
  const [reason, setReason] = React.useState('');
  const sessionId = w.class.sessionId;
  const status = w.class.status;
  const verified = w.review.minutes.verified;
  const toDecide = !!w.canDecideException && w.review.exception?.status === 'REQUESTED';
  const waiting = w.class.status === 'AWAITING_MENTOR_VERIFICATION';
  const canReturn = canWork && waiting && !!sessionId;
  const hasOther = canReturn || !!w.review.exception?.status || canAskException(w, canWork);
  const send = (kind: 'CORRECTION' | 'INCOMPLETE') => run(`return-${kind}`, () => mentoringApi(`/mentoring/classes/${sessionId}/return`, 'POST', { reason: reason.trim(), kind }), kind === 'INCOMPLETE' ? 'The class is marked incomplete and returned to the tutor.' : 'The class is returned to the tutor for correction.', () => setReason(''));
  return (
    <div className="space-y-4" data-testid="stage-verification">
      <StepHeading id="verification" />
      <section aria-label="Result" className={`${PANEL} p-4`} data-testid="verification-result" data-status={status}>
        {status === 'VERIFIED' ? (
          <>
            <StatusChip tone="success">Verified</StatusChip>
            <p className="mt-2 text-base font-semibold text-slate-900">{verified == null ? timeLabel(w.class) : hoursText(verified)}</p>
            <p className="mt-1 text-sm text-slate-700">{studentConsumptionText(w.review)}. {tutorConsumptionText(w.review)}.</p>
          </>
        ) : status === 'NOT_CONDUCTED' ? (
          <p className="text-sm font-medium text-slate-900">The class did not take place.</p>
        ) : status === 'CANCELLED' ? (
          <p className="text-sm font-medium text-slate-900">Cancelled.</p>
        ) : (
          <>
            <StatusChip tone="neutral">Not verified</StatusChip>
            {canWork && <div className="mt-3"><Button type="button" onClick={() => go('timing')}>Go to Actual Time</Button></div>}
          </>
        )}
      </section>
      {hasOther && <details open={toDecide} className={`${PANEL} p-4`} data-testid="other-actions">
        <summary className="cursor-pointer text-sm font-medium text-slate-800">Other actions</summary>
        <div className="mt-3 space-y-3">
          {children}
          {canReturn && (
            <section aria-label="Return the update" className="space-y-2 rounded-md border border-slate-200 bg-white p-4" data-testid="return-actions">
              <label className="block text-sm"><span className="mb-1 block font-medium text-slate-800">Send back to the tutor <span className="font-normal text-slate-600">(reason required)</span></span><textarea className={FIELD} rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={busy} blockedReason={!reason.trim() && 'Write a reason first.'} onClick={() => send('CORRECTION')}>Return for Correction</Button>
                <Button type="button" variant="outline" disabled={busy || !reason.trim()} onClick={() => send('INCOMPLETE')}>Mark Incomplete</Button>
              </div>
            </section>
          )}
        </div>
      </details>}
    </div>
  );
}

// ─── Edit Schedule / Reschedule ──────────────────────────────────────────────────────────────────────────────────
/**
 * A native dialog (focus is kept inside it, Escape closes it). It calls the existing reschedule action, so the server checks the tutor's
 * availability and the student's other classes, keeps the original time on record, and sends the notification. Nothing changes until it replies.
 */
export function RescheduleDialog({ w, classKey, open, onClose, onDone }: { w: WorkspaceData; classKey: string; open: boolean; onClose: () => void; onDone: () => void }) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const [d, setD] = React.useState<RescheduleDraft>(() => rescheduleDraftOf(w.class));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const today = React.useMemo(() => new Date().toLocaleDateString('en-CA'), []);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) { setD(rescheduleDraftOf(w.class)); setError(null); if (typeof el.showModal === 'function') el.showModal(); else el.setAttribute('open', ''); }
    if (!open && el.open) el.close();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const problems = rescheduleProblems(d, w.class, today);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await mentoringApi('/mentoring/classes/reschedule', 'POST', reschedulePayload(classKey, d));
      setBusy(false);
      onDone();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The class could not be rescheduled.');
      setBusy(false);
    }
  };
  return (
    <dialog ref={ref} onClose={onClose} onCancel={onClose} aria-labelledby="reschedule-title" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-lg p-0 shadow-xl backdrop:bg-slate-900/50" data-testid="reschedule-dialog">
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); if (problems.length === 0 && !busy) void save(); }} className="space-y-3 p-5">
        <h2 id="reschedule-title" className="text-lg font-semibold text-slate-900">Reschedule class</h2>
        <p className="text-sm text-slate-700">Current time: {longDayLabel(w.class.date)}, {timeLabel(w.class)}. The tutor is told about the change.</p>
        <label className="block text-sm"><span className="mb-1 block font-medium text-slate-800">New date</span><input type="date" min={today} className={FIELD} value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm"><span className="mb-1 block font-medium text-slate-800">New start</span><TimeInput12 aria-label="New start" value={d.start} onChange={(e) => setD({ ...d, start: e.target.value })} /></label>
          <label className="block text-sm"><span className="mb-1 block font-medium text-slate-800">New end</span><TimeInput12 aria-label="New end" value={d.end} onChange={(e) => setD({ ...d, end: e.target.value })} /></label>
        </div>
        <label className="block text-sm"><span className="mb-1 block font-medium text-slate-800">Reason</span><textarea className={FIELD} rows={2} maxLength={1000} value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} /></label>
        <label className="flex items-start gap-2 text-sm text-slate-800"><input type="checkbox" className={BOX} checked={d.confirmed} onChange={(e) => setD({ ...d, confirmed: e.target.checked })} />I confirm this class should move to the new time.</label>
        {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {problems.length > 0 && <p className="text-xs text-slate-600">Still needed: {problems.join(', ')}.</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={`inline-flex min-h-10 items-center rounded-md bg-white px-4 text-sm font-medium text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 ${FOCUS}`}>Cancel</button>
          <Button type="submit" disabled={busy || problems.length > 0}>{busy ? 'Saving' : 'Reschedule class'}</Button>
        </div>
      </form>
    </dialog>
  );
}

export { nextStep };
