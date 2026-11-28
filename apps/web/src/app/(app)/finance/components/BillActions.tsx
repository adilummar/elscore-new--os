'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { formatMoney } from '@/lib/finance/format';
import type { BillDetail } from '@/lib/finance/money-in';

import { cancelBillAction, reverseCollectionAction, submitPaymentAction, updateBillAction } from '../actions';
import { Field, FormError, inputClass, normaliseAmount, todayISO } from './FormBits';

const METHODS = ['Bank transfer', 'UPI', 'Cash', 'Card', 'Cheque', 'Other'];

interface Can {
  submit: boolean;
  edit: boolean;
  cancel: boolean;
}

export function BillActions({ bill, can }: { bill: BillDetail; can: Can }) {
  const [dialog, setDialog] = React.useState<'pay' | 'edit' | 'cancel' | null>(null);
  const closed = bill.paymentStatus === 'CANCELLED';
  const owes = Number(bill.outstanding) > 0;

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {can.submit && !closed && owes && <Button onClick={() => setDialog('pay')}>Submit a payment</Button>}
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

function PayDialog({ bill, onClose }: { bill: BillDetail; onClose: () => void }) {
  const router = useRouter();
  const [amount, setAmount] = React.useState(bill.outstanding);
  const [date, setDate] = React.useState(todayISO());
  const [method, setMethod] = React.useState(METHODS[0]);
  const [reference, setReference] = React.useState('');
  const [proof, setProof] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  // One key per opened dialog: a double click or retry can never create two submissions.
  const key = React.useRef(crypto.randomUUID());

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    const normalised = normaliseAmount(amount);
    if (!normalised) errors.amount = 'Enter an amount like 600.00';
    else if (Number(normalised) > Number(bill.outstanding)) errors.amount = `That's more than the ${formatMoney(bill.outstanding, bill.currency)} still owed`;
    if (!reference.trim() && !proof.trim()) errors.reference = 'Add a transaction reference or a link to the proof';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !normalised) return;

    setBusy(true);
    setError(null);
    const result = await submitPaymentAction(bill.id, {
      amountReceived: normalised,
      paymentDate: date,
      paymentMethod: method,
      transactionReference: reference.trim() || undefined,
      evidenceUrl: proof.trim() || undefined,
      idempotencyKey: key.current,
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
          <h2 className="text-lg font-semibold text-slate-900">Submit a payment</h2>
          <p className="mt-1 text-sm text-slate-500">Finance checks it before it counts. Still owed: {formatMoney(bill.outstanding, bill.currency)}.</p>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label={`Amount received (${bill.currency})`} error={fieldErrors.amount}>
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
        <Field label="Transaction reference" error={fieldErrors.reference} hint="From the bank or UPI app.">
          <input className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
        <Field label="Link to proof" hint="Optional if you added a reference. A link to the screenshot or receipt.">
          <input className={inputClass} value={proof} onChange={(e) => setProof(e.target.value)} placeholder="https://" />
        </Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={busy}>Send to Finance</Button>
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
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return setError('Say why you are correcting this bill');
    const normalised = normaliseAmount(discount, { allowZero: true });
    if (!normalised) return setError('Enter the discount like 100.00');
    setBusy(true);
    setError(null);
    const result = await updateBillAction(bill.id, {
      reason: reason.trim(),
      dueDate: dueDate || undefined,
      discountAmount: normalised,
      hoursPurchased: hours.trim() || undefined,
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
        <div className="grid grid-cols-2 gap-4">
          <Field label="Due date">
            <input type="date" className={inputClass} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <Field label={`Discount (${bill.currency})`}>
            <input className={inputClass} inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
          </Field>
        </div>
        {bill.billType === 'RECURRING_TUITION' && (
          <Field label="Hours purchased">
            <input className={inputClass} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />
          </Field>
        )}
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
