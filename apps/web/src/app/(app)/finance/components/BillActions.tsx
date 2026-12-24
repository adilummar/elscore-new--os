'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Plus, Trash2 } from 'lucide-react';

import { formatMoney } from '@/lib/finance/format';
import { leftToSend, type BillDetail, type ReceivedInto, type Submission } from '@/lib/finance/money-in';

import { cancelBillAction, resubmitPaymentAction, reverseCollectionAction, submitPaymentAction, updateBillAction } from '../actions';
import { ProofInput } from './ProofInput';
import { DuplicateWarning, Field, FormError, fromCents, inputClass, normaliseAmount, toCents, todayISO, useDuplicateCheck } from './FormBits';
import { PAYMENT_METHODS } from '@/lib/finance/payment-methods';
import { randomId } from '@/lib/random-id';

const METHODS: readonly string[] = PAYMENT_METHODS;

interface Can {
  submit: boolean;
  edit: boolean;
  cancel: boolean;
}

/** `returned`: this person's own payment that Finance sent back. Correcting it comes first, so it is not entered twice. */
export function BillActions({ bill, can, returned }: { bill: BillDetail; can: Can; returned?: Submission }) {
  const [dialog, setDialog] = React.useState<'pay' | 'edit' | 'cancel' | null>(null);
  const closed = bill.paymentStatus === 'CANCELLED';
  // Payments already waiting for Finance are not asked for again.
  const left = Number(leftToSend(bill)) > 0;

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {can.submit && !closed && left && returned && <ResubmitPaymentButton bill={bill} submission={returned} size="md" />}
        {can.submit && !closed && left && (
          <Button variant={returned ? 'outline' : 'primary'} onClick={() => setDialog('pay')}>{returned ? 'Submit another payment' : 'Submit a payment'}</Button>
        )}
        {can.edit && !closed && <Button variant="outline" onClick={() => setDialog('edit')}>Correct bill</Button>}
        {can.cancel && !closed && <Button variant="ghost" onClick={() => setDialog('cancel')}>Cancel bill</Button>}
      </div>
      {dialog === 'pay' && <PayDialog bill={bill} onClose={() => setDialog(null)} />}
      {dialog === 'edit' && <EditDialog bill={bill} onClose={() => setDialog(null)} />}
      {dialog === 'cancel' && (
        <ReasonDialog
          title="Cancel this bill"
          description="A cancelled bill can't take payments. It stays on record with your reason."
          confirm="Cancel bill"
          danger
          onClose={() => setDialog(null)}
          onConfirm={(reason) => cancelBillAction(bill.id, reason)}
        />
      )}
    </>
  );
}

/** On a payment Finance sent back: the person who submitted it fixes it and sends it again. */
export function ResubmitPaymentButton({ bill, submission, size = 'sm' }: { bill: BillDetail; submission: Submission; size?: 'sm' | 'md' }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button size={size} onClick={() => setOpen(true)}>Correct and send again</Button>
      {open && <PayDialog bill={bill} submission={submission} onClose={() => setOpen(false)} />}
    </>
  );
}

export function ReverseCollectionButton({ billId, collectionId, label }: { billId: string; collectionId: string; label: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Reverse</Button>
      {open && (
        <ReasonDialog
          title={`Reverse ${label}`}
          description="This takes the money back out of the account, voids the receipt and puts the amount back on the bill."
          confirm="Reverse payment"
          danger
          onClose={() => setOpen(false)}
          onConfirm={(reason) => reverseCollectionAction(billId, collectionId, reason)}
        />
      )}
    </>
  );
}

function ReasonDialog({
  title,
  description,
  confirm,
  danger,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  confirm: string;
  danger?: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const router = useRouter();
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return setError('Add a short reason');
    setBusy(true);
    setError(null);
    const result = await onConfirm(reason.trim());
    setBusy(false);
    if (!result.ok) return setError(result.error ?? 'Something went wrong. Try again.');
    onClose();
    router.refresh();
  }

  return (
    <Modal isOpen onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 p-1" noValidate>
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </div>
        <Field label="Reason">
          <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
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

/** Submit a new payment, or (with a submission) correct one that Finance sent back. */
function PayDialog({ bill, submission, onClose }: { bill: BillDetail; submission?: Submission; onClose: () => void }) {
  const router = useRouter();
  const left = leftToSend(bill);
  const someWaiting = Number(left) < Number(bill.outstanding);
  // Only the fixed list is accepted now; a payment sent with an older free-text method starts on Other.
  const [amount, setAmount] = React.useState(submission ? (Number(submission.amountReceived) + Number(submission.extraReceived ?? 0)).toFixed(2) : left);
  const [date, setDate] = React.useState(submission ? submission.paymentDate.slice(0, 10) : todayISO());
  const [method, setMethod] = React.useState(submission ? (METHODS.includes(submission.paymentMethod) ? submission.paymentMethod : 'Other') : METHODS[0]);
  const [into, setInto] = React.useState<ReceivedInto | null>(submission?.receivedInto ?? null);
  const [reference, setReference] = React.useState(submission?.transactionReference ?? '');
  const [proof, setProof] = React.useState(submission?.evidenceUrl ?? '');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const duplicate = useDuplicateCheck([amount, date, reference, proof]);
  // One key per opened dialog: a double click or retry can never create two submissions.
  const key = React.useRef(randomId());

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    const normalised = normaliseAmount(amount);
    if (!normalised) errors.amount = 'Enter an amount like 600.00';
    else if (someWaiting && Number(normalised) > Number(left)) errors.amount = `Only ${formatMoney(left, bill.currency)} more can be sent. The rest is already waiting for Finance.`;
    // On a quotation's bill the parent may pay more: the API records the bill amount and notes the extra.
    else if (!bill.quotation && Number(normalised) > Number(bill.outstanding)) errors.amount = `That's more than the ${formatMoney(bill.outstanding, bill.currency)} still owed`;
    if (!reference.trim() && !proof.trim()) errors.reference = 'Add a transaction reference or a link to the proof';
    if (!into) errors.into = 'Choose bank or cash';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !normalised || !into) return;

    setBusy(true);
    setError(null);
    const payment = {
      amountReceived: normalised,
      paymentDate: date,
      paymentMethod: method,
      receivedInto: into,
      transactionReference: reference.trim() || undefined,
      evidenceUrl: proof.trim() || undefined,
      confirmDuplicate: duplicate.confirmed || undefined,
    };
    const result = submission
      ? await resubmitPaymentAction(bill.id, submission.id, payment)
      : await submitPaymentAction(bill.id, { ...payment, idempotencyKey: key.current });
    setBusy(false);
    if (!result.ok) return duplicate.caught(result) ? undefined : setError(result.error);
    onClose();
    router.refresh();
  }

  return (
    <Modal isOpen onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 p-1" noValidate>
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{submission ? `Correct ${submission.businessId}` : 'Submit a payment'}</h2>
          <p className="mt-1 text-sm text-slate-500">Finance checks it before it counts. Still owed: {formatMoney(bill.outstanding, bill.currency)}.</p>
        </div>
        {submission?.verificationNote && (
          <div role="status" className="rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900">
            <span className="font-medium">Finance asked you to fix:</span> {submission.verificationNote}
          </div>
        )}
        <div className="grid grid-cols-2 gap-4">
          <Field label={`Amount received (${bill.currency})`} error={fieldErrors.amount}>
            <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
            {bill.quotation && !someWaiting && Number(normaliseAmount(amount) ?? 0) > Number(bill.outstanding) && (
              <span className="block text-xs text-amber-800">More than is owed. Finance notes the extra {formatMoney((Number(normaliseAmount(amount)) - Number(bill.outstanding)).toFixed(2), bill.currency)}.</span>
            )}
          </Field>
          <Field label="Paid on">
            <input type="date" className={inputClass} value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="How was it paid?">
            <select
              className={inputClass}
              value={method}
              onChange={(e) => {
                setMethod(e.target.value);
                // Suggest the usual answer for the method (cash in hand, otherwise a bank); the person can still change it.
                setInto(e.target.value === 'Cash' ? 'CASH' : 'BANK');
              }}
            >
              {METHODS.map((m) => <option key={m}>{m}</option>)}
            </select>
          </Field>
          <ReceivedIntoChoice value={into} onChange={setInto} error={fieldErrors.into} />
        </div>
        <Field label="Transaction reference" error={fieldErrors.reference} hint="From the bank or UPI app.">
          <input className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
        <Field label="Proof" hint="Optional if you added a reference. Attach the screenshot or receipt, or paste a link.">
          <ProofInput value={proof} onChange={setProof} />
        </Field>
        <DuplicateWarning check={duplicate} confirm="This is a different payment" />
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={busy} disabled={duplicate.blocked}>{submission ? 'Send to Finance again' : 'Send to Finance'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function EditDialog({ bill, onClose }: { bill: BillDetail; onClose: () => void }) {
  const router = useRouter();
  const [dueDate, setDueDate] = React.useState(bill.dueDate?.slice(0, 10) ?? '');
  const [discount, setDiscount] = React.useState(Number(bill.discountAmount).toFixed(2));
  const [hours, setHours] = React.useState(bill.hoursPurchased ? String(Number(bill.hoursPurchased)) : '');
  const [notes, setNotes] = React.useState(bill.notes ?? '');
  const [rows, setRows] = React.useState(
    bill.lineItems.map((l) => ({ type: l.type, description: l.description, quantity: String(l.quantity), unitAmount: Number(l.unitAmount).toFixed(2) })),
  );
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const setRow = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  // A verified payment locks what the bill charges; only the due date and notes can change.
  const locked = billAmountsLocked(bill);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return setError('Say why you are correcting this bill');
    if (locked) {
      setBusy(true);
      setError(null);
      const result = await updateBillAction(bill.id, {
        reason: reason.trim(),
        dueDate: dueDate || undefined,
        notes: notes.trim() === (bill.notes ?? '') ? undefined : notes.trim(),
      });
      setBusy(false);
      if (!result.ok) return setError(result.error);
      onClose();
      router.refresh();
      return;
    }
    const lines: Array<{ type: string; description: string; quantity: number; unitAmount: string }> = [];
    for (const r of rows) {
      const cents = toCents(r.unitAmount);
      const qty = Number(r.quantity);
      if (!r.description.trim() || cents === null || !Number.isInteger(qty) || qty < 1) return setError('Each line needs a description, a whole quantity and an amount');
      lines.push({ type: r.type, description: r.description.trim(), quantity: qty, unitAmount: fromCents(cents) });
    }
    const subtotal = lines.reduce((n, l) => n + (toCents(l.unitAmount) ?? 0) * l.quantity, 0);
    const discountCents = toCents(discount) ?? 0;
    if (discountCents > subtotal) return setError('The discount is more than the lines add up to');
    if (subtotal - discountCents < Math.round(Number(bill.amountPaid) * 100)) return setError(`This bill already has ${formatMoney(bill.amountPaid, bill.currency)} paid. It cannot go below that.`);
    const normalised = normaliseAmount(discount, { allowZero: true });
    if (!normalised) return setError('Enter the discount like 100.00');
    setBusy(true);
    setError(null);
    const result = await updateBillAction(bill.id, {
      reason: reason.trim(),
      dueDate: dueDate || undefined,
      discountAmount: normalised,
      hoursPurchased: hours.trim() || undefined,
      notes: notes.trim() === (bill.notes ?? '') ? undefined : notes.trim(),
      lineItems: lines,
    });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    onClose();
    router.refresh();
  }

  return (
    <Modal isOpen onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 p-1" noValidate>
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Correct {bill.businessId}</h2>
          <p className="mt-1 text-sm text-slate-500">It stays the same bill, and every change is kept in its history. Payments already waiting will be flagged for Finance to re-check.</p>
        </div>
        {locked ? (
          <>
            <div role="note" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <p className="font-medium">The amounts on this bill are locked</p>
              <p className="mt-1">
                {formatMoney(bill.amountPaid, bill.currency)} has been paid and verified, so the fees, discount and hours can&apos;t change. You can still change the due date and notes.
                To change the amounts, ask Finance to reverse the payment first. For extra classes, make a new bill.
              </p>
            </div>
            <Field label="Due date">
              <input type="date" className={inputClass} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
          </>
        ) : (
        <>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Due date">
            <input type="date" className={inputClass} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <Field label={`Discount (${bill.currency})`}>
            <input className={inputClass} inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
          </Field>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-700">Fees on this bill</p>
          <ul className="space-y-2">
            {rows.map((r, i) => (
              <li key={i} className="grid grid-cols-12 items-start gap-2">
                <select aria-label="Line type" className={`${inputClass} col-span-12 sm:col-span-3`} value={r.type} onChange={(e) => setRow(i, { type: e.target.value })}>
                  {(bill.sourceDepartment !== 'ACADEMICS' || r.type === 'REGISTRATION_FEE') && <option value="REGISTRATION_FEE">Registration</option>}
                  <option value="TUITION">Tuition</option>
                  <option value="OTHER">Other</option>
                </select>
                <input aria-label="Description" className={`${inputClass} col-span-12 sm:col-span-4`} value={r.description} onChange={(e) => setRow(i, { description: e.target.value })} />
                <input aria-label="Quantity" className={`${inputClass} col-span-3 sm:col-span-1`} inputMode="numeric" value={r.quantity} onChange={(e) => setRow(i, { quantity: e.target.value })} />
                <input aria-label="Amount each" className={`${inputClass} col-span-7 sm:col-span-3`} inputMode="decimal" value={r.unitAmount} onChange={(e) => setRow(i, { unitAmount: e.target.value })} />
                <button
                  type="button"
                  aria-label="Remove line"
                  disabled={rows.length === 1}
                  onClick={() => setRows((rs) => rs.filter((_, idx) => idx !== i))}
                  className="col-span-2 flex h-10 items-center justify-center text-slate-400 hover:text-red-600 disabled:opacity-30 sm:col-span-1"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
          <Button type="button" variant="ghost" size="sm" onClick={() => setRows((rs) => [...rs, { type: 'OTHER', description: '', quantity: '1', unitAmount: '' }])}>
            <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
            Add a line
          </Button>
        </div>
        <Field label="Hours purchased" hint={bill.billType === 'RECURRING_TUITION' ? undefined : 'Optional for a new sale.'}>
          <input className={inputClass} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />
        </Field>
        </>
        )}
        <Field label="Notes" hint="Optional. Clear the box to remove them.">
          <textarea className={`${inputClass} h-auto min-h-[80px] py-2`} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <Field label="Reason for the correction">
          <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={busy}>Save correction</Button>
        </div>
      </form>
    </Modal>
  );
}

/** True once any payment on the bill is verified: from then on what it charges cannot change (the API refuses it too). */
export function billAmountsLocked(bill: Pick<BillDetail, 'amountPaid'>): boolean {
  return Number(bill.amountPaid) > 0;
}

/** Bank or cash: a required two-way choice, as large buttons that say what they are (not colour alone). */
export function ReceivedIntoChoice({ value, onChange, error }: { value: ReceivedInto | null; onChange: (v: ReceivedInto) => void; error?: string }) {
  const options: Array<{ value: ReceivedInto; label: string; hint: string }> = [
    { value: 'BANK', label: 'Bank', hint: 'Transfer, UPI, card, cheque' },
    { value: 'CASH', label: 'Cash', hint: 'Taken in hand' },
  ];
  return (
    <fieldset>
      <legend className="mb-1.5 block text-sm font-medium text-slate-700">Paid into</legend>
      <div role="radiogroup" className="grid grid-cols-2 gap-2">
        {options.map((o) => {
          const on = value === o.value;
          return (
            <label
              key={o.value}
              className={`flex min-h-[44px] cursor-pointer flex-col justify-center rounded-md border px-3 py-1.5 text-sm focus-within:ring-2 focus-within:ring-brand-500/40 ${
                on ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <input type="radio" name="receivedInto" value={o.value} aria-label={o.label} checked={on} onChange={() => onChange(o.value)} className="sr-only" />
              <span className="font-medium">{on ? '✓ ' : ''}{o.label}</span>
              <span className="text-xs text-slate-500">{o.hint}</span>
            </label>
          );
        })}
      </div>
      {error && <p className="mt-1 text-sm text-red-700" role="alert">{error}</p>}
    </fieldset>
  );
}
