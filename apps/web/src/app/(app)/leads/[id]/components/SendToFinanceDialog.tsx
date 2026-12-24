"use client";

import * as React from 'react';
import { Send } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ReceivedIntoChoice } from '@/app/(app)/finance/components/BillActions';
import { DuplicateWarning, Field, FormError, fromCents, inputClass, normaliseAmount, toCents, todayISO, useDuplicateCheck } from '@/app/(app)/finance/components/FormBits';
import { ProofInput } from '@/app/(app)/finance/components/ProofInput';
import type { ReceivedInto } from '@/lib/finance/money-in';
import { PAYMENT_METHODS } from '@/lib/finance/payment-methods';
import { amountDueLabel } from '@/lib/leads/quotation-rules';

import { sendQuotationToFinanceAction, withdrawQuotationAction } from '../../actions';

const money = (currency: string, value: unknown) =>
  `${currency} ${Number(value ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/**
 * "Parent paid" (owner decision 2026-12-22): Sales, or the Mentor from the second payment on, enters what the
 * parent paid. The bill is made from the quotation, so no price is typed here, and Finance checks it once.
 */
export function SendToFinanceDialog({
  quotation,
  leadId,
  studentName,
  mentoring,
  onClose,
  onSent,
}: {
  quotation: any;
  leadId: string;
  studentName: string;
  mentoring: boolean;
  onClose: () => void;
  onSent: (updated: any) => void;
}) {
  const currency: string = quotation.currency ?? 'AED';
  const due = Number(quotation.totalAmountDue ?? 0).toFixed(2);
  const [amount, setAmount] = React.useState(due);
  const [date, setDate] = React.useState(todayISO());
  const [method, setMethod] = React.useState<string>(PAYMENT_METHODS[0]);
  const [into, setInto] = React.useState<ReceivedInto | null>('BANK');
  const [reference, setReference] = React.useState('');
  const [proof, setProof] = React.useState('');
  const [restDue, setRestDue] = React.useState('');
  const [month, setMonth] = React.useState(todayISO().slice(0, 7));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});

  // The question is about the bill, which comes from the quotation and the month, not about what was paid.
  const duplicate = useDuplicateCheck([month]);

  const difference = (toCents(amount) ?? 0) - (toCents(due) ?? 0);
  const part = normaliseAmount(amount) !== null && difference < 0;
  const extra = difference > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const errors: Record<string, string> = {};
    const paid = normaliseAmount(amount);
    if (!paid) errors.amount = 'Enter an amount like 600.00';
    if (!date) errors.date = 'Add the date the parent paid';
    if (!reference.trim() && !proof.trim()) errors.reference = 'Add a transaction reference or attach the proof';
    if (!into) errors.into = 'Choose bank or cash';
    if (part && !restDue) errors.restDue = 'Add the date the rest is due';
    if (mentoring && !month) errors.month = 'Choose the month';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !paid || !into) return;

    setBusy(true);
    setError(null);
    const result = await sendQuotationToFinanceAction(
      quotation.id,
      {
        amountReceived: paid,
        paymentDate: date,
        paymentMethod: method,
        receivedInto: into,
        transactionReference: reference.trim() || undefined,
        evidenceUrl: proof.trim() || undefined,
        restDueDate: part ? restDue : undefined,
        billingMonth: mentoring ? month : undefined,
        confirmDuplicate: duplicate.confirmed || undefined,
      },
      leadId,
    );
    setBusy(false);
    if (!result.ok) return duplicate.caught(result) ? undefined : setError(result.error);
    onSent(result.data);
    onClose();
  }

  return (
    <Modal isOpen onClose={busy ? () => undefined : onClose} size="md">
      <form onSubmit={submit} className="space-y-4 p-1" noValidate>
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Parent paid {quotation.quotationNumber}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {[studentName || quotation.studentName, `${amountDueLabel(quotation.registrationFee)} ${money(currency, due)}`].filter(Boolean).join(' · ')}. The bill is made from this quotation, and Finance checks the payment.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <Field label={`Amount paid (${currency})`} error={fieldErrors.amount}>
            <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </Field>
          <Field label="Paid on" error={fieldErrors.date}>
            <input type="date" className={inputClass} value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>

        {part && (
          <Field label={`${money(currency, fromCents(-difference))} is left. When is it due?`} error={fieldErrors.restDue} hint="You are reminded on that day and every 3 days after.">
            <input type="date" className={inputClass} value={restDue} min={todayISO()} onChange={(e) => setRestDue(e.target.value)} />
          </Field>
        )}
        {extra && (
          <p role="status" className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
            {money(currency, fromCents(difference))} more than the quotation. Finance notes the extra, then refunds it or uses it for the next bill.
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="How was it paid?">
            <select
              className={inputClass}
              value={method}
              onChange={(e) => {
                setMethod(e.target.value);
                setInto(e.target.value === 'Cash' ? 'CASH' : 'BANK');
              }}
            >
              {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
            </select>
          </Field>
          <ReceivedIntoChoice value={into} onChange={setInto} error={fieldErrors.into} />
        </div>
        {mentoring && (
          <Field label="Month it covers" error={fieldErrors.month}>
            <input type="month" className={inputClass} value={month} onChange={(e) => setMonth(e.target.value)} />
          </Field>
        )}
        <Field label="Transaction reference" error={fieldErrors.reference} hint="From the bank or UPI app.">
          <input className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
        <Field label="Proof" hint="Optional if you added a reference. Attach the screenshot or receipt, or paste a link.">
          <ProofInput value={proof} onChange={setProof} />
        </Field>

        <DuplicateWarning check={duplicate} confirm="This payment is for something else" />
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" isLoading={busy} disabled={duplicate.blocked} className="gap-1.5">
            <Send className="h-4 w-4" aria-hidden="true" />
            Send to Finance
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Finance returned it and the plan changed (other subjects or hours): take it back and send another one. */
export function WithdrawQuotationDialog({
  quotation,
  leadId,
  onClose,
  onDone,
}: {
  quotation: any;
  leadId: string;
  onClose: () => void;
  onDone: (updated: any) => void;
}) {
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return setError('Add a short reason');
    setBusy(true);
    setError(null);
    const result = await withdrawQuotationAction(quotation.id, reason.trim(), leadId);
    setBusy(false);
    if (!result.ok) return setError(result.error);
    onDone(result.data);
    onClose();
  }

  return (
    <Modal isOpen onClose={busy ? () => undefined : onClose} size="md">
      <form onSubmit={submit} className="space-y-4 p-1" noValidate>
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Withdraw {quotation.quotationNumber}</h2>
          <p className="mt-1 text-sm text-slate-600">Its bill is cancelled and Finance stops waiting for it. You can then send another quotation.</p>
        </div>
        <Field label="Reason">
          <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>Back</Button>
          <Button type="submit" variant="danger" isLoading={busy}>Withdraw</Button>
        </div>
      </form>
    </Modal>
  );
}
