"use client";

import * as React from 'react';
import { BadgeCheck, CheckCircle2, Download } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { amountDueLabel, canFinanceAccept, senderName } from '@/lib/leads/quotation-rules';
import { fmtDate } from '@/lib/time';
import { cn } from '@/lib/utils';

import { acceptQuotationAction, financeQuotationsAction, type FinanceQuotationState } from '../actions';

const money = (currency: string, value: unknown) =>
  `${currency} ${Number(value ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const personName = (p: any) => [p?.firstName, p?.lastName].filter(Boolean).join(' ').trim();

const TABS: Array<{ key: FinanceQuotationState; label: string }> = [
  { key: 'waiting', label: 'Waiting to accept' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'all', label: 'All sent' },
];

/** Finance's list of sent quotations, with Accept after the payment screenshot is checked. */
export function FinanceQuotations({ canAccept }: { canAccept: boolean }) {
  const [state, setState] = React.useState<FinanceQuotationState>('waiting');
  const [rows, setRows] = React.useState<any[] | null>(null);
  const [waiting, setWaiting] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [accepting, setAccepting] = React.useState<any>(null);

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
            {state === 'waiting' ? 'Nothing is waiting. Every sent quotation has been accepted.' : 'No quotations here yet.'}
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
                    <p className="truncate">Sent {fmtDate(q.sentToFinanceAt)} by {senderName(q.sentToFinanceBy)}</p>
                    {q.paymentScreenshotShared && (
                      <p className="mt-0.5 inline-flex items-center gap-1 text-slate-700">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> Payment screenshot shared
                      </p>
                    )}
                    {q.financeAcceptedAt ? (
                      <p className="mt-1">
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800">
                          <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> Accepted
                        </span>
                        <span className="ml-1">{fmtDate(q.financeAcceptedAt)} by {senderName(q.financeAcceptedBy)}</span>
                      </p>
                    ) : (
                      <p className="mt-1">
                        <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-medium text-amber-800">Waiting to accept</span>
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 md:justify-end">
                    {canFinanceAccept(q, canAccept) && (
                      <Button size="sm" className="gap-1.5" onClick={() => setAccepting(q)}>
                        <BadgeCheck className="h-4 w-4" aria-hidden="true" /> Accept
                      </Button>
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
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {accepting && (
        <AcceptDialog
          quotation={accepting}
          onClose={() => setAccepting(null)}
          onAccepted={() => {
            setAccepting(null);
            load(state);
          }}
        />
      )}
    </div>
  );
}

function AcceptDialog({ quotation, onClose, onAccepted }: { quotation: any; onClose: () => void; onAccepted: () => void }) {
  const [checked, setChecked] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const hasOffer = quotation.offerMonthlyTotal != null;

  const accept = async () => {
    if (!checked || loading) return;
    setLoading(true);
    setError(null);
    const res = await acceptQuotationAction(quotation.id, true);
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onAccepted();
  };

  return (
    <Modal isOpen onClose={loading ? () => undefined : onClose} size="md">
      <h2 className="text-lg font-bold text-slate-900">Accept {quotation.quotationNumber}</h2>
      <p className="mt-1 text-sm text-slate-600">Check the payment screenshot against this quotation before you accept it.</p>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Student</dt>
          <dd className="mt-0.5 font-medium text-slate-900">{personName(quotation.student) || quotation.studentName}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{amountDueLabel(quotation.registrationFee)}</dt>
          <dd className="mt-0.5 font-semibold tabular-nums text-slate-900">{money(quotation.currency, quotation.totalAmountDue)}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Monthly fee</dt>
          <dd className="mt-0.5 tabular-nums text-slate-900">
            {money(quotation.currency, hasOffer ? quotation.offerMonthlyTotal : quotation.normalMonthlyTotal)}
            {hasOffer && <s className="ml-2 text-slate-500">{money(quotation.currency, quotation.normalMonthlyTotal)}</s>}
          </dd>
        </div>
      </dl>

      <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
        <input
          type="checkbox"
          className="mt-0.5 h-5 w-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
          checked={checked}
          onChange={(e) => setChecked(e.target.checked)}
        />
        <span className="text-sm">
          <span className="font-medium text-slate-900">I checked the payment screenshot</span>
          <span className="block text-slate-600">The amount paid matches this quotation.</span>
        </span>
      </label>

      <p className="mt-3 text-xs text-slate-500">Accepting cannot be undone.</p>
      {error && <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose} disabled={loading}>Cancel</Button>
        <Button onClick={accept} disabled={!checked || loading} aria-busy={loading} className="gap-1.5">
          <BadgeCheck className="h-4 w-4" aria-hidden="true" />
          {loading ? 'Accepting…' : 'Accept quotation'}
        </Button>
      </div>
    </Modal>
  );
}
