"use client";

import * as React from 'react';
import Link from 'next/link';

import { getBillAction, setNextPaymentAction } from '@/app/(app)/finance/actions';
import { PayDialog } from '@/app/(app)/finance/components/BillActions';
import { Field, FormError, inputClass, todayISO } from '@/app/(app)/finance/components/FormBits';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { BillDetail } from '@/lib/finance/money-in';
import type { PendingPayment } from '@/lib/leads/pending-payment';
import { fmtIstDate } from '@/lib/time';
import { cn } from '@/lib/utils';

const money = (currency: string, value: number) => `${currency} ${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/** The rest of a part payment on a quotation: how much, when, and the two things to do about it. */
export function PendingPaymentBar({ billId, currency, pending, onDone }: { billId: string; currency: string; pending: PendingPayment; onDone: () => void }) {
  const [bill, setBill] = React.useState<BillDetail | null>(null);
  const [dating, setDating] = React.useState(false);
  const [opening, setOpening] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function pay() {
    setOpening(true);
    setError(null);
    const result = await getBillAction(billId);
    setOpening(false);
    if (!result.ok) return setError(result.error);
    setBill(result.data);
  }

  const day = pending.date ? fmtIstDate(pending.date) : null;
  const next = !day ? 'No date set' : pending.step === 'CALL' ? `Call again on ${day}` : pending.when === 'late' ? `Was due ${day}` : pending.when === 'today' ? 'Due today' : `Due ${day}`;
  const late = pending.when === 'late';

  return (
    <div className={cn('col-span-full flex flex-col gap-3 rounded-md border px-3 py-2 sm:flex-row sm:items-center sm:justify-between', late ? 'border-red-200 bg-red-50' : 'border-amber-200 bg-amber-50')} data-testid="pending-payment">
      <div className="min-w-0 text-sm">
        <p className="font-semibold tabular-nums text-slate-900">
          {money(currency, pending.left)} pending <span className={cn('font-medium', late ? 'text-red-700' : 'text-amber-900')}>· {next}</span>
        </p>
        {pending.withFinance > 0 && <p className="text-xs text-slate-700">{money(currency, pending.withFinance)} with Finance</p>}
        {pending.note && <p className="break-words text-xs text-slate-700">{pending.note}</p>}
        <FormError message={error} />
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {pending.returned ? (
          <Link href={`/finance/money-in/bills/${billId}`} className="inline-flex items-center text-sm font-medium text-brand-700 hover:underline">Correct payment</Link>
        ) : (
          <Button size="sm" isLoading={opening} onClick={pay}>Payment received</Button>
        )}
        <Button size="sm" variant="outline" onClick={() => setDating(true)}>Next date</Button>
      </div>
      {bill && <PayDialog bill={bill} onClose={() => setBill(null)} onDone={onDone} />}
      {dating && <NextDateDialog billId={billId} amount={money(currency, pending.left)} onClose={() => setDating(false)} onDone={onDone} />}
    </div>
  );
}

function NextDateDialog({ billId, amount, onClose, onDone }: { billId: string; amount: string; onClose: () => void; onDone: () => void }) {
  const [outcome, setOutcome] = React.useState<'PROMISED_TO_PAY' | 'NO_ANSWER'>('PROMISED_TO_PAY');
  const [date, setDate] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [dateError, setDateError] = React.useState<string | undefined>();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!date) return setDateError('Choose the date.');
    if (date < todayISO()) return setDateError('The date cannot be in the past.');
    setBusy(true);
    setError(null);
    const result = await setNextPaymentAction(billId, { outcome, date, notes: notes.trim() || undefined });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    onClose();
    onDone();
  }

  return (
    <Modal isOpen onClose={busy ? () => undefined : onClose}>
      <form onSubmit={submit} className="space-y-4 p-1" noValidate>
        <h2 className="text-lg font-semibold text-slate-900">{amount} pending</h2>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-slate-700">What did the parent say?</legend>
          {([['PROMISED_TO_PAY', 'Will pay on a date'], ['NO_ANSWER', 'No answer, call again']] as const).map(([value, label]) => (
            <label key={value} className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md border border-slate-200 px-3 text-sm text-slate-900 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50">
              <input type="radio" name="outcome" value={value} checked={outcome === value} onChange={() => setOutcome(value)} className="h-4 w-4 accent-brand-700" />
              {label}
            </label>
          ))}
        </fieldset>
        <Field label={outcome === 'NO_ANSWER' ? 'Call again on' : 'Parent pays on'} error={dateError}>
          <input type="date" className={inputClass} value={date} min={todayISO()} onChange={(e) => { setDate(e.target.value); setDateError(undefined); }} />
        </Field>
        <Field label="Note" hint="Optional">
          <input className={inputClass} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" isLoading={busy}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
