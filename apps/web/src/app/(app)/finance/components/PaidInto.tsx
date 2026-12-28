'use client';

import * as React from 'react';

import type { PaymentAccount, ReceivedInto } from '@/lib/finance/money-in';

import { getPaymentAccountsAction } from '../actions';
import { Field, inputClass } from './FormBits';

export interface PaidIntoState {
  accounts: PaymentAccount[] | null;
  /** The account list could not be read or is empty, so the form asks only bank or cash and nobody is stuck. */
  simple: boolean;
  accountId: string;
  kind: ReceivedInto | null;
}

/** What to send, or null while something is missing. */
export function paidIntoValue(s: PaidIntoState): { receivedInto: ReceivedInto; accountId?: string } | null {
  if (s.simple) return s.kind && { receivedInto: s.kind };
  const account = s.accounts?.find((a) => a.id === s.accountId);
  return account ? { receivedInto: account.type, accountId: account.id } : null;
}

/** After the payment method changes: keep a chosen account of that kind, else pick the only one, else ask. */
export function accountFor(accounts: readonly PaymentAccount[], kind: ReceivedInto, current: string): string {
  const fitting = accounts.filter((a) => a.type === kind);
  if (fitting.some((a) => a.id === current)) return current;
  return fitting.length === 1 ? fitting[0].id : '';
}

/** Which of our accounts the parent paid into: the open accounts in the bill's currency, read when the form opens. */
export function usePaidInto(currency: string, initialKind: ReceivedInto | null, initialAccountId = '') {
  const [state, setState] = React.useState<PaidIntoState>({ accounts: null, simple: false, accountId: initialAccountId, kind: initialKind });
  React.useEffect(() => {
    let cancelled = false;
    void getPaymentAccountsAction(currency).then((r) => {
      if (cancelled) return;
      const accounts = r.ok ? r.data : [];
      setState((s) => ({ ...s, accounts, simple: accounts.length === 0, accountId: accounts.some((a) => a.id === s.accountId) ? s.accountId : s.kind ? accountFor(accounts, s.kind, '') : '' }));
    });
    return () => {
      cancelled = true;
    };
  }, [currency]);
  const value = paidIntoValue(state);
  return {
    ...state,
    value,
    missing: value ? null : state.simple ? 'Choose bank or cash' : 'Choose the account the parent paid into',
    pick: (accountId: string) => setState((s) => ({ ...s, accountId })),
    pickKind: (kind: ReceivedInto) => setState((s) => ({ ...s, kind })),
    suggest: (kind: ReceivedInto) => setState((s) => ({ ...s, kind, accountId: accountFor(s.accounts ?? [], kind, s.accountId) })),
  };
}

export function PaidIntoField({ paidInto, error }: { paidInto: ReturnType<typeof usePaidInto>; error?: string }) {
  if (paidInto.simple) return <ReceivedIntoChoice value={paidInto.kind} onChange={paidInto.pickKind} error={error} />;
  const accounts = paidInto.accounts ?? [];
  const groups = [
    { label: 'Banks', items: accounts.filter((a) => a.type === 'BANK') },
    { label: 'Cash', items: accounts.filter((a) => a.type === 'CASH') },
  ].filter((g) => g.items.length > 0);
  return (
    <Field label="Paid into" error={paidInto.missing ? error : undefined}>
      <select className={inputClass} value={paidInto.accountId} onChange={(e) => paidInto.pick(e.target.value)} disabled={!paidInto.accounts}>
        <option value="">{paidInto.accounts ? 'Choose the account' : 'Loading accounts'}</option>
        {groups.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.items.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </optgroup>
        ))}
      </select>
    </Field>
  );
}

/** Bank or cash: a required two-way choice, as large buttons that say what they are (not colour alone). */
function ReceivedIntoChoice({ value, onChange, error }: { value: ReceivedInto | null; onChange: (v: ReceivedInto) => void; error?: string }) {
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
