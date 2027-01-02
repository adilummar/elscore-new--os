"use client";

import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

import { STATE_TONE, hoursText, timeLabel } from './class-view';
import { mentoringApi } from './mentoring-client';
import { Banner, ListSkeleton, ToneBadge } from './mentoring-ui';
import { longDayLabel } from './timetable-view';
import {
  TUTOR_PAY_TEXT, ACTIVITY_CHOICES, ActivityDraft, ActivityInfo, ActivityOptions, COMPLETION_CHOICES, MessagePreview, SHARE_STATE, WorkspaceData, WorkspaceRole, activityProblems, audioUrl, copyText, draftOfActivity, emptyActivity,
  exceptionKind, fileSizeText, payloadOfActivity, verifyHint, workspaceBase,
} from './workspace-view';
import { FollowUps, StatusStrip, VersionHistory } from './ClassWorkspaceExtras';
import { classHref } from './classes-view';
import { NotHeldForm, VerifyForm, VerifyInput, VerifyLocked, payloadOfVerify } from './VerifyForm';
import { MeetLinkDisplay } from './ClassSections';
import { ClassActions } from './ClassActions';
import { ClassStepper } from './ClassStepper';
import { AfterPanel, BeforePanel, RescheduleDialog, TimingPanel, VerificationPanel } from './ClassStagePanels';
import { STEP_LABELS, StepId, canAskException, openingStep, stepViews } from './class-stepper-view';
import { call } from './workspace-api';
import { fmtDateTime } from '@/lib/time';
import { studentConsumed, studentConsumptionText, tutorConsumed, tutorConsumptionText, tutorStepsPending } from './consumption-view';

const AREA = 'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-600 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-50';
/** A moment in business time, 12-hour, with India time beside it. */
const when = (iso: string | null | undefined) => (iso ? fmtDateTime(iso) : '');
type Tab = 'before' | 'after' | 'timing' | 'review';
/** The Mentor class page has four tabs. The address calls the verification tab "verification"; inside it is "review". */
const tabOf = (v: string | undefined): Tab => (v === 'after' || v === 'timing' ? v : v === 'verification' || v === 'review' ? 'review' : 'before');


// ─── A message the person copies and shares themselves ──────────────────────────────────────────────────────────
interface MessageProps { role: WorkspaceRole; classKey: string; m: MessagePreview; busy: boolean; canAct: boolean; /** Leaves out the line about what is still missing. */ hideMissing?: boolean; run: (label: string, fn: () => Promise<unknown>, done: string) => void }

export function MessageBlock({ role, classKey, m, busy, canAct, hideMissing = false, run }: MessageProps) {
  const [manual, setManual] = React.useState<string | null>(null);
  const share = m.share;
  const copy = () => run(`copy-${m.key}`, async () => {
    const made = await call(role, `/${classKey}/shares`, 'POST', { templateKey: m.key });
    const ok = await copyText(made.text);
    if (!ok) setManual(made.text);
    await call(role, `/shares/${made.shareId}/copied`, 'POST');
  }, 'Copied. Paste it in the group, then confirm you shared it.');
  return (
    <section aria-label={m.name} className="rounded-md border border-slate-200 bg-white p-3" data-testid={`message-${m.key}`}>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h4 className="mr-auto text-sm font-semibold text-slate-900">{m.name}</h4>
        <ToneBadge variant={share?.confirmedAt ? 'success' : share?.copiedAt ? 'warning' : 'default'} data-testid="share-state">{SHARE_STATE(share)}</ToneBadge>
      </div>
      {m.ok && m.text ? <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-slate-50 p-2 text-sm text-slate-900" data-testid="message-text">{m.text}</pre> : !hideMissing && <p className="text-sm text-amber-800" data-testid="message-missing">{m.message ?? 'The message cannot be made yet.'}</p>}
      {!m.ok && role === 'TUTOR' && m.missing.includes('meetLink') && <p className="mt-1 text-xs text-slate-600" data-testid="meet-link-needed">The Mentor adds the Google Meet link.</p>}
      {manual && <textarea readOnly aria-label="Select and copy this message" className={`${AREA} mt-2`} rows={4} value={manual} onFocus={(e) => e.currentTarget.select()} />}
      {canAct && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busy || !m.ok} onClick={copy}>Copy message</Button>
          <Button type="button" size="sm" disabled={busy || !!share?.confirmedAt} blockedReason={!share && m.ok && 'Copy the message first.'} onClick={() => run('confirm', () => call(role, `/shares/${share!.id}/confirm`, 'POST'), 'Recorded that you shared it.')}>I shared it in the group</Button>
        </div>
      )}
      {share?.confirmedAt && <p className="mt-1 text-xs text-slate-600">Recorded as shared by {share.confirmedBy ?? 'a user'} on {when(share.confirmedAt)}.</p>}
    </section>
  );
}

// ─── Activities ──────────────────────────────────────────────────────────────────────────────────────────────────
function ActivityForm({ initial, busy, onSave, onCancel, submitLabel, options, legacy = false }: { initial: ActivityDraft; busy: boolean; submitLabel: string; onSave: (d: ActivityDraft) => void; onCancel?: () => void; options?: ActivityOptions; legacy?: boolean }) {
  const [d, setD] = React.useState(initial);
  const problems = activityProblems(d, { studentGradeId: options?.studentGradeId ?? null, legacy });
  const differs = !!d.gradeId && !!options?.studentGradeId && d.gradeId !== options.studentGradeId;
  const set = <K extends keyof ActivityDraft>(k: K, v: ActivityDraft[K]) => setD({ ...d, [k]: v });
  return (
    <div className="space-y-2 rounded-md bg-slate-50 p-3" data-testid="activity-form">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1 block text-slate-700">Title</span><Input value={d.title} onChange={(e) => set('title', e.target.value)} /></label>
        <label className="block text-sm"><span className="mb-1 block text-slate-700">Kind of activity</span>
          <select className={AREA} value={d.type} onChange={(e) => set('type', e.target.value)}>{ACTIVITY_CHOICES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
        </label>
        {d.type === 'OTHER' && <label className="block text-sm"><span className="mb-1 block text-slate-700">Describe the other kind</span><Input value={d.typeDescription} onChange={(e) => set('typeDescription', e.target.value)} /></label>}
        <label className="block text-sm"><span className="mb-1 block text-slate-700">Topic{legacy ? '' : <span className="text-red-600"> required</span>}</span><Input value={d.topic} onChange={(e) => set('topic', e.target.value)} /></label>
        <label className="block text-sm"><span className="mb-1 block text-slate-700">Grade it suits{legacy ? '' : <span className="text-red-600"> required</span>}</span>
          <select className={AREA} value={d.gradeId} onChange={(e) => set('gradeId', e.target.value)}><option value="">Choose</option>{(options?.grades ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}{g.id === options?.studentGradeId ? ' (the student)' : ''}</option>)}</select></label>
        <label className="block text-sm"><span className="mb-1 block text-slate-700">Learning level{legacy ? '' : <span className="text-red-600"> required</span>}</span>
          <select className={AREA} value={d.learningLevel} onChange={(e) => set('learningLevel', e.target.value)}><option value="">Choose</option>{(options?.levels ?? []).map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></label>
        <label className="block text-sm"><span className="mb-1 block text-slate-700">Option group, if this is one of several options</span><Input value={d.optionGroupKey} placeholder="For example Practice set" onChange={(e) => set('optionGroupKey', e.target.value)} /></label>
        {d.optionGroupKey.trim() !== '' && <label className="block text-sm"><span className="mb-1 block text-slate-700">Name of this option</span><Input value={d.optionLabel} placeholder="For example Easier version" onChange={(e) => set('optionLabel', e.target.value)} /></label>}
        <label className="block text-sm"><span className="mb-1 block text-slate-700">Due date, if any</span><Input type="date" value={d.dueDate} onChange={(e) => set('dueDate', e.target.value)} /></label>
      </div>
      {differs && <label className="block text-sm"><span className="mb-1 block text-slate-700">Why does this grade suit the student? <span className="text-red-600">required</span></span><textarea className={AREA} rows={2} value={d.suitabilityNote} onChange={(e) => set('suitabilityNote', e.target.value)} /></label>}
      {d.optionGroupKey.trim() !== '' && <p className="text-xs text-slate-600">A group counts as one activity. Up to {options?.maxOptionsPerGroup ?? 3} options; share each one.</p>}
      <label className="block text-sm"><span className="mb-1 block text-slate-700">Instructions for the student</span><textarea className={AREA} rows={3} value={d.instructions} onChange={(e) => set('instructions', e.target.value)} /></label>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" disabled={busy || problems.length > 0} onClick={() => onSave(d)}>{submitLabel}</Button>
        {onCancel && <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>}
        {problems.length > 0 && <span className="text-xs text-slate-600">Still needed: {problems.join(', ')}.</span>}
      </div>
    </div>
  );
}

function ActivityRow({ a, role, busy, canEdit, canRespond, run, options }: { a: ActivityInfo; role: WorkspaceRole; busy: boolean; canEdit: boolean; canRespond: boolean; run: (label: string, fn: () => Promise<unknown>, done: string) => void; options?: ActivityOptions }) {
  const [editing, setEditing] = React.useState(false);
  const [response, setResponse] = React.useState(a.studentResponse ?? '');
  const [completion, setCompletion] = React.useState(a.completion);
  const [remarks, setRemarks] = React.useState((role === 'TUTOR' ? a.tutorRemarks : a.mentorRemarks) ?? '');
  const mine = (id: string) => `/activities/${id}`;
  return (
    <li className="rounded-md border border-slate-200 bg-white p-3" data-testid="activity" data-shared={!!a.sharedAt}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="mr-auto text-sm font-semibold text-slate-900">{a.position}. {a.title}</h4>
        <ToneBadge variant="default">{a.type === 'OTHER' && a.typeDescription ? `Other: ${a.typeDescription}` : a.typeLabel}</ToneBadge>
        <ToneBadge variant={a.sharedAt ? 'success' : 'warning'}>{a.sharedAt ? 'Sharing recorded' : 'Not shared yet'}</ToneBadge>
      </div>
      <p className="text-xs text-slate-600">Topic: {a.topic || 'not recorded'}{a.gradeName ? `. ${a.gradeName}` : ''}{a.learningLevelLabel ? `, ${a.learningLevelLabel.toLowerCase()}` : ''}{a.dueDate ? `. Due ${a.dueDate}.` : ''}</p>
      {a.optionGroupKey && <p className="text-xs text-slate-600" data-testid="activity-option">Option {a.optionLabel} in the group {a.optionGroupKey}</p>}
      {a.suitabilityNote && <p className="text-xs text-slate-600">Why this grade suits the student: {a.suitabilityNote}</p>}
      <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{a.instructions}</p>
      {a.sharedAt && <p className="text-xs text-slate-600">Shared by {a.sharedBy ?? 'a user'} on {when(a.sharedAt)}.</p>}
      {role === 'TUTOR' && canEdit && !editing && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={busy || !!a.sharedAt} onClick={() => run('share-activity', () => call(role, `${mine(a.id)}/shared`, 'POST'), 'Recorded that you shared this activity.')}>I shared this activity</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>Edit</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run('remove-activity', () => call(role, `${mine(a.id)}/remove`, 'POST'), 'The activity was removed. It stays in the class history.')}>Remove</Button>
        </div>
      )}
      {role === 'TUTOR' && editing && <div className="mt-2"><ActivityForm initial={draftOfActivity(a)} busy={busy} options={options} legacy={!a.learningLevel} submitLabel="Save changes" onCancel={() => setEditing(false)} onSave={(d) => { setEditing(false); run('edit-activity', () => call(role, mine(a.id), 'PUT', payloadOfActivity(d)), a.sharedAt ? 'Saved. Sharing was cleared, so share the changed activity again.' : 'Saved.'); }} /></div>}
      {canRespond && (
        <details className="mt-2 text-sm"><summary className="cursor-pointer font-medium text-slate-700">What the student did: {a.completionLabel}</summary>
          <div className="mt-2 space-y-2">
            <label className="block"><span className="mb-1 block text-slate-700">Student response</span><textarea className={AREA} rows={2} value={response} onChange={(e) => setResponse(e.target.value)} /></label>
            <label className="block"><span className="mb-1 block text-slate-700">Completion</span><select className={AREA} value={completion} onChange={(e) => setCompletion(e.target.value)}>{COMPLETION_CHOICES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="block"><span className="mb-1 block text-slate-700">{role === 'TUTOR' ? 'Tutor remarks' : 'Mentor remarks'}</span><textarea className={AREA} rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></label>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run('response', () => call(role, `${mine(a.id)}/response`, 'PUT', { ...(response.trim() ? { response } : {}), completion, ...(role === 'TUTOR' ? { tutorRemarks: remarks } : { mentorRemarks: remarks }) }), 'Saved what the student did.')}>Save</Button>
          </div>
        </details>
      )}
    </li>
  );
}

// ─── The voice recording ─────────────────────────────────────────────────────────────────────────────────────────
export function VoicePanel({ role, classKey, w, busy, run }: { role: WorkspaceRole; classKey: string; w: WorkspaceData; busy: boolean; run: (label: string, fn: () => Promise<unknown>, done: string) => void }) {
  const v = w.after.voice;
  const sharedAt = w.after.voiceSharedAt ?? null;
  const canTick = role === 'TUTOR' && w.after.canEdit;
  /** The Mentor's After Class tick counts here for the Mentor. The tutor's own tick stays separate, because their pay waits for it. */
  const mentorTick = role === 'MENTOR' && !sharedAt ? w.workflow?.stages.submissions.find((s) => s.stage === 'AFTER' && s.checklist.items.voiceShared) ?? null : null;
  const shared = !!sharedAt || !!mentorTick;
  return (
    <section aria-label="Voice recording" className="rounded-md border border-slate-200 bg-white p-3" data-testid="voice-panel">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h4 className="mr-auto text-sm font-semibold text-slate-900">Voice recording</h4>
        <ToneBadge variant={shared ? 'success' : 'warning'}>{shared ? 'Shared' : 'Not shared yet'}</ToneBadge>
      </div>
      {canTick && (
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-slate-900">
          <input type="checkbox" className="h-5 w-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500" checked={!!sharedAt} disabled={busy} onChange={(e) => { const shared = e.target.checked; run('voice-shared', () => call(role, `/${classKey}/voice/shared`, 'POST', { shared }), shared ? 'Recorded that you shared the voice recording.' : 'The tick was removed.'); }} />
          <span>I shared the voice recording in the group</span>
        </label>
      )}
      {sharedAt && <p className="text-xs text-slate-600">Ticked by the tutor on {when(sharedAt)}.</p>}
      {mentorTick && <p className="text-xs text-slate-600">Ticked by {mentorTick.submittedBy ?? 'the Mentor'} on {when(mentorTick.submittedAt)}.</p>}
      {/* Classes from before this was a tick can still have a recording to play. */}
      {v && (
        <div className="mt-2 space-y-1">
          <p className="text-xs text-slate-600">{v.fileName}, {fileSizeText(v.size)}</p>
          <audio controls preload="none" src={audioUrl(role, v.id)} className="w-full" aria-label="Voice recording player" />
        </div>
      )}
    </section>
  );
}

// ─── The Mentor review ───────────────────────────────────────────────────────────────────────────────────────────
export function ReviewPanel({ w, classKey, busy, run, canWork, onClosed, stepsHref, actionsOnly = false }: { /** Only the exception. The figures, the verify form, follow-ups and cancelling are elsewhere on the class page. */ actionsOnly?: boolean; w: WorkspaceData; classKey: string; busy: boolean; canWork: boolean; run: (label: string, fn: () => Promise<unknown>, done: string) => void; onClosed: () => void; /** The class page, for layouts that do not show the steps themselves. */ stepsHref?: string }) {
  const r = w.review;
  const [reason, setReason] = React.useState('');
  const [cancelReason, setCancelReason] = React.useState('');
  const [note, setNote] = React.useState('');
  const x = r.exception;
  const xs = exceptionKind(x);
  const sessionId = w.class.sessionId;
  const paid = r.tutorPay === 'RECORDED';
  const missing = r.stagesMissing ?? [];
  const verify = (v: VerifyInput) => run('verify', () => mentoringApi(`/mentoring/classes/${sessionId}/verify`, 'POST', payloadOfVerify(v)), v.conducted ? 'The class is verified.' : 'The class is closed as not conducted.');
  return (
    <div className="space-y-3" data-testid="review-panel">
      {!actionsOnly && <>
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
          {([['Scheduled', hoursText(r.minutes.scheduled)], ['Reported by the tutor', r.minutes.reported == null ? 'Not reported' : hoursText(r.minutes.reported)], ['Verified', r.minutes.verified == null ? 'Not verified' : hoursText(r.minutes.verified)], ['Student consumed', hoursText(r.minutes.consumed)], ['Tutor consumed', hoursText(tutorConsumed(r) ? r.minutes.consumed : 0)]] as Array<[string, string]>).map(([k, v]) => <div key={k}><dt className="text-xs text-slate-600">{k}</dt><dd className="text-slate-900">{v}</dd></div>)}
        </dl>
        <p className="text-sm text-slate-700" data-testid="consumption">{studentConsumed(r) ? 'Consumed for the student' : 'Not consumed until the Mentor verifies it'}</p>
        <ul className="space-y-0.5 text-sm" aria-label="Review checklist">{w.class.checklist.map((i) => <li key={i.key} data-done={i.done}><span className="font-medium">{i.label}</span>: {i.detail}</li>)}</ul>
        {!paid && r.tutorPay !== 'NONE' && <p className={`rounded-md px-3 py-2 text-sm ${r.blockers.length ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`} data-testid="verify-hint">{verifyHint(r, w.class.update?.conducted === false)}</p>}
        {r.tutorPay && r.tutorPay !== 'WAITING_FOR_MENTOR' && <p className="text-sm text-slate-700" data-testid="tutor-pay">{TUTOR_PAY_TEXT[r.tutorPay]}</p>}
      </>}
      {!actionsOnly && <FollowUps role="MENTOR" classKey={classKey} items={r.followUps ?? []} busy={busy} canWork={canWork} run={run} />}
      {r.cancelled && !actionsOnly && <p className="rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-800">Cancelled by {r.cancelled.by ?? 'a user'} on {when(r.cancelled.at)}. Reason: {r.cancelled.reason}</p>}

      {!actionsOnly && canWork && r.canVerify && sessionId && (
        <VerifyForm c={{ ...w.class, blockers: r.blockers }} busy={busy} onVerify={verify} />
      )}
      {!actionsOnly && canWork && r.canMarkNotHeld && !r.canVerify && missing.length > 0 && sessionId && <><VerifyLocked missing={missing} href={stepsHref} /><NotHeldForm c={w.class} busy={busy} onVerify={verify} /></>}

      {xs !== 'NONE' && (
        <p className="rounded-md border border-slate-200 px-3 py-2 text-sm" data-testid="exception-state">
          Exception {xs === 'REQUESTED' ? 'requested' : xs === 'APPROVED' ? 'approved' : 'rejected'}. Asked by {x.requestedBy ?? 'a Mentor'} on {when(x.requestedAt)}: {x.reason}
          {x.decidedAt ? ` Decided by ${x.decidedBy ?? 'the Mentoring Head'} on ${when(x.decidedAt)}.` : ''}{x.decisionNote ? ` Note: ${x.decisionNote}` : ''}
        </p>
      )}
      {canAskException(w, canWork) && (
        <div className="space-y-2 rounded-md bg-slate-50 p-3">
          <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">Ask the Mentoring Head for an exception <span className="text-red-600">reason required</span></span><textarea className={AREA} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <Button type="button" size="sm" variant="outline" disabled={busy} blockedReason={!reason.trim() && 'Write a reason first.'} onClick={() => run('exception', () => call('MENTOR', `/${classKey}/exception`, 'POST', { reason }), 'The exception was sent to the Mentoring Head.')}>Request exception</Button>
        </div>
      )}
      {w.canDecideException && xs === 'REQUESTED' && (
        <div className="space-y-2 rounded-md bg-slate-50 p-3">
          <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">Note, required to reject</span><textarea className={AREA} rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="flex gap-2">
            <Button type="button" size="sm" disabled={busy} onClick={() => run('approve', () => call('MENTOR', `/${classKey}/exception/decide`, 'POST', { approve: true, note }), 'The exception is approved.')}>Approve exception</Button>
            <Button type="button" size="sm" variant="outline" disabled={busy} blockedReason={!note.trim() && 'Write a note to reject.'} onClick={() => run('reject', () => call('MENTOR', `/${classKey}/exception/decide`, 'POST', { approve: false, note }), 'The exception is rejected.')}>Reject exception</Button>
          </div>
        </div>
      )}

      {!actionsOnly && canWork && ['SCHEDULED', 'RESCHEDULED', 'RETURNED_FOR_CORRECTION'].includes(w.class.status) && (
        <div className="space-y-2 rounded-md border border-red-100 p-3">
          <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">Cancel this class <span className="text-red-600">reason required</span></span><textarea className={AREA} rows={2} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} /></label>
          <Button type="button" size="sm" variant="outline" disabled={busy} blockedReason={!cancelReason.trim() && 'Write a reason first.'} onClick={() => run('cancel', async () => { await call('MENTOR', `/${classKey}/cancel`, 'POST', { reason: cancelReason }); onClosed(); }, 'The class is cancelled. The tutor was told, and it is never consumed.')}>Cancel class</Button>
        </div>
      )}
    </div>
  );
}

/** One part of a class: a tab panel for the Mentor, or a part that opens and closes when the whole class is on one screen (the tutor). */
function Part({ id, tab, title, oneScreen, startOpen, children }: { id: string; tab: string; title: string; oneScreen: boolean; startOpen: boolean; children: React.ReactNode }) {
  if (!oneScreen) return <div role="tabpanel" id={id} aria-labelledby={tab} className="space-y-3">{children}</div>;
  return (
    <details open={startOpen} id={id} className="group border-t border-slate-200" data-testid={id}>
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"><ChevronRight className="mr-1 h-4 w-4 shrink-0 text-slate-600 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />{title}</summary>
      <div className="space-y-3 pb-2">{children}</div>
    </details>
  );
}

// ─── The drawer ──────────────────────────────────────────────────────────────────────────────────────────────────
/** One class: before it (reminder), after it (update, recording, activities) and the Mentor review. Used by the tutor and the Mentor. */
/**
 * `layout="tabs"` (the default) has the original three tabs for the Mentor's student panel. The tutor sees the same parts on one screen, with
 * their class update (`update`) as the first step after the class. `layout="sections"` (the Mentor class page) has one
 * tab bar at the top with Before class, After class, Actual time and Verification; the chosen tab shows directly under it, and stays chosen while
 * the page reloads after an action. The chosen tab is kept in the address (?tab=) so Back, refresh and a shared link return to it.
 */
export function ClassWorkspaceDrawer({ role, classKey, onClose, onChanged, layout = 'tabs', initialTab, update }: { role: WorkspaceRole; classKey: string; onClose: () => void; onChanged?: () => void; layout?: 'tabs' | 'sections'; initialTab?: string; /** The tutor's class update. It is given a way to load this class again once the update is sent. */ update?: (reload: () => Promise<void>) => React.ReactNode }) {
  const [w, setW] = React.useState<WorkspaceData | null>(null);
  const [tab, setTab] = React.useState<Tab>(() => tabOf(initialTab));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  /** The open step on the Mentor class page. Null until the class is loaded, so the first paint never shows a step the person cannot reach. */
  const [step, setStep] = React.useState<StepId | null>(null);
  const [rescheduling, setRescheduling] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const d: WorkspaceData = await call(role, `/${classKey}`);
      setW(d);
      setStep((cur) => cur ?? openingStep(initialTab, d));
      setError(null);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The class could not be opened.');
    }
  }, [role, classKey]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => { void load(); }, [load]);

  const run = (label: string, fn: () => Promise<unknown>, done: string, then?: () => void) => {
    void (async () => {
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        await fn();
        setNotice(done);
        await load();
        onChanged?.();
        then?.();
      } catch (e) {
        setError(e instanceof Error && e.message ? e.message : 'That could not be done.');
      }
      setBusy(false);
    })();
  };

  const sections = layout === 'sections';
  /** The tutor has no tabs: `tab` only says which part starts open. */
  const oneScreen = !sections && role === 'TUTOR';
  const show = (k: Tab) => oneScreen || tab === k;
  const choose = (key: string) => {
    const next = tabOf(key);
    setTab(next);
  };
  /** Opens a step and keeps it in the address (?tab=), so refresh, Back and a shared link return to it. */
  const go = (id: StepId) => {
    setStep(id);
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?tab=${id}`);
    // The page scrolls inside the app shell, so bring the step bar into view rather than scrolling the window.
    document.querySelector('[data-testid="class-stepper"]')?.scrollIntoView?.({ block: 'start' });
  };
  const mentor = role === 'MENTOR';
  const canWork = mentor ? !!w?.canWork : true;
  const tabs: Array<[Tab, string]> = [['before', 'Before class'], ['after', 'After class'], ...(mentor ? ([['review', 'Mentor review']] as Array<[Tab, string]>) : [])];
  const closedAfter = w ? !w.after.canEdit : false;
  const cancelled = w?.class.status === 'CANCELLED';
  const panelProps = { classKey, busy, canWork, run, go };
  /** The messages come after the activities, because they list them. */
  const groupMessages = w && (
    <section aria-label="Messages for the group" className="space-y-2">
      <h4 className="text-sm font-semibold text-slate-900">Messages for the group</h4>
      {w.after.messages.map((m) => <MessageBlock key={m.key} role={role} classKey={classKey} m={m} busy={busy} canAct={canWork && w.after.canEdit} hideMissing={mentor} run={run} />)}
    </section>
  );
  /** What was prepared and shared after the class, shown for the Mentor to read next to the After Class checklist. */
  const afterEvidence = w && !cancelled ? (
    <>
      <StatusStrip c={w.class} />
      <VoicePanel role={role} classKey={classKey} w={w} busy={busy} run={run} />
      <section aria-label="Post-class activities" className="space-y-2">
        <h4 className="text-sm font-semibold text-slate-900">Post-class activities ({w.after.activityCounts?.created ?? w.after.activities.length} created, {w.after.activityCounts?.shared ?? w.after.activities.filter((a) => a.sharedAt).length} shared)</h4>
        <ul className="space-y-2" aria-label="Activities">{w.after.activities.map((a) => <ActivityRow key={a.id} a={a} role={role} busy={busy} canEdit={false} canRespond={canWork} run={run} options={w.after.activityOptions} />)}</ul>
      </section>
      {groupMessages}
      <VersionHistory versions={w.after.versions ?? []} />
    </>
  ) : null;
  return (
    <section aria-label="Class workspace" className={sections ? '' : 'rounded-md border border-brand-200 bg-white p-3 shadow-sm'} data-testid="class-workspace">
      {!sections && <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{w ? `${w.class.subjectName}, ${w.student.name}` : 'Class'}</h3>
          {w && <p className="text-xs text-slate-600">{longDayLabel(w.class.date)}, {timeLabel(w.class)}. Tutor: {w.tutorName}.{w.mentorName ? ` Mentor: ${w.mentorName}.` : ''}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {w && <ToneBadge variant={STATE_TONE[w.class.state] ?? 'default'}>{w.class.stateLabel}</ToneBadge>}
          {w && role === 'MENTOR' && <ToneBadge variant={studentConsumed(w.class) ? 'success' : 'default'} data-testid="consumption-badge">{studentConsumptionText(w.class)}</ToneBadge>}
          {w && <ToneBadge variant={tutorConsumed(w.class) ? 'success' : tutorStepsPending(w.class) ? 'warning' : 'default'} data-testid="tutor-consumption-badge">{tutorConsumptionText(w.class)}</ToneBadge>}
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>Close</Button>
        </div>
      </div>}
      {sections
        ? (w && step ? <div className="mb-5">{mentor && <ClassActions w={w} classKey={classKey} busy={busy} canWork={canWork} error={error} run={run} onReschedule={() => setRescheduling(true)} />}<ClassStepper steps={stepViews(w, step)} selected={step} onSelect={go} /></div> : null)
        : !oneScreen && (
          <div role="tablist" aria-label="Class workspace sections" className="mb-3 flex gap-1 border-b border-slate-200">
            {tabs.map(([k, label]) => <button key={k} type="button" role="tab" id={`ws-tab-${k}`} aria-selected={tab === k} aria-controls={`ws-panel-${k}`} className={`px-3 py-1.5 text-sm ${tab === k ? 'border-b-2 border-brand-600 font-semibold text-brand-700' : 'text-slate-600'}`} onClick={() => setTab(k)}>{label}</button>)}
          </div>
        )}
      {error && <div className="mb-2"><Banner tone="error">{error}</Banner></div>}
      {notice && <div className="mb-2"><Banner tone="success">{notice}</Banner></div>}
      {!w && !error && <ListSkeleton rows={3} label="Loading the class" />}
      {w && cancelled && <p className="mb-2 rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-800">This class was cancelled.</p>}

      {w && !sections && show('before') && (
        <Part id="ws-panel-before" tab="ws-tab-before" title="Before class" oneScreen={oneScreen} startOpen={tab === 'before'}>
          <p className="text-sm text-slate-700">The reminder is due {w.before.leadMinutes} minutes before the class, at {when(w.before.targetAt)}.</p>
          {w.before.warning && <p role="alert" className={`rounded-md px-3 py-2 text-sm ${w.before.warning.level === 'red' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`} data-testid="reminder-warning" data-level={w.before.warning.level}>{w.before.warning.text}</p>}
          <MeetLinkDisplay link={w.before.meetLink} source={w.before.meetLinkSource ?? null} />
          {!cancelled && <MessageBlock role={role} classKey={classKey} m={w.before.message} busy={busy} canAct={canWork && !closedAfter} run={run} />}
        </Part>
      )}

      {w && !sections && show('after') && (
        <Part id="ws-panel-after" tab="ws-tab-after" title="After class" oneScreen={oneScreen} startOpen={tab === 'after'}>
          {!cancelled && (
            <>
              {/* The tutor's card, just above, already lists the steps left. */}
              {!oneScreen && <StatusStrip c={w.class} />}
              {update?.(load)}
              <VoicePanel role={role} classKey={classKey} w={w} busy={busy} run={run} />
              <section aria-label="Post-class activities" className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="mr-auto text-sm font-semibold text-slate-900">Post-class activities</h4>
                  <ToneBadge variant={(w.after.activityCounts?.created ?? w.after.activities.length) >= w.after.minimumActivities ? 'success' : 'warning'} data-testid="activity-count">{w.after.activityCounts?.created ?? w.after.activities.length} of at least {w.after.minimumActivities} created, {w.after.activityCounts?.shared ?? w.after.activities.filter((a) => a.sharedAt).length} shared</ToneBadge>
                </div>
                <ul className="space-y-2" aria-label="Activities">{w.after.activities.map((a) => <ActivityRow key={a.id} a={a} role={role} busy={busy} canEdit={w.after.canEdit} canRespond={canWork} run={run} options={w.after.activityOptions} />)}</ul>
                {role === 'TUTOR' && w.after.canEdit && (adding
                  ? <ActivityForm initial={emptyActivity(w.after.activityOptions?.studentGradeId ?? null)} options={w.after.activityOptions} busy={busy} submitLabel="Add activity" onCancel={() => setAdding(false)} onSave={(d) => { setAdding(false); run('add-activity', () => call(role, `/${classKey}/activities`, 'POST', payloadOfActivity(d)), 'The activity was added.'); }} />
                  : <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setAdding(true)}>Add an activity</Button>)}
              </section>
              {groupMessages}
              <VersionHistory versions={w.after.versions ?? []} />
              {role === 'TUTOR' && <FollowUps role="TUTOR" classKey={classKey} items={w.review.followUps ?? []} busy={busy} canWork run={run} />}
            </>
          )}
        </Part>
      )}

      {w && sections && mentor && step && (
        <div role="region" aria-label={`${STEP_LABELS[step]} step`} className="space-y-3" data-testid="stage-panel" data-step={step}>
          {cancelled && <p className="rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-800">{w.review.cancelled ? `Cancelled by ${w.review.cancelled.by ?? 'a user'} on ${when(w.review.cancelled.at)}. Reason: ${w.review.cancelled.reason}` : 'This class was cancelled.'}</p>}
          {step === 'before' && <BeforePanel w={w} {...panelProps} />}
          {step === 'after' && <AfterPanel w={w} {...panelProps} evidence={afterEvidence} />}
          {step === 'timing' && <TimingPanel w={w} {...panelProps} />}
          {step === 'verification' && <VerificationPanel w={w} busy={busy} canWork={canWork} run={run} go={go}><ReviewPanel actionsOnly w={w} classKey={classKey} busy={busy} run={run} canWork={canWork} onClosed={onClose} /></VerificationPanel>}
          {step !== 'verification' && canWork && !cancelled && w.review.canMarkNotHeld && w.class.sessionId && (
            <NotHeldForm c={w.class} busy={busy} onVerify={(v) => run('verify', () => mentoringApi(`/mentoring/classes/${w.class.sessionId}/verify`, 'POST', payloadOfVerify(v)), 'The class is closed as not conducted.')} />
          )}
        </div>
      )}
      {w && sections && mentor && <RescheduleDialog w={w} classKey={classKey} open={rescheduling} onClose={() => setRescheduling(false)} onDone={() => { setRescheduling(false); setNotice('The class is rescheduled. The tutor was told.'); void load(); onChanged?.(); }} />}

      {w && !sections && show('review') && mentor && (
        <div role="tabpanel" id="ws-panel-review" aria-labelledby={sections ? 'ws-tab-verification' : 'ws-tab-review'} className="space-y-3">
          <ReviewPanel w={w} classKey={classKey} busy={busy} run={run} canWork={canWork} onClosed={onClose} stepsHref={classHref(classKey)} />
        </div>
      )}
    </section>
  );
}
