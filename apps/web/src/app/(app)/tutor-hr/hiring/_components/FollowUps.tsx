"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarClock } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { cn } from '@/lib/utils';
import {
  cancelFollowUp, completeFollowUp, getStaff, rescheduleFollowUp, scheduleFollowUp,
} from '../actions';
import { fmtDateTime, fromLocalInput, toLocalInput } from '../constants';
import { DUE_LABEL, followUpDue, personName, quickTimes } from '../follow-up-view';
import { ActionDialog, Field, runAction, textareaClass } from './kit';
import { showProblem } from '@/lib/errors/notify';

type Common = { isOpen: boolean; onClose: () => void; onDone: (msg?: string) => void };

function useAction(onDone: Common['onDone'], onClose: Common['onClose']) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const exec = async (p: Promise<any>, msg: string | ((r: any) => string)) => {
    setBusy(true);
    const r = await runAction<any>(p, setError);
    setBusy(false);
    if (r !== null) { onClose(); onDone(typeof msg === 'function' ? msg(r) : msg); }
  };
  return { busy, error, exec };
}

/** Date and time box with one-tap choices underneath. */
function WhenField({ label, value, onChange, required, hint }: { label: string; value: string; onChange: (v: string) => void; required?: boolean; hint?: string }) {
  const [quick] = useState(() => quickTimes());
  return (
    <Field label={label} required={required} hint={hint}>
      <div className="space-y-2">
        <Input type="datetime-local" aria-label={label} required={required} min={toLocalInput()} value={value} onChange={(e) => onChange(e.target.value)} />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${label}: quick choices`}>
          {quick.map((q) => (
            <button key={q.label} type="button" onClick={() => onChange(q.value)} aria-pressed={value === q.value}
              className={cn('h-8 rounded-full border px-3 text-xs font-medium transition-colors',
                value === q.value ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')}>
              {q.label}
            </button>
          ))}
        </div>
      </div>
    </Field>
  );
}

function useStaff(isOpen: boolean) {
  const [staff, setStaff] = useState<any[]>([]);
  useEffect(() => { if (isOpen) getStaff().then((r) => (r.ok ? setStaff(r.data) : showProblem(r.message))); }, [isOpen]);
  return staff;
}

function AssigneeField({ staff, value, onChange, me }: { staff: any[]; value: string; onChange: (v: string) => void; me?: string }) {
  if (!staff.length) return null;
  return (
    <Field label="Who will follow up">
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Me</option>
        {staff.filter((s) => s.id !== me).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </Select>
    </Field>
  );
}

// ── Schedule ──
export function ScheduleFollowUpDialog({ leadId, candidate, currentUserId, ...c }: Common & { leadId: string; candidate: string; currentUserId?: string }) {
  const [when, setWhen] = useState('');
  const [purpose, setPurpose] = useState('');
  const [assignee, setAssignee] = useState('');
  const staff = useStaff(c.isOpen);
  useEffect(() => { if (c.isOpen) { setWhen(''); setPurpose(''); setAssignee(''); } }, [c.isOpen]);
  const { busy, error, exec } = useAction(c.onDone, c.onClose);
  return (
    <ActionDialog isOpen={c.isOpen} onClose={c.onClose} title={`Add follow-up: ${candidate}`}
      description="You get a reminder in notifications when it is due."
      submitLabel="Save follow-up" busy={busy} error={error} disabled={!when}
      onSubmit={() => exec(scheduleFollowUp(leadId, {
        scheduledAt: fromLocalInput(when), purpose: purpose.trim() || undefined, assignedToUserId: assignee || undefined,
      }), `Follow-up saved for ${fmtDateTime(fromLocalInput(when))}`)}>
      <WhenField label="Follow up on" required value={when} onChange={setWhen} />
      <Field label="What for" hint="For example: ask for the CV, confirm the demo time.">
        <textarea rows={2} maxLength={1000} className={textareaClass} value={purpose} onChange={(e) => setPurpose(e.target.value)} />
      </Field>
      <AssigneeField staff={staff} value={assignee} onChange={setAssignee} me={currentUserId} />
    </ActionDialog>
  );
}

// ── Complete ──
export function CompleteFollowUpDialog({ followUp, ...c }: Common & { followUp: any }) {
  const [outcome, setOutcome] = useState('');
  const [another, setAnother] = useState(false);
  const [next, setNext] = useState('');
  const [nextPurpose, setNextPurpose] = useState('');
  useEffect(() => { if (c.isOpen) { setOutcome(''); setAnother(false); setNext(''); setNextPurpose(''); } }, [c.isOpen]);
  const { busy, error, exec } = useAction(c.onDone, c.onClose);
  return (
    <ActionDialog isOpen={c.isOpen} onClose={c.onClose} title={`Complete follow-up: ${followUp.candidateName ?? 'candidate'}`}
      description={followUp.purpose ? `Planned: ${followUp.purpose}` : undefined}
      submitLabel={another ? 'Complete and schedule next' : 'Complete follow-up'} busy={busy} error={error}
      disabled={outcome.trim().length < 2 || (another && !next)}
      onSubmit={() => exec(completeFollowUp(followUp.id, {
        outcome: outcome.trim(),
        nextFollowUpAt: another && next ? fromLocalInput(next) : undefined,
        nextPurpose: another ? nextPurpose.trim() || undefined : undefined,
      }), (r) => (r.nextFollowUp ? `Done. Next follow-up on ${fmtDateTime(r.nextFollowUp.scheduledAt)}` : 'Follow-up completed'))}>
      <Field label="What happened" required>
        <textarea rows={3} maxLength={2000} className={textareaClass} value={outcome} onChange={(e) => setOutcome(e.target.value)} />
      </Field>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={another} onChange={(e) => setAnother(e.target.checked)} />
        Schedule the next follow-up
      </label>
      {another && (
        <>
          <WhenField label="Next follow-up on" required value={next} onChange={setNext} />
          <Field label="What for">
            <textarea rows={2} maxLength={1000} className={textareaClass} value={nextPurpose} onChange={(e) => setNextPurpose(e.target.value)} />
          </Field>
        </>
      )}
    </ActionDialog>
  );
}

// ── Reschedule ──
export function RescheduleFollowUpDialog({ followUp, currentUserId, ...c }: Common & { followUp: any; currentUserId?: string }) {
  const [when, setWhen] = useState('');
  const [reason, setReason] = useState('');
  const [assignee, setAssignee] = useState('');
  const staff = useStaff(c.isOpen);
  useEffect(() => { if (c.isOpen) { setWhen(toLocalInput(followUp.scheduledAt)); setReason(''); setAssignee(followUp.assignedToUserId ?? ''); } }, [c.isOpen, followUp]);
  const { busy, error, exec } = useAction(c.onDone, c.onClose);
  return (
    <ActionDialog isOpen={c.isOpen} onClose={c.onClose} title={`Reschedule follow-up: ${followUp.candidateName ?? 'candidate'}`}
      description={`Now ${fmtDateTime(followUp.scheduledAt)}. The earlier time and your reason are kept.`}
      submitLabel="Reschedule" busy={busy} error={error} disabled={!when || reason.trim().length < 3}
      onSubmit={() => exec(rescheduleFollowUp(followUp.id, {
        scheduledAt: fromLocalInput(when), reason: reason.trim(), assignedToUserId: assignee || undefined,
      }), `Follow-up moved to ${fmtDateTime(fromLocalInput(when))}`)}>
      <WhenField label="New time" required value={when} onChange={setWhen} />
      <Field label="Reason" required><textarea rows={2} maxLength={1000} className={textareaClass} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      {staff.length > 0 && (
        <Field label="Who will follow up">
          <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            {!staff.some((s) => s.id === followUp.assignedToUserId) && <option value={followUp.assignedToUserId}>{personName(followUp.assignedTo) || 'Current person'}</option>}
            {staff.map((s) => <option key={s.id} value={s.id}>{s.id === currentUserId ? `${s.name} (me)` : s.name}</option>)}
          </Select>
        </Field>
      )}
    </ActionDialog>
  );
}

// ── Cancel ──
export function CancelFollowUpDialog({ followUp, ...c }: Common & { followUp: any }) {
  const [reason, setReason] = useState('');
  useEffect(() => { if (c.isOpen) setReason(''); }, [c.isOpen]);
  const { busy, error, exec } = useAction(c.onDone, c.onClose);
  return (
    <ActionDialog isOpen={c.isOpen} onClose={c.onClose} title={`Cancel follow-up: ${followUp.candidateName ?? 'candidate'}`}
      description="Use this when the follow-up is no longer needed. The reason is kept."
      submitLabel="Cancel follow-up" danger busy={busy} error={error} disabled={reason.trim().length < 3}
      onSubmit={() => exec(cancelFollowUp(followUp.id, reason.trim()), 'Follow-up cancelled')}>
      <Field label="Reason" required><textarea rows={2} maxLength={1000} className={textareaClass} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </ActionDialog>
  );
}

export type FollowUpAction = 'complete' | 'reschedule' | 'cancel';

/** One follow-up row, used on the Follow-ups page and the candidate profile. */
export function FollowUpItem({ f, showCandidate, canAct, onAction }: {
  f: any; showCandidate?: boolean; canAct: boolean; onAction: (kind: FollowUpAction, f: any) => void;
}) {
  const due = followUpDue(f);
  const open = f.status === 'SCHEDULED';
  const tag = DUE_LABEL[due];
  return (
    <li className={cn('p-4 text-sm flex flex-col sm:flex-row sm:items-start justify-between gap-3', due === 'OVERDUE' && 'bg-red-50/40')}>
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <CalendarClock className="w-4 h-4 text-slate-400" aria-hidden />
          <span className="font-medium text-slate-900">{fmtDateTime(f.scheduledAt)}</span>
          <Badge variant={tag.variant}>{tag.label}</Badge>
          {showCandidate && f.tutorLead && (
            <Link href={`/tutor-hr/hiring/candidates/${f.tutorLead.id}`} className="font-semibold text-brand-700 hover:underline">
              {f.candidateName ?? f.tutorLead.businessId}
            </Link>
          )}
          {showCandidate && f.tutorLead?.phone && <span className="text-slate-500">{f.tutorLead.phone}</span>}
        </div>
        {f.purpose && <p className="text-slate-700">{f.purpose}</p>}
        {!open && f.outcome && (
          <p className="text-slate-700"><span className="text-slate-500">{f.status === 'CANCELLED' ? 'Cancelled: ' : 'Outcome: '}</span>{f.outcome}</p>
        )}
        <p className="text-xs text-slate-500">
          {open ? `For ${personName(f.assignedTo) || 'staff'}` : `${f.status === 'CANCELLED' ? 'Cancelled' : 'Done'} by ${personName(f.completedBy) || 'staff'}${f.completedAt ? ` on ${fmtDateTime(f.completedAt)}` : ''}`}
          {f.createdBy && ` · added by ${personName(f.createdBy)}`}
        </p>
        {f.history?.length > 0 && (
          <details className="text-xs text-slate-600">
            <summary className="cursor-pointer">Rescheduled {f.history.length} time{f.history.length === 1 ? '' : 's'}</summary>
            <ul className="mt-1 space-y-0.5">
              {f.history.map((h: any) => (
                <li key={h.id}>{fmtDateTime(h.previousScheduledAt)} to {fmtDateTime(h.newScheduledAt)} by {personName(h.changedBy)}: {h.reason}</li>
              ))}
            </ul>
          </details>
        )}
      </div>
      {open && canAct && (
        <div className="flex flex-wrap gap-2 sm:justify-end shrink-0">
          <Button size="sm" onClick={() => onAction('complete', f)}>Complete</Button>
          <Button size="sm" variant="outline" onClick={() => onAction('reschedule', f)}>Reschedule</Button>
          <Button size="sm" variant="outline" className="text-red-700 hover:bg-red-50" onClick={() => onAction('cancel', f)}>Cancel</Button>
        </div>
      )}
    </li>
  );
}

/** The three dialogs for an existing follow-up, driven by one state value. */
export function FollowUpActionDialogs({ active, currentUserId, onClose, onDone }: {
  active: { kind: FollowUpAction; f: any } | null; currentUserId?: string; onClose: () => void; onDone: (msg?: string) => void;
}) {
  if (!active) return null;
  const common = { isOpen: true, onClose, onDone };
  if (active.kind === 'complete') return <CompleteFollowUpDialog followUp={active.f} {...common} />;
  if (active.kind === 'reschedule') return <RescheduleFollowUpDialog followUp={active.f} currentUserId={currentUserId} {...common} />;
  return <CancelFollowUpDialog followUp={active.f} {...common} />;
}
