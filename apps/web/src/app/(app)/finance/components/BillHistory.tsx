import * as React from 'react';

import { formatDate, formatMoney } from '@/lib/finance/format';
import type { BillHistoryEvent } from '@/lib/finance/money-in';
import type { Currency } from '@/lib/finance/types';
import { BUSINESS_TIMEZONE } from '@/lib/time';

const ACTIONS: Record<string, string> = {
  BILL_CREATED: 'Bill created',
  BILL_EDITED: 'Bill corrected',
  BILL_CANCELLED: 'Bill cancelled',
  PAYMENT_SUBMITTED: 'Payment submitted',
  PAYMENT_RESUBMITTED: 'Payment corrected and sent again',
  PAYMENT_VERIFIED: 'Payment verified',
  PAYMENT_RETURNED: 'Payment sent back',
  PAYMENT_REJECTED: 'Payment rejected',
  COLLECTION_REVERSED: 'Verified payment reversed',
  RECEIVABLE_ASSIGNED: 'Follow-up assigned',
  COLLECTION_CONTACT_RECORDED: 'Family contacted about payment',
};

const FIELDS: Record<string, string> = {
  total: 'Total',
  discount: 'Discount',
  dueDate: 'Due date',
  billingMonth: 'Billing month',
  productName: 'Product',
  hoursPurchased: 'Hours',
  notes: 'Notes',
  lineItems: 'Fees',
};

const MONEY_FIELDS = new Set(['total', 'discount']);
const DATE_FIELDS = new Set(['dueDate', 'billingMonth']);
const SHOWN_AT_FIRST = 8;

const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : null);

function when(value: string) {
  const d = new Date(value);
  return `${formatDate(value)}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: BUSINESS_TIMEZONE })}`;
}

/** One changed field as "Due date: 5 Dec 2026 → 12 Dec 2026". */
function change(field: string, before: unknown, after: unknown, currency: Currency) {
  const show = (v: unknown) => {
    const t = text(v);
    if (t === null || t === '') return 'none';
    if (MONEY_FIELDS.has(field)) return formatMoney(t, currency);
    if (DATE_FIELDS.has(field)) return formatDate(t);
    return t;
  };
  return { label: FIELDS[field] ?? field, before: show(before), after: show(after) };
}

function Event({ e, currency }: { e: BillHistoryEvent; currency: Currency }) {
  const changed = Array.isArray(e.newValue?.changed) ? (e.newValue.changed as string[]) : [];
  const amount = text(e.newValue?.amount);
  return (
    <li className="relative pb-5 pl-6 last:pb-0">
      <span className="absolute left-0 top-1.5 h-2.5 w-2.5 rounded-full border-2 border-brand-500 bg-surface" aria-hidden="true" />
      <p className="text-sm font-medium text-slate-900">
        {ACTIONS[e.action] ?? e.action.toLowerCase().replace(/_/g, ' ')}
        {amount && <span className="font-normal tabular-nums text-slate-600"> · {formatMoney(amount, currency)}</span>}
      </p>
      <p className="text-xs text-slate-500">
        <time dateTime={e.at}>{when(e.at)}</time> · {e.by}
      </p>
      {e.reason && <p className="mt-1 text-sm text-slate-700">Reason: {e.reason}</p>}
      {changed.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 text-sm text-slate-700">
          {changed.map((f) => {
            const c = change(f, e.oldValue?.[f], e.newValue?.[f], currency);
            return (
              <li key={f} className="break-words">
                <span className="text-slate-500">{c.label}:</span> {c.before} <span aria-label="changed to">→</span> {c.after}
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

/** Who did what to this bill and its payments, newest first. */
export function BillHistory({ events, currency }: { events: BillHistoryEvent[]; currency: Currency }) {
  const first = events.slice(0, SHOWN_AT_FIRST);
  const rest = events.slice(SHOWN_AT_FIRST);
  return (
    <section aria-labelledby="bill-history" className="space-y-3">
      <h2 id="bill-history" className="text-base font-medium text-slate-900">History</h2>
      {events.length === 0 ? (
        <p className="text-sm text-slate-500">No changes recorded yet.</p>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-surface px-4 py-4">
          <ol className="border-l border-slate-200 pl-0 [&>li]:-ml-[5px]">
            {first.map((e) => <Event key={e.id} e={e} currency={currency} />)}
          </ol>
          {rest.length > 0 && (
            <details className="mt-3">
              <summary className="inline-flex min-h-[44px] cursor-pointer items-center text-sm font-medium text-brand-700 hover:underline">Show {rest.length} older</summary>
              <ol className="mt-2 border-l border-slate-200 [&>li]:-ml-[5px]">
                {rest.map((e) => <Event key={e.id} e={e} currency={currency} />)}
              </ol>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
