'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { formatMoney } from '@/lib/finance/format';
import type { AdvanceRow, PayrollEmployee } from '@/lib/finance/payroll';
import type { FinanceAccount } from '@/lib/finance/types';

import { decideAdvanceAction, payAdvanceAction, requestAdvanceAction, setSalaryTermsAction } from '../actions';
import { Field, FormError, inputClass, normaliseAmount, todayISO } from './FormBits';
import { PAYMENT_METHODS } from '@/lib/finance/payment-methods';
import { randomId } from '@/lib/random-id';

/** HR sets the terms. A new set applies from the month chosen; the old ones stay as history. */
export function SetTermsButton({ employee }: { employee: PayrollEmployee }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [currency, setCurrency] = React.useState<'AED' | 'INR'>(employee.current?.currency ?? 'AED');
  const [base, setBase] = React.useState(employee.current ? Number(employee.current.baseSalary).toFixed(2) : '');
  const [allowances, setAllowances] = React.useState(employee.current ? Number(employee.current.allowances).toFixed(2) : '0.00');
  const [recurring, setRecurring] = React.useState(employee.current ? Number(employee.current.recurringDeductions).toFixed(2) : '0.00');
  const [from, setFrom] = React.useState(`${todayISO().slice(0, 7)}-01`);
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>{employee.current ? 'Change' : 'Set salary'}</Button>
      <Modal isOpen={open} onClose={() => setOpen(false)}>
        <form
          className="space-y-4 p-1"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            const b = normaliseAmount(base);
            const a = normaliseAmount(allowances, { allowZero: true });
            const r = normaliseAmount(recurring, { allowZero: true });
            if (!b) return setError('Enter the monthly base salary like 8000.00');
            if (!a || !r) return setError('Enter allowances and deductions as amounts, or 0');
            setBusy(true);
            setError(null);
            const result = await setSalaryTermsAction(employee.id, { currency, baseSalary: b, allowances: a, recurringDeductions: r, effectiveFrom: from, note: note.trim() || undefined });
            setBusy(false);
            if (!result.ok) return setError(result.error);
            setOpen(false);
            router.refresh();
          }}
        >
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Salary for {employee.name}</h2>
            <p className="mt-1 text-sm text-slate-500">Applies from the month you choose. Earlier months keep the terms they had.</p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Currency">
              <select className={inputClass} value={currency} onChange={(e) => setCurrency(e.target.value as typeof currency)}>
                <option value="AED">AED</option>
                <option value="INR">INR</option>
              </select>
            </Field>
            <Field label="Starts from">
              <input type="date" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="Base salary per month">
              <input className={inputClass} inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value)} autoFocus />
            </Field>
            <Field label="Allowances per month">
              <input className={inputClass} inputMode="decimal" value={allowances} onChange={(e) => setAllowances(e.target.value)} />
            </Field>
            <Field label="Regular deductions per month">
              <input className={inputClass} inputMode="decimal" value={recurring} onChange={(e) => setRecurring(e.target.value)} />
            </Field>
          </div>
          <Field label="Note" hint="Optional, for example the reason for a raise.">
            <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" isLoading={busy}>Save</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function RequestAdvanceButton({ employees }: { employees: PayrollEmployee[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [employeeId, setEmployeeId] = React.useState(employees[0]?.id ?? '');
  const [amount, setAmount] = React.useState('');
  const [currency, setCurrency] = React.useState<'AED' | 'INR'>('AED');
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  return (
    <>
      <Button onClick={() => setOpen(true)}>Request an advance</Button>
      <Modal isOpen={open} onClose={() => setOpen(false)}>
        <form
          className="space-y-4 p-1"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            const n = normaliseAmount(amount);
            if (!employeeId) return setError('Choose an employee');
            if (!n) return setError('Enter an amount like 1000.00');
            if (!reason.trim()) return setError('Say why it is needed');
            setBusy(true);
            setError(null);
            const result = await requestAdvanceAction({ employeeId, amount: n, currency, reason: reason.trim() });
            setBusy(false);
            if (!result.ok) return setError(result.error);
            setOpen(false);
            setAmount('');
            setReason('');
            router.refresh();
          }}
        >
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Request a salary advance</h2>
            <p className="mt-1 text-sm text-slate-500">Someone else approves it, then Finance pays it. It is taken back from the next payroll.</p>
          </div>
          <Field label="Employee">
            <select className={inputClass} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.businessId})</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Amount">
              <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
            </Field>
            <Field label="Currency">
              <select className={inputClass} value={currency} onChange={(e) => setCurrency(e.target.value as typeof currency)}>
                <option value="AED">AED</option>
                <option value="INR">INR</option>
              </select>
            </Field>
          </div>
          <Field label="Reason">
            <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Medical expense" />
          </Field>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" isLoading={busy}>Send request</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function AdvanceActions({
  advance,
  accounts,
  currentUserId,
  can,
}: {
  advance: AdvanceRow;
  accounts: FinanceAccount[];
  currentUserId: string;
  can: { approve: boolean; pay: boolean };
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<'approve' | 'reject' | null>(null);
  const [payOpen, setPayOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function decide(approve: boolean) {
    setBusy(approve ? 'approve' : 'reject');
    setError(null);
    const result = await decideAdvanceAction(advance.id, approve);
    setBusy(null);
    if (!result.ok) return setError(result.error);
    router.refresh();
  }

  const mine = advance.requestedBy === currentUserId;
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-2">
        {advance.status === 'REQUESTED' && can.approve && !mine && (
          <>
            <Button size="sm" isLoading={busy === 'approve'} onClick={() => decide(true)}>Approve</Button>
            <Button size="sm" variant="ghost" isLoading={busy === 'reject'} onClick={() => decide(false)}>Reject</Button>
          </>
        )}
        {advance.status === 'APPROVED' && can.pay && <Button size="sm" onClick={() => setPayOpen(true)}>Pay</Button>}
      </div>
      {advance.status === 'REQUESTED' && can.approve && mine && <p className="text-xs text-slate-500">You asked for this, so someone else decides.</p>}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      {payOpen && <PayAdvanceDialog advance={advance} accounts={accounts.filter((a) => a.currency === advance.currency)} onClose={() => setPayOpen(false)} />}
    </div>
  );
}

const ADVANCE_METHODS: readonly string[] = PAYMENT_METHODS;

function PayAdvanceDialog({ advance, accounts, onClose }: { advance: AdvanceRow; accounts: FinanceAccount[]; onClose: () => void }) {
  const router = useRouter();
  const [accountId, setAccountId] = React.useState(accounts[0]?.id ?? '');
  const [date, setDate] = React.useState(todayISO());
  const [method, setMethod] = React.useState('Bank transfer');
  const [reference, setReference] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const key = React.useRef(randomId());
  return (
    <Modal isOpen onClose={onClose}>
      <form
        className="space-y-4 p-1"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!accountId) return setError(`Add a ${advance.currency} account first`);
          setBusy(true);
          setError(null);
          const result = await payAdvanceAction(advance.id, { accountId, paidAt: date, method, reference: reference.trim() || undefined, idempotencyKey: key.current });
          setBusy(false);
          if (!result.ok) return setError(result.error);
          onClose();
          router.refresh();
        }}
      >
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Pay {advance.businessId}</h2>
          <p className="mt-1 text-sm text-slate-500">{formatMoney(advance.amount, advance.currency)} to {advance.employeeName}. This is not a salary expense; it is taken back through payroll.</p>
        </div>
        <Field label="Pay from">
          <select className={inputClass} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.length === 0 && <option value="">No {advance.currency} accounts</option>}
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({formatMoney(a.balance, a.currency)})</option>)}
          </select>
        </Field>
        <Field label="Paid on">
          <input type="date" className={inputClass} value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Method">
            <select className={inputClass} value={method} onChange={(e) => setMethod(e.target.value)}>
              {ADVANCE_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          <Field label="Transaction reference" hint="Optional, from the bank or transfer slip">
            <input className={inputClass} value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} />
          </Field>
        </div>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={busy} blockedReason={accounts.length === 0 && `Add a ${advance.currency} account first.`}>Pay advance</Button>
        </div>
      </form>
    </Modal>
  );
}
