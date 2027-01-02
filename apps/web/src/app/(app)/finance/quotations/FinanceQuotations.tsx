"use client";

import * as React from 'react';
import Link from 'next/link';
import { Download } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { QuotationReasons } from '@/components/quotations/QuotationReasons';
import { QuotationStateChip } from '@/components/quotations/QuotationStateChip';
import { amountDueLabel, quotationState, senderName } from '@/lib/leads/quotation-rules';
import { fmtDate } from '@/lib/time';
import { cn } from '@/lib/utils';

import { financeQuotationsAction, type FinanceQuotationState } from '../actions';

const money = (currency: string, value: unknown) =>
  `${currency} ${Number(value ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const personName = (p: any) => [p?.firstName, p?.lastName].filter(Boolean).join(' ').trim();

const TABS: Array<{ key: FinanceQuotationState; label: string }> = [
  { key: 'waiting', label: 'With Finance' },
  { key: 'returned', label: 'Returned' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'all', label: 'All sent' },
];

/** Finance's view of sent quotations. Read only: verifying the payment is what accepts one. */
export function FinanceQuotations({ canVerify }: { canVerify: boolean }) {
  const [state, setState] = React.useState<FinanceQuotationState>('waiting');
  const [rows, setRows] = React.useState<any[] | null>(null);
  const [waiting, setWaiting] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async (s: FinanceQuotationState) => {
    setRows(null);
    const res = await financeQuotationsAction(s);
    if (!res.ok) {
      setError(res.error);
      setRows([]);
      return;
    }
    setError(null);
    setRows(res.data.rows);
    setWaiting(res.data.waiting);
  }, []);

  React.useEffect(() => {
    load(state);
  }, [load, state]);

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Which quotations" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            type="button"
            aria-selected={state === t.key}
            onClick={() => setState(t.key)}
            className={cn(
              'inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
              state === t.key ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
            )}
          >
            {t.label}
            {t.key === 'waiting' && waiting > 0 && (
              <span className={cn('rounded-full px-2 py-0.5 text-xs', state === t.key ? 'bg-white/20' : 'bg-amber-100 text-amber-800')}>{waiting}</span>
            )}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
        {rows === null ? (
          <div className="space-y-2 p-4" aria-busy="true" aria-label="Loading quotations">
            <div className="h-14 animate-pulse rounded-md bg-slate-100" />
            <div className="h-14 animate-pulse rounded-md bg-slate-100" />
          </div>
        ) : rows.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-slate-600">
            {state === 'waiting' ? 'Nothing is waiting to be checked.' : 'No quotations here yet.'}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100" aria-label="Quotations sent to Finance">
            {rows.map((q) => {
              const hasOffer = q.offerMonthlyTotal != null;
              return (
                <li
                  key={q.id}
                  className="grid grid-cols-1 gap-3 px-4 py-3 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.3fr)_auto] md:items-center"
                  data-testid="finance-quotation-row"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">{q.quotationNumber}</p>
                    <p className="text-xs text-slate-500">{fmtDate(q.quotationDate)}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{personName(q.student) || q.studentName}</p>
                    <p className="truncate text-xs text-slate-500">
                      {[q.student?.businessId, personName(q.lead) && `Parent ${personName(q.lead)}`].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <div className="tabular-nums">
                    <p className="text-xs text-slate-500">{amountDueLabel(q.registrationFee)}</p>
                    <p className="font-semibold text-slate-900">{money(q.currency, q.totalAmountDue)}</p>
                    <p className="text-xs text-slate-600">
                      {money(q.currency, hasOffer ? q.offerMonthlyTotal : q.normalMonthlyTotal)}/month
                      {hasOffer && <span className="ml-1 font-medium text-emerald-700">offer</span>}
                    </p>
                  </div>
                  <div className="min-w-0 text-xs text-slate-600">
                    <p className="break-words">Sent {fmtDate(q.sentToFinanceAt)} by {senderName(q.sentToFinanceBy)}</p>
                    <p className="mt-1">
                      <QuotationStateChip state={quotationState(q)} />
                      {q.financeAcceptedAt && <span className="ml-1">{fmtDate(q.financeAcceptedAt)} by {senderName(q.financeAcceptedBy)}</span>}
                    </p>
                    {quotationState(q) === 'RETURNED' && q.financeDecisionReason && <p className="mt-1 text-slate-700">{q.financeDecisionReason}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 md:justify-end">
                    {quotationState(q) === 'WAITING' && canVerify && (
                      <Link href="/finance/money-in/verify" className="inline-flex h-9 items-center rounded-md bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700">
                        Check payment
                      </Link>
                    )}
                    {q.invoices?.[0] && (
                      <Link href={`/finance/money-in/bills/${q.invoices[0].id}`} className="text-sm font-medium text-brand-700 hover:underline">
                        {q.invoices[0].businessId}
                      </Link>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="gap-1"
                      aria-label={`Download ${q.quotationNumber} as PDF`}
                      onClick={() => window.open(`/api/v1/quotations/${q.id}/pdf`, '_blank')}
                    >
                      <Download className="h-4 w-4" aria-hidden="true" /> PDF
                    </Button>
                  </div>
                  <QuotationReasons quotation={q} className="md:col-span-5" />
                </li>
              );
            })}
          </ul>
        )}
      </div>

    </div>
  );
}
