'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { formatMoney } from '@/lib/finance/format';
import type { ExpenseDetail } from '@/lib/finance/expenses';
import type { FinanceAccount } from '@/lib/finance/types';

import {
  approveExpenseAction,
  cancelExpenseAction,
  payExpenseAction,
  reverseExpensePaymentAction,
  reviewExpenseAction,
  updateExpenseAction,
} from '../actions';
import { ProofInput } from './ProofInput';
import { Field, FormError, inputClass, normaliseAmount, todayISO } from './FormBits';
import { PAYMENT_METHODS } from '@/lib/finance/payment-methods';
import { randomId } from '@/lib/random-id';

const METHODS: readonly string[] = PAYMENT_METHODS;

export interface ExpenseCan {
  verify: boolean;
  approve: boolean;
  pay: boolean;
  cancel: boolean;
  edit: boolean;
}

type Dialog = 'pay' | 'return' | 'reject' | 'cancel' | 'edit' | null;

function useAction(onDone: () => void) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true);
    setError(null);
    const result = await fn();
    setBusy(false);
    if (!result.ok) return setError(result.error ?? 'Something went wrong. Try again.');
    onDone();
    router.refresh();
  };
  return { busy, error, setError, run };
}

export function ExpenseActions({ expense, accounts, can }: { expense: ExpenseDetail; accounts: FinanceAccount[]; can: ExpenseCan }) {
  const [dialog, setDialog] = React.useState<Dialog>(null);
  const close = () => setDialog(null);
  const approve = useAction(() => undefined);

  const pending = expense.verification === 'PENDING_VERIFICATION';
  const verified = expense.verification === 'VERIFIED' && !expense.cancelledAt;
  const editable = can.edit && (pending || expense.verification === 'RETURNED') && !expense.sourceReference;
  const canPay = can.pay && verified && !expense.requiresApproval && Number(expense.remaining) > 0;
  const verifyNow = useAction(() => undefined);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {can.verify && pending && (
          <>
            <Button isLoading={verifyNow.busy} onClick={() => verifyNow.run(() => reviewExpenseAction(expense.id, 'verify'))}>Verify</Button>
            <Button variant="outline" onClick={() => setDialog('return')}>Send back</Button>
            <Button variant="ghost" onClick={() => setDialog('reject')}>Reject</Button>
          </>
        )}
        {can.approve && verified && expense.requiresApproval && (
          <Button isLoading={approve.busy} onClick={() => approve.run(() => approveExpenseAction(expense.id))}>Approve</Button>
        )}
        {canPay && <Button onClick={() => setDialog('pay')}>{Number(expense.amountPaid) > 0 ? 'Pay the rest' : 'Pay'}</Button>}
        {editable && <Button variant="outline" onClick={() => setDialog('edit')}>Edit</Button>}
        {can.cancel && verified && Number(expense.amountPaid) === 0 && <Button variant="ghost" onClick={() => setDialog('cancel')}>Cancel expense</Button>}
      </div>
      {(verifyNow.error || approve.error) && <FormError message={verifyNow.error ?? approve.error} />}

      {dialog === 'pay' && <PayDialog expense={expense} accounts={accounts.filter((a) => a.currency === expense.currency)} onClose={close} />}
      {dialog === 'edit' && <EditDialog expense={expense} onClose={close} />}
      {(dialog === 'return' || dialog === 'reject') && (
        <NoteDialog
          title={dialog === 'return' ? 'Send back for changes' : 'Reject this expense'}
          description={dialog === 'return' ? 'The person who recorded it can fix it and send it again.' : 'A rejected expense is closed and cannot be paid.'}
          label={dialog === 'return' ? 'What should change?' : 'Why is it rejected?'}
          confirm={dialog === 'return' ? 'Send back' : 'Reject expense'}
          danger={dialog === 'reject'}
          onClose={close}
          onConfirm={(note) => reviewExpenseAction(expense.id, dialog === 'return' ? 'return' : 'reject', note)}
        />
      )}
      {dialog === 'cancel' && (
        <NoteDialog
          title="Cancel this expense"
          description="A cancelled expense can no longer be paid. It stays on record with your reason."
          label="Reason"
          confirm="Cancel expense"
          danger
          onClose={close}
          onConfirm={(reason) => cancelExpenseAction(expense.id, reason)}
        />
      )}
    </div>
  );
}

export function ReversePaymentButton({ expenseId, paymentId, label }: { expenseId: string; paymentId: string; label: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Reverse</Button>
      {open && (
        <NoteDialog
          title={`Reverse ${label}`}
          description="This puts the money back in the account and makes the expense unpaid again."
          label="Reason"
          confirm="Reverse payment"
          danger
          onClose={() => setOpen(false)}
          onConfirm={(reason) => reverseExpensePaymentAction(expenseId, paymentId, reason)}
        />
      )}
    </>
  );
}

function NoteDialog({
  title,
  description,
  label,
  confirm,
  danger,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  label: string;
  confirm: string;
  danger?: boolean;
  onClose: () => void;
  onConfirm: (note: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [note, setNote] = React.useState('');
  const { busy, error, setError, run } = useAction(onClose);
  return (
    <Modal isOpen onClose={onClose}>
      <form
        className="space-y-4 p-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (!note.trim()) return setError('Add a short reason');
          void run(() => onConfirm(note.trim()));
        }}
      >
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </div>
        <Field label={label}>
          <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
        </Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Back</Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} isLoading={busy}>{confirm}</Button>
        </div>
      </form>
    </Modal>
  );
}

function PayDialog({ expense, accounts, onClose }: { expense: ExpenseDetail; accounts: FinanceAccount[]; onClose: () => void }) {
  const [accountId, setAccountId] = React.useState(accounts[0]?.id ?? '');
  const [amount, setAmount] = React.useState(expense.remaining);
  const [date, setDate] = React.useState(todayISO());
  const [method, setMethod] = React.useState(METHODS[0]);
  const [reference, setReference] = React.useState('');
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const { busy, error, run } = useAction(onClose);
  // One key per opened dialog: a double click or a retry can never pay twice.
  const key = React.useRef(randomId());
  const chosen = accounts.find((a) => a.id === accountId);

  return (
    <Modal isOpen onClose={onClose}>
      <form
        className="space-y-4 p-1"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const errors: Record<string, string> = {};
          const normalised = normaliseAmount(amount);
          if (!accountId) errors.account = `Add a ${expense.currency} account first`;
          if (!normalised) errors.amount = 'Enter an amount like 850.00';
          else if (Number(normalised) > Number(expense.remaining)) errors.amount = `Only ${formatMoney(expense.remaining, expense.currency)} is still unpaid`;
          setFieldErrors(errors);
          if (Object.keys(errors).length > 0 || !normalised) return;
          void run(() => payExpenseAction(expense.id, { accountId, amount: normalised, paidAt: date, method, reference: reference.trim() || undefined, idempotencyKey: key.current }));
        }}
      >
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Pay {expense.businessId}</h2>
          <p className="mt-1 text-sm text-slate-500">
            {expense.payeeName ? `${expense.payeeName} · ` : ''}still unpaid {formatMoney(expense.remaining, expense.currency)}. You can pay part now and the rest later.
          </p>
        </div>
        <Field label="Pay from" error={fieldErrors.account} hint={chosen ? `Balance ${formatMoney(chosen.balance, chosen.currency)}` : undefined}>
          <select className={inputClass} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.length === 0 && <option value="">No {expense.currency} accounts</option>}
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label={`Amount (${expense.currency})`} error={fieldErrors.amount}>
            <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </Field>
          <Field label="Paid on">
            <input type="date" className={inputClass} value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <Field label="How was it paid?">
          <select className={inputClass} value={method} onChange={(e) => setMethod(e.target.value)}>
            {METHODS.map((m) => <option key={m}>{m}</option>)}
          </select>
        </Field>
        <Field label="Reference" hint="Optional. The bank transfer or cheque number.">
          <input className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={busy} blockedReason={accounts.length === 0 && `Add a ${expense.currency} account first.`}>Record payment</Button>
        </div>
      </form>
    </Modal>
  );
}

function EditDialog({ expense, onClose }: { expense: ExpenseDetail; onClose: () => void }) {
  const [description, setDescription] = React.useState(expense.description);
  const [payee, setPayee] = React.useState(expense.payeeName ?? '');
  const [amount, setAmount] = React.useState(Number(expense.amount).toFixed(2));
  const [proof, setProof] = React.useState(expense.evidenceUrl ?? '');
  const { busy, error, setError, run } = useAction(onClose);
  return (
    <Modal isOpen onClose={onClose}>
      <form
        className="space-y-4 p-1"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const normalised = normaliseAmount(amount);
          if (!description.trim()) return setError('Say what it was for');
          if (!normalised) return setError('Enter an amount like 850.00');
          void run(() => updateExpenseAction(expense.id, { description: description.trim(), payeeName: payee, amount: normalised, evidenceUrl: proof }));
        }}
      >
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Edit {expense.businessId}</h2>
          <p className="mt-1 text-sm text-slate-500">It goes back to Finance to be checked again.</p>
        </div>
        <Field label="What was it for?">
          <input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} autoFocus />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Who is to be paid?">
            <input className={inputClass} value={payee} onChange={(e) => setPayee(e.target.value)} />
          </Field>
          <Field label={`Amount (${expense.currency})`}>
            <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
        </div>
        <Field label="Link to the invoice or receipt">
          <ProofInput value={proof} onChange={setProof} />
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
