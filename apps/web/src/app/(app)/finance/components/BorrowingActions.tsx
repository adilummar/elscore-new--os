'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { BORROWING_WORDS, type BorrowingDirection, type BorrowingMovement, type BorrowingRow } from '@/lib/finance/borrowing';
import { formatMoney } from '@/lib/finance/format';
import { PAYMENT_METHODS } from '@/lib/finance/payment-methods';
import type { Currency, FinanceAccount } from '@/lib/finance/types';

import { createBorrowingAction, recordBorrowingRepaymentAction, reverseBorrowingMovementAction, updateBorrowingAction } from '../actions';
import { Field, FormError, inputClass, normaliseAmount, Segmented, todayISO } from './FormBits';
import { randomId } from '@/lib/random-id';

/** One key per opened form: a double click or a retry after a timeout can never record twice. */
function useFormKey(open: boolean) {
  const key = React.useRef('');
  React.useEffect(() => {
    if (open) key.current = randomId();
  }, [open]);
  return key;
}

function AccountSelect({ accounts, currency, value, onChange }: { accounts: FinanceAccount[]; currency: Currency; value: string; onChange: (v: string) => void }) {
  const usable = accounts.filter((a) => a.currency === currency && a.status === 'ACTIVE');
  return (
    <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
      {usable.length === 0 && <option value="">No {currency} accounts</option>}
      {usable.length > 0 && <option value="">Choose an account</option>}
      {usable.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name} ({formatMoney(a.balance, a.currency)})
        </option>
      ))}
    </select>
  );
}

export function NewBorrowingButton({ accounts, defaultDirection = 'BORROWED' }: { accounts: FinanceAccount[]; defaultDirection?: BorrowingDirection }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const key = useFormKey(open);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});

  const [direction, setDirection] = React.useState<BorrowingDirection>(defaultDirection);
  const [opening, setOpening] = React.useState<'NEW' | 'OPENING'>('NEW');
  const [partyName, setPartyName] = React.useState('');
  const [partyContact, setPartyContact] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [currency, setCurrency] = React.useState<Currency>('AED');
  const [startDate, setStartDate] = React.useState(todayISO());
  const [expected, setExpected] = React.useState('');
  const [accountId, setAccountId] = React.useState('');
  const [method, setMethod] = React.useState('Bank transfer');
  const [reference, setReference] = React.useState('');
  const [notes, setNotes] = React.useState('');

  React.useEffect(() => {
    if (open) setDirection(defaultDirection);
  }, [open, defaultDirection]);
  // The account has to match the currency; picking another currency clears it.
  React.useEffect(() => setAccountId(''), [currency]);

  const isOpening = opening === 'OPENING';
  const words = BORROWING_WORDS[direction];

  function reset() {
    setPartyName('');
    setPartyContact('');
    setAmount('');
    setExpected('');
    setAccountId('');
    setReference('');
    setNotes('');
    setOpening('NEW');
    setStartDate(todayISO());
    setFieldErrors({});
    setError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    const n = normaliseAmount(amount);
    if (!n) errors.amount = 'Enter an amount like 5000.00';
    if (!partyName.trim()) errors.partyName = direction === 'BORROWED' ? 'Who did the money come from?' : 'Who was the money given to?';
    if (!startDate) errors.startDate = 'Enter the date';
    if (expected && startDate && expected < startDate) errors.expected = 'This is before the start date';
    if (!isOpening && !accountId) errors.accountId = 'Choose the account the money moved through';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !n) return;

    setBusy(true);
    setError(null);
    const result = await createBorrowingAction({
      direction,
      partyName: partyName.trim(),
      partyContact: partyContact.trim() || undefined,
      amount: n,
      currency,
      startDate,
      expectedReturnDate: expected || undefined,
      openingBalance: isOpening,
      accountId: isOpening ? undefined : accountId,
      paymentMethod: isOpening ? undefined : method,
      reference: isOpening ? undefined : reference.trim() || undefined,
      notes: notes.trim() || undefined,
      idempotencyKey: key.current,
    });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setOpen(false);
    reset();
    router.push(`/finance/borrowing/${result.data.id}`);
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>Record borrowing or lending</Button>
      <Modal isOpen={open} onClose={() => setOpen(false)}>
        <form onSubmit={submit} className="space-y-5 p-1" noValidate>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Record borrowing or lending</h2>
            <p className="mt-1 text-sm text-slate-500">
              This is not income or an expense. It changes the account balance and keeps track of what has to be paid back.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <Segmented
              label="Which way"
              value={direction}
              onChange={setDirection}
              options={[
                { value: 'BORROWED', label: 'We borrowed' },
                { value: 'LENT', label: 'We lent' },
              ]}
            />
            <Segmented
              label="When"
              value={opening}
              onChange={setOpening}
              options={[
                { value: 'NEW', label: 'Money moved now' },
                { value: 'OPENING', label: 'Already owed before' },
              ]}
            />
          </div>
          {isOpening && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Opening balance: use this for money that was borrowed or lent before it was entered here. No account balance changes, because that money is already in the balances.
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={words.party} error={fieldErrors.partyName}>
              <input className={inputClass} value={partyName} maxLength={200} onChange={(e) => setPartyName(e.target.value)} placeholder="Name of the person or company" autoFocus />
            </Field>
            <Field label="Contact" hint="Optional. Phone or email.">
              <input className={inputClass} value={partyContact} maxLength={200} onChange={(e) => setPartyContact(e.target.value)} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Amount" error={fieldErrors.amount}>
              <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
            </Field>
            <Field label="Currency">
              <select className={inputClass} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
                <option value="AED">AED</option>
                <option value="INR">INR</option>
              </select>
            </Field>
            <Field label={isOpening ? 'Date it started' : 'Date'} error={fieldErrors.startDate}>
              <input type="date" className={inputClass} value={startDate} max={todayISO()} onChange={(e) => setStartDate(e.target.value)} />
            </Field>
          </div>

          {!isOpening && (
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-3">
                <Field label={direction === 'BORROWED' ? 'Account the money came into' : 'Account the money went out of'} error={fieldErrors.accountId}>
                  <AccountSelect accounts={accounts} currency={currency} value={accountId} onChange={setAccountId} />
                </Field>
              </div>
              <Field label="Method">
                <select className={inputClass} value={method} onChange={(e) => setMethod(e.target.value)}>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </Field>
              <div className="sm:col-span-2">
                <Field label="Transaction reference" hint="Optional, from the bank or transfer slip">
                  <input className={inputClass} value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} />
                </Field>
              </div>
            </div>
          )}

          <Field label="Expected return date" hint="Optional. Shows it as overdue after this date." error={fieldErrors.expected}>
            <input type="date" className={inputClass} value={expected} min={startDate || undefined} onChange={(e) => setExpected(e.target.value)} />
          </Field>

          <Field label="Notes" hint="Optional. What was agreed, why it was needed.">
            <textarea className={`${inputClass} h-20 py-2`} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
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

export function RecordRepaymentButton({ borrowing, accounts }: { borrowing: BorrowingRow; accounts: FinanceAccount[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const key = useFormKey(open);
  const words = BORROWING_WORDS[borrowing.direction];
  const [amount, setAmount] = React.useState(borrowing.outstanding);
  const [date, setDate] = React.useState(todayISO());
  const [accountId, setAccountId] = React.useState('');
  const [method, setMethod] = React.useState('Bank transfer');
  const [reference, setReference] = React.useState('');
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setAmount(Number(borrowing.outstanding).toFixed(2));
      setError(null);
    }
  }, [open, borrowing.outstanding]);

  if (borrowing.status !== 'OPEN') return null;

  return (
    <>
      <Button onClick={() => setOpen(true)}>{words.repayButton}</Button>
      <Modal isOpen={open} onClose={() => setOpen(false)}>
        <form
          className="space-y-4 p-1"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            const n = normaliseAmount(amount);
            if (!n) return setError('Enter an amount like 1000.00');
            if (Number(n) > Number(borrowing.outstanding)) return setError(`Only ${formatMoney(borrowing.outstanding, borrowing.currency)} is still owed`);
            if (!accountId) return setError('Choose the account');
            if (date < borrowing.startDate.slice(0, 10)) return setError('This is before the start date');
            setBusy(true);
            setError(null);
            const result = await recordBorrowingRepaymentAction(borrowing.id, {
              amount: n,
              date,
              accountId,
              paymentMethod: method,
              reference: reference.trim() || undefined,
              note: note.trim() || undefined,
              idempotencyKey: key.current,
            });
            setBusy(false);
            if (!result.ok) return setError(result.error);
            setOpen(false);
            setReference('');
            setNote('');
            router.refresh();
          }}
        >
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{words.repayButton}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {borrowing.partyName} · {words.owed.toLowerCase()} {formatMoney(borrowing.outstanding, borrowing.currency)}. Part payments are fine.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`Amount (${borrowing.currency})`}>
              <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
            </Field>
            <Field label="Date">
              <input type="date" className={inputClass} value={date} min={borrowing.startDate.slice(0, 10)} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
            </Field>
          </div>
          <Field label={borrowing.direction === 'BORROWED' ? 'Paid from account' : 'Received into account'}>
            <AccountSelect accounts={accounts} currency={borrowing.currency} value={accountId} onChange={setAccountId} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Method">
              <select className={inputClass} value={method} onChange={(e) => setMethod(e.target.value)}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </Field>
            <Field label="Transaction reference" hint="Optional">
              <input className={inputClass} value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} />
            </Field>
          </div>
          <Field label="Note" hint="Optional">
            <input className={inputClass} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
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

export function ReverseMovementButton({ borrowing, movement }: { borrowing: BorrowingRow; movement: BorrowingMovement }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (movement.status !== 'POSTED' || borrowing.status === 'CANCELLED') return null;
  const isStart = movement.kind === 'START';
  const liveRepayments = borrowing.movements.some((m) => m.kind === 'REPAYMENT' && m.status === 'POSTED');
  const blocked = isStart && liveRepayments;

  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} disabled={blocked} title={blocked ? 'Reverse the repayments first' : undefined}>
        Reverse
      </Button>
      <Modal isOpen={open} onClose={() => setOpen(false)}>
        <form
          className="space-y-4 p-1"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            if (!reason.trim()) return setError('Say why this is being reversed');
            setBusy(true);
            setError(null);
            const result = await reverseBorrowingMovementAction(borrowing.id, movement.id, reason.trim(), movement.account?.id);
            setBusy(false);
            if (!result.ok) return setError(result.error);
            setOpen(false);
            setReason('');
            router.refresh();
          }}
        >
          <h2 className="text-lg font-semibold text-slate-900">Reverse {formatMoney(movement.amount, borrowing.currency)}</h2>
          <p className="text-sm text-slate-500">
            {isStart
              ? 'This cancels the whole record. '
              : 'This puts the amount back on what is owed. '}
            {movement.account ? `The money is put back in ${movement.account.name} with a reversal entry.` : 'No account changes, because no money moved.'} Nothing is deleted.
          </p>
          <Field label="Reason">
            <input className={inputClass} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} autoFocus />
          </Field>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Back</Button>
            <Button type="submit" variant="danger" isLoading={busy}>{isStart ? 'Cancel record' : 'Reverse'}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function EditBorrowingDetailsButton({ borrowing }: { borrowing: BorrowingRow }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [expected, setExpected] = React.useState(borrowing.expectedReturnDate?.slice(0, 10) ?? '');
  const [contact, setContact] = React.useState(borrowing.partyContact ?? '');
  const [notes, setNotes] = React.useState(borrowing.notes ?? '');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (borrowing.status === 'CANCELLED') return null;
  const start = borrowing.startDate.slice(0, 10);

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>Edit details</Button>
      <Modal isOpen={open} onClose={() => setOpen(false)}>
        <form
          className="space-y-4 p-1"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            if (expected && expected < start) return setError('The expected return date is before the start date');
            setBusy(true);
            setError(null);
            const result = await updateBorrowingAction(borrowing.id, { expectedReturnDate: expected || null, partyContact: contact.trim(), notes: notes.trim() });
            setBusy(false);
            if (!result.ok) return setError(result.error);
            setOpen(false);
            router.refresh();
          }}
        >
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Edit details</h2>
            <p className="mt-1 text-sm text-slate-500">The amount, name and date can&apos;t change. If they are wrong, reverse the record and enter it again.</p>
          </div>
          <Field label="Expected return date" hint="Leave empty if there is no date.">
            <input type="date" className={inputClass} value={expected} min={start} onChange={(e) => setExpected(e.target.value)} />
          </Field>
          <Field label="Contact">
            <input className={inputClass} value={contact} maxLength={200} onChange={(e) => setContact(e.target.value)} />
          </Field>
          <Field label="Notes">
            <textarea className={`${inputClass} h-20 py-2`} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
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
