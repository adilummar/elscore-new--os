'use client';

import * as React from 'react';

import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import type { ActionResult } from '@/lib/api/action-result';
import type { TeamPerson } from '@/lib/employees/performance-team';
import { aed, isMonth, monthLabel, targetText, type SalesReport } from '@/lib/reports/sales-report';

import {
  createPerformanceCycleAction,
  createPerformanceGoalAction,
  createPerformancePipAction,
  createPerformanceReviewAction,
  getPerformancePeopleAction,
  getSalesNumbersAction,
  transitionPerformancePipStatusAction,
  updatePerformanceGoalAction,
  updatePipObjectiveStatusAction,
} from '../actions';

const today = () => new Date().toLocaleDateString('en-CA');
const words = (code: string) => code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, ' ');

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block text-sm font-medium text-slate-700">{label}<div className="mt-1">{children}</div></label>;
}

const Area = (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea rows={2} {...props} className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500" />
);

type Values = Record<string, string>;

/** One form in a dialog. An error stays inside it, next to what was typed. */
function FormDialog({ title, submit, onClose, onDone, send, children }: {
  title: string; submit: string; onClose: () => void; onDone: () => void; send: (values: Values) => Promise<ActionResult<unknown>>; children: React.ReactNode;
}) {
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const values = Object.fromEntries([...new FormData(e.currentTarget)].map(([k, v]) => [k, String(v).trim()]));
    setSaving(true);
    setError(null);
    try {
      const result = await send(values);
      if (result.ok) return onDone();
      setError(result.message);
    } catch {
      setError('This was not saved. Check your connection and try again.');
    }
    setSaving(false);
  };

  return (
    <Modal isOpen onClose={onClose} size="lg">
      <h2 className="mb-4 pr-10 text-lg font-bold text-slate-900">{title}</h2>
      <form onSubmit={onSubmit} className="space-y-4 px-0.5 pb-0.5">
        {children}
        {error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? 'Saving...' : submit}</Button>
        </div>
      </form>
    </Modal>
  );
}

function PersonField() {
  const [people, setPeople] = React.useState<TeamPerson[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    let open = true;
    getPerformancePeopleAction().then((p) => open && setPeople(p), () => open && setFailed(true));
    return () => { open = false; };
  }, []);
  return (
    <Field label="Person">
      <Select name="employeeId" required defaultValue="" key={people ? 'ready' : 'loading'} disabled={!people?.length}>
        <option value="" disabled>{failed ? 'The list did not load' : !people ? 'Loading...' : people.length ? 'Choose a person' : 'Nobody in your team'}</option>
        {people?.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName}{p.jobTitle ? `, ${p.jobTitle}` : ''}</option>)}
      </Select>
    </Field>
  );
}

const MonthField = ({ name, label }: { name: string; label: string }) => <Field label={label}><Input type="month" name={name} required defaultValue={today().slice(0, 7)} /></Field>;
const ReviewTypes = () => <>{['MONTHLY', 'QUARTERLY', 'ANNUAL', 'PROBATIONARY'].map((t) => <option key={t} value={t}>{words(t)}</option>)}</>;

type DialogProps = { onClose: () => void; onDone: (message: string) => void };

export function NewReviewDialog({ onClose, onDone, cycles }: DialogProps & { cycles: Array<{ id: string; name: string; status?: string }> }) {
  return (
    <FormDialog title="New review" submit="Start review" onClose={onClose} onDone={() => onDone('Review started.')}
      send={({ cycleId, ...v }) => createPerformanceReviewAction({ ...v, ...(cycleId ? { cycleId } : {}) })}>
      <PersonField />
      <div className="grid gap-4 sm:grid-cols-2">
        <MonthField name="period" label="Month" />
        <Field label="Type"><Select name="reviewType" defaultValue="MONTHLY"><ReviewTypes /></Select></Field>
      </div>
      {cycles.length > 0 && (
        <Field label="Review cycle (optional)">
          <Select name="cycleId" defaultValue=""><option value="">None</option>{cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        </Field>
      )}
    </FormDialog>
  );
}

export function NewGoalDialog({ onClose, onDone }: DialogProps) {
  return (
    <FormDialog title="New goal" submit="Add goal" onClose={onClose} onDone={() => onDone('Goal added.')}
      send={(v) => createPerformanceGoalAction({ ...v, weight: Number(v.weight || 0) })}>
      <PersonField />
      <Field label="Goal"><Input name="title" required placeholder="Call every new lead the same day" /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Target"><Input name="target" required placeholder="20 enrolments" /></Field>
        <MonthField name="measurementPeriod" label="Month" />
        <Field label="Category">
          <Select name="category" defaultValue="GENERAL">{['GENERAL', 'SALES', 'RECRUITMENT', 'OPERATIONS', 'QUALITY', 'DEVELOPMENT'].map((c) => <option key={c} value={c}>{words(c)}</option>)}</Select>
        </Field>
        <Field label="Weight (%)"><Input name="weight" type="number" min={0} max={100} step={1} defaultValue={0} /></Field>
      </div>
    </FormDialog>
  );
}

export function UpdateGoalDialog({ goal, onClose, onDone }: DialogProps & { goal: any }) {
  return (
    <FormDialog title={goal.title} submit="Save" onClose={onClose} onDone={() => onDone('Goal updated.')} send={(v) => updatePerformanceGoalAction(goal.id, v)}>
      <p className="text-sm text-slate-600">{goal.employee?.firstName} {goal.employee?.lastName}, target: {goal.target}</p>
      <Field label="Result so far"><Input name="actualResult" defaultValue={goal.actualResult ?? ''} /></Field>
      <Field label="Status">
        <Select name="status" defaultValue={goal.status}>{['NOT_STARTED', 'ON_TRACK', 'AT_RISK', 'ACHIEVED', 'NOT_ACHIEVED'].map((s) => <option key={s} value={s}>{words(s)}</option>)}</Select>
      </Field>
    </FormDialog>
  );
}

export function NewPipDialog({ onClose, onDone }: DialogProps) {
  return (
    <FormDialog title="New improvement plan" submit="Start plan" onClose={onClose} onDone={() => onDone('Improvement plan started.')}
      send={({ objectiveTitle, successCriteria, ...v }) => createPerformancePipAction({ ...v, objectives: [{ title: objectiveTitle, successCriteria, targetDate: v.targetCompletionDate }] })}>
      <PersonField />
      <Field label="Why is a plan needed?"><Area name="reason" required /></Field>
      <Field label="What is falling short?"><Area name="performanceGap" required /></Field>
      <Field label="What is expected?"><Area name="expectedStandard" required /></Field>
      <Field label="How will you support them?"><Area name="supportProvided" required /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Starts"><Input type="date" name="startDate" required defaultValue={today()} /></Field>
        <Field label="Ends"><Input type="date" name="targetCompletionDate" required min={today()} /></Field>
        <Field label="Objective"><Input name="objectiveTitle" required /></Field>
        <Field label="It is met when"><Input name="successCriteria" required /></Field>
      </div>
    </FormDialog>
  );
}

const CLOSING = ['IMPROVEMENT_ACHIEVED', 'NOT_ACHIEVED', 'CLOSED'];

export function PipDialog({ pip, canManage, onClose, onDone }: DialogProps & { pip: any; canManage: boolean }) {
  const [status, setStatus] = React.useState<string>(pip.status);
  const open = !CLOSING.includes(pip.status);
  const details: Array<[string, string]> = [['Why', pip.reason], ['Falling short', pip.performanceGap], ['Expected', pip.expectedStandard], ['Support', pip.supportProvided]];
  const body = (
    <>
      <p className="text-sm text-slate-600">{pip.employee?.firstName} {pip.employee?.lastName}, {pip.startDate} to {pip.targetCompletionDate}</p>
      <dl className="space-y-2 text-sm">{details.map(([k, v]) => <div key={k}><dt className="font-medium text-slate-700">{k}</dt><dd className="whitespace-pre-wrap text-slate-900">{v}</dd></div>)}</dl>
    </>
  );
  if (!canManage || !open) {
    return (
      <Modal isOpen onClose={onClose} size="lg">
        <h2 className="mb-4 pr-10 text-lg font-bold text-slate-900">Improvement plan {pip.pipCode}</h2>
        <div className="space-y-4">
          {body}
          <ul className="space-y-1 text-sm">{pip.objectives?.map((o: any) => <li key={o.id}>{o.title}: <strong>{words(o.status)}</strong></li>)}</ul>
          <p className="text-sm">Status: <strong>{words(pip.status)}</strong>{pip.closureReason ? `. ${pip.closureReason}` : ''}</p>
        </div>
      </Modal>
    );
  }
  return (
    <FormDialog title={`Improvement plan ${pip.pipCode}`} submit="Save" onClose={onClose} onDone={() => onDone('Improvement plan updated.')}
      send={async (v) => {
        for (const o of pip.objectives ?? []) {
          const next = v[`objective-${o.id}`];
          if (next && next !== o.status) {
            const saved = await updatePipObjectiveStatusAction(pip.id, o.id, next);
            if (!saved.ok) return saved;
          }
        }
        if (v.status === pip.status) return { ok: true, data: null };
        return transitionPerformancePipStatusAction(pip.id, { status: v.status, ...(v.closureReason ? { closureReason: v.closureReason } : {}) });
      }}>
      {body}
      {pip.objectives?.map((o: any) => (
        <Field key={o.id} label={`${o.title} (met when: ${o.successCriteria})`}>
          <Select name={`objective-${o.id}`} defaultValue={o.status}>{['PENDING', 'IN_PROGRESS', 'MET', 'UNMET'].map((s) => <option key={s} value={s}>{s === 'UNMET' ? 'Not met' : words(s)}</option>)}</Select>
        </Field>
      ))}
      <Field label="Plan status">
        <Select name="status" value={status} onChange={(e) => setStatus(e.target.value)}>
          {[...new Set([pip.status, 'ACTIVE', 'MONITORING', 'EXTENDED', ...CLOSING])].map((s) => <option key={s} value={s}>{words(s)}</option>)}
        </Select>
      </Field>
      {CLOSING.includes(status) && <Field label="Why is it ending?"><Area name="closureReason" required /></Field>}
    </FormDialog>
  );
}

export function NewCycleDialog({ onClose, onDone }: DialogProps) {
  return (
    <FormDialog title="New review cycle" submit="Create cycle" onClose={onClose} onDone={() => onDone('Review cycle created.')} send={(v) => createPerformanceCycleAction(v)}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name"><Input name="name" required /></Field>
        <Field label="Type"><Select name="reviewType" defaultValue="MONTHLY"><ReviewTypes /></Select></Field>
        <Field label="Starts"><Input type="date" name="startDate" required /></Field>
        <Field label="Ends"><Input type="date" name="endDate" required /></Field>
        <Field label="Reviews due by"><Input type="date" name="dueDate" required /></Field>
      </div>
    </FormDialog>
  );
}

/** What the person did in Sales that month, so the rating rests on figures. Shows nothing for people outside Sales. */
export function SalesNumbers({ userId, period }: { userId?: string | null; period?: string }) {
  const [row, setRow] = React.useState<SalesReport['rows'][number] | null>(null);
  React.useEffect(() => {
    let open = true;
    setRow(null);
    if (userId && isMonth(period)) getSalesNumbersAction(period, userId).then((r) => open && setRow(r), () => undefined);
    return () => { open = false; };
  }, [userId, period]);
  if (!row || !period) return null;
  const t = targetText(row);
  const items: Array<[string, string | number]> = [
    ['Collected', aed(row.collected)], ['Target', row.target ? `${t.target} (${t.reached})` : t.target], ['Enrolled', row.enrolled],
    ['New leads', row.leads], ['Demos done', row.demosDone], ['Follow-ups overdue now', row.overdue],
  ];
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className="text-sm font-semibold text-slate-900">Sales figures, {monthLabel(period)}</p>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        {items.map(([k, v]) => <div key={k}><dt className="text-xs text-slate-600">{k}</dt><dd className="text-sm font-semibold tabular-nums text-slate-900">{v}</dd></div>)}
      </dl>
    </div>
  );
}
