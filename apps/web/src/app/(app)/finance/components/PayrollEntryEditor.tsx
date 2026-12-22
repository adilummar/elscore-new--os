'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { formatMoney } from '@/lib/finance/format';
import type { PayrollEntryRow } from '@/lib/finance/payroll';

import { addPayrollItemAction, removePayrollItemAction, setRecoveryAction } from '../actions';
import { Field, FormError, inputClass, normaliseAmount } from './FormBits';

/** The one-off items and advance recovery on one employee's line, editable while the run is open. */
export function PayrollEntryEditor({ runId, entry, editable }: { runId: string; entry: PayrollEntryRow; editable: boolean }) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<'add' | 'recovery' | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function remove(id: string) {
    setError(null);
    const result = await removePayrollItemAction(runId, id);
    if (!result.ok) return setError(result.error);
    router.refresh();
  }

  return (
    <div className="space-y-2 bg-slate-50 px-4 py-3 text-sm">
      {entry.items.length > 0 && (
        <ul className="space-y-1">
          {entry.items.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-3">
              <span className="text-slate-700">
                {i.kind === 'ADDITION' ? '+' : '−'} {i.label}
                {i.approval === 'WAITING' && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Waiting for Department Head</span>}
                {i.approval === 'APPROVED' && <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">Approved by Department Head</span>}
              </span>
              <span className="flex items-center gap-2">
                <span className="font-medium text-slate-900">{formatMoney(i.amount, entry.currency)}</span>
                {editable && (
                  <button type="button" aria-label={`Remove ${i.label}`} onClick={() => remove(i.id)} className="text-slate-400 hover:text-red-600">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {entry.attendance && (
        <p className="text-xs text-slate-600">
          Attendance this month: {entry.attendance.presentDays} of {entry.attendance.workingDays} working days present
          {entry.attendance.lateDays > 0 && ` (${entry.attendance.lateDays} late)`}
          {entry.attendance.leaveDays > 0 && ` · ${entry.attendance.leaveDays} on leave${entry.attendance.unpaidLeaveDays > 0 ? `, ${entry.attendance.unpaidLeaveDays} unpaid` : ''}`}
          {entry.attendance.absentDays > 0 && ` · ${entry.attendance.absentDays} absent`}
          {entry.attendance.unmarkedDays > 0 && ` · ${entry.attendance.unmarkedDays} not marked yet`}
          . Shown for checking only: it does not change the pay. Add a deduction if one applies.
        </p>
      )}
      {Number(entry.advanceOpen) > 0 && (
        <p className="text-slate-600">
          Open salary advance {formatMoney(entry.advanceOpen, entry.currency)}; taking back {formatMoney(entry.advanceRecovery, entry.currency)} this month.
        </p>
      )}
      <FormError message={error} />
      {editable && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setDialog('add')}>Add incentive or deduction</Button>
          {Number(entry.advanceOpen) > 0 && <Button size="sm" variant="outline" onClick={() => setDialog('recovery')}>Change advance recovery</Button>}
        </div>
      )}
      {dialog === 'add' && <AddItemDialog runId={runId} entry={entry} onClose={() => setDialog(null)} />}
      {dialog === 'recovery' && <RecoveryDialog runId={runId} entry={entry} onClose={() => setDialog(null)} />}
    </div>
  );
}

function AddItemDialog({ runId, entry, onClose }: { runId: string; entry: PayrollEntryRow; onClose: () => void }) {
  const router = useRouter();
  const [kind, setKind] = React.useState<'ADDITION' | 'DEDUCTION'>('ADDITION');
  const [label, setLabel] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  return (
    <Modal isOpen onClose={onClose}>
      <form
        className="space-y-4 p-1"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          const normalised = normaliseAmount(amount);
          if (!label.trim()) return setError('Say what it is for');
          if (!normalised) return setError('Enter an amount like 300.00');
          setBusy(true);
          setError(null);
          const result = await addPayrollItemAction(runId, entry.id, { kind, label: label.trim(), amount: normalised });
          setBusy(false);
          if (!result.ok) return setError(result.error);
          onClose();
          router.refresh();
        }}
      >
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{entry.employeeName}</h2>
          <p className="mt-1 text-sm text-slate-500">A one-off amount for this month only. Use it for verified incentives, overtime or a deduction.</p>
        </div>
        <Field label="Type">
          <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="ADDITION">Addition (adds to pay)</option>
            <option value="DEDUCTION">Deduction (takes from pay)</option>
          </select>
        </Field>
        <Field label="What is it for?">
          <input className={inputClass} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Sales incentive for November" autoFocus />
        </Field>
        <Field label={`Amount (${entry.currency})`}>
          <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        </Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={busy}>Add</Button>
        </div>
      </form>
    </Modal>
  );
}

function RecoveryDialog({ runId, entry, onClose }: { runId: string; entry: PayrollEntryRow; onClose: () => void }) {
  const router = useRouter();
  const [amount, setAmount] = React.useState(entry.advanceRecovery);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  return (
    <Modal isOpen onClose={onClose}>
      <form
        className="space-y-4 p-1"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          const normalised = normaliseAmount(amount, { allowZero: true });
          if (!normalised) return setError('Enter an amount like 500.00');
          setBusy(true);
          setError(null);
          const result = await setRecoveryAction(runId, entry.id, normalised);
          setBusy(false);
          if (!result.ok) return setError(result.error);
          onClose();
          router.refresh();
        }}
      >
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Advance recovery for {entry.employeeName}</h2>
          <p className="mt-1 text-sm text-slate-500">
            {formatMoney(entry.advanceOpen, entry.currency)} of advance is still open. Anything not taken back this month is carried to the next payroll.
          </p>
        </div>
        <Field label={`Take back this month (${entry.currency})`}>
          <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
        </Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={busy}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
