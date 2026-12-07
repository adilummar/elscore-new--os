'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeftRight } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { formatMoney } from '@/lib/finance/format';
import type { FinanceAccount } from '@/lib/finance/types';

import { createTransferAction } from '../actions';
import { Field, FormError, inputClass, normaliseAmount, todayISO } from './FormBits';

/**
 * Moves money between two accounts. The money only moves once the transfer is confirmed.
 * On an account page the source is that account; from Finance Home (`accounts` given) it is chosen in the form.
 */
export function NewTransferButton(props: { from: FinanceAccount; others: FinanceAccount[] } | { accounts: FinanceAccount[]; triggerClassName: string; triggerLabel: string }) {
  const router = useRouter();
  const choices = 'accounts' in props ? props.accounts.filter((a) => a.status === 'ACTIVE') : null;
  const [fromId, setFromId] = React.useState(choices?.[0]?.id ?? '');
  const from = choices ? choices.find((a) => a.id === fromId) ?? choices[0] : (props as { from: FinanceAccount }).from;
  const others = choices ? choices.filter((a) => a.id !== from?.id) : (props as { others: FinanceAccount[] }).others;
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});

  const [toId, setToId] = React.useState(others[0]?.id ?? '');
  const [sent, setSent] = React.useState('');
  const [received, setReceived] = React.useState('');
  const [rate, setRate] = React.useState('');
  const [charges, setCharges] = React.useState('');
  const [date, setDate] = React.useState(todayISO());
  const [reference, setReference] = React.useState('');

  const to = others.find((a) => a.id === toId) ?? (choices ? others[0] : undefined);
  const crossCurrency = !!to && to.currency !== from.currency;

  // Same currency: the received amount is the sent amount. Cross-currency: suggest it from the rate.
  React.useEffect(() => {
    if (!crossCurrency) {
      setReceived(sent);
      return;
    }
    const s = Number(sent.replace(/,/g, ''));
    const r = Number(rate);
    if (s > 0 && r > 0) setReceived((s * r).toFixed(2));
  }, [sent, rate, crossCurrency]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    const amountSent = normaliseAmount(sent);
    const amountReceived = normaliseAmount(received);
    const chargeAmount = charges.trim() ? normaliseAmount(charges, { allowZero: true }) : '0.00';
    if (!from) return;
    if (!to) errors.to = 'Choose where the money goes';
    if (!amountSent) errors.sent = 'Enter an amount like 500.00';
    if (!amountReceived) errors.received = 'Enter the amount that arrives';
    if (crossCurrency && !(Number(rate) > 0)) errors.rate = 'Enter the exchange rate you got';
    if (!chargeAmount) errors.charges = 'Enter an amount like 5.00';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !to || !amountSent || !amountReceived || !chargeAmount) return;

    setBusy(true);
    setError(null);
    const result = await createTransferAction({
      sourceAccountId: from.id,
      destinationAccountId: to.id,
      amountSent,
      amountReceived,
      exchangeRate: crossCurrency ? rate : undefined,
      chargesAmount: chargeAmount === '0.00' ? undefined : chargeAmount,
      transferDate: date,
      reference: reference.trim() || undefined,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setOpen(false);
    setSent('');
    setReceived('');
    setRate('');
    setCharges('');
    setReference('');
    router.refresh();
  }

  if (!from || from.status !== 'ACTIVE' || others.length === 0) return null;

  return (
    <>
      {'triggerLabel' in props ? (
        <button type="button" onClick={() => setOpen(true)} className={props.triggerClassName}>
          <ArrowLeftRight className="h-4 w-4 text-brand-700" aria-hidden="true" />
          {props.triggerLabel}
        </button>
      ) : (
        <Button variant="outline" onClick={() => setOpen(true)}>
          <ArrowLeftRight className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Transfer
        </Button>
      )}
      <Modal isOpen={open} onClose={() => setOpen(false)}>
        <form onSubmit={submit} className="space-y-5 p-1" noValidate>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{choices ? 'Transfer funds' : `Transfer from ${from.name}`}</h2>
            <p className="mt-1 text-sm text-slate-500">Available: {formatMoney(from.balance, from.currency)}</p>
          </div>

          {choices && (
            <Field label="From">
              <select
                className={inputClass}
                value={from.id}
                onChange={(e) => {
                  setFromId(e.target.value);
                  setToId(choices.find((a) => a.id !== e.target.value)?.id ?? '');
                }}
              >
                {choices.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>
                ))}
              </select>
            </Field>
          )}

          <Field label="To" error={fieldErrors.to}>
            <select className={inputClass} value={toId} onChange={(e) => setToId(e.target.value)}>
              {others.map((a) => (
                <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>
              ))}
            </select>
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label={`You send (${from.currency})`} error={fieldErrors.sent}>
              <input className={inputClass} inputMode="decimal" value={sent} onChange={(e) => setSent(e.target.value)} placeholder="0.00" autoFocus />
            </Field>
            {crossCurrency ? (
              <Field label={`Rate (1 ${from.currency} = ? ${to?.currency})`} error={fieldErrors.rate}>
                <input className={inputClass} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="22.65" />
              </Field>
            ) : (
              <Field label="Date">
                <input type="date" className={inputClass} value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
              </Field>
            )}
          </div>

          {crossCurrency && (
            <div className="grid grid-cols-2 gap-4">
              <Field label={`They receive (${to?.currency})`} hint="Filled in from the rate. Change it to what the bank paid." error={fieldErrors.received}>
                <input className={inputClass} inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} />
              </Field>
              <Field label="Date">
                <input type="date" className={inputClass} value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
              </Field>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <Field label="Bank charges" hint="Optional. Taken from this account." error={fieldErrors.charges}>
              <input className={inputClass} inputMode="decimal" value={charges} onChange={(e) => setCharges(e.target.value)} placeholder="0.00" />
            </Field>
            <Field label="Reference" hint="Optional">
              <input className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} />
            </Field>
          </div>

          <FormError message={error} />

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" isLoading={busy}>Prepare transfer</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
