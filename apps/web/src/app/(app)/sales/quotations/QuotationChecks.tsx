"use client";

import * as React from 'react';
import Link from 'next/link';
import { Download } from 'lucide-react';

import { getQuotationBuilderAction, quotationsToVerifyAction, type HeadCheckState } from '@/app/(app)/leads/actions';
import { GenerateQuotationDialog } from '@/app/(app)/leads/[id]/components/GenerateQuotationDialog';
import { HeadCheckActions } from '@/app/(app)/leads/[id]/components/HeadCheckActions';
import { QuotationReasons } from '@/components/quotations/QuotationReasons';
import { QuotationStateChip } from '@/components/quotations/QuotationStateChip';
import { Button } from '@/components/ui/Button';
import { Pagination } from '@/components/ui/Pagination';
import { plainError } from '@/lib/errors/plain-error';
import { lastPage, usePage } from '@/lib/pagination';
import { OFFER_DURATION_LABELS, type OfferDuration } from '@/lib/leads/agreed-rates';
import { needsHead, amountDueLabel, quotationState, senderName } from '@/lib/leads/quotation-rules';
import { fmtIstDate } from '@/lib/time';
import { cn } from '@/lib/utils';

const money = (currency: string, value: unknown) => `${currency} ${Number(value ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const PAGE_SIZE = 20;
type Tab = HeadCheckState | 'ALL';
const TABS: Array<{ key: Tab; label: string; empty: string }> = [
  { key: 'PENDING', label: 'Unverified', empty: 'No quotation is waiting for you.' },
  { key: 'REJECTED', label: 'Rejected', empty: 'No rejected quotation is waiting for a correction.' },
  { key: 'APPROVED', label: 'Verified', empty: 'No verified quotations yet.' },
];
/** A counsellor waits for the answer instead of giving it. */
const OWN_TABS: typeof TABS = [
  { key: 'ALL', label: 'All', empty: 'No quotations yet.' },
  { key: 'PENDING', label: 'Unverified', empty: 'None is waiting for the Sales Head.' },
  { key: 'REJECTED', label: 'Rejected', empty: 'None was rejected.' },
  { key: 'APPROVED', label: 'Verified', empty: 'No verified quotations yet.' },
];

/** The Sales Head's list: every quotation Sales made, checked here before it can be used. With own, a counsellor's quotations and the answers. */
export function QuotationChecks({ own = false }: { own?: boolean }) {
  const tabs = own ? OWN_TABS : TABS;
  const [state, setState] = React.useState<Tab>(own ? 'ALL' : 'PENDING');
  const [rows, setRows] = React.useState<any[] | null>(null);
  const [waiting, setWaiting] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<{ quotation: any; student: any; lead: any } | null>(null);
  const latest = React.useRef(0);
  const [chosenPage, setPage] = usePage(state);
  const page = Math.min(chosenPage, lastPage(rows?.length ?? 0, PAGE_SIZE));
  const topRef = React.useRef<HTMLUListElement>(null);

  const load = React.useCallback(async (s: Tab) => {
    const ticket = ++latest.current;
    const res = await quotationsToVerifyAction(s === 'ALL' ? undefined : s, own).catch((e) => ({ ok: false as const, error: plainError(e, 'Could not load quotations.') }));
    if (ticket !== latest.current) return; // another tab was opened meanwhile
    setError(res.ok ? null : res.error);
    setRows(res.ok ? res.data.rows : []);
    if (res.ok) setWaiting(res.data.waiting);
  }, [own]);

  React.useEffect(() => {
    setRows(null);
    load(state);
  }, [load, state]);

  const edit = async (quotation: any) => {
    setError(null);
    try {
      const { student, lead, handedOver } = await getQuotationBuilderAction(quotation.studentId);
      if (handedOver) return setError('This student is with Mentoring. Reject the quotation with a reason, so the Mentor makes a new one.');
      setEditing({ quotation, student, lead });
    } catch {
      setError('Could not open the quotation. Try again.');
    }
  };

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Which quotations" className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={state === t.key}
            onClick={() => setState(t.key)}
            className={cn(
              'inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
              state === t.key ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
            )}
          >
            {t.label}
            {t.key === 'PENDING' && waiting > 0 && <span className={cn('rounded-full px-2 py-0.5 text-xs', state === t.key ? 'bg-white/20' : 'bg-amber-100 text-amber-800')}>{waiting}</span>}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {rows === null && <div className="h-24 animate-pulse rounded-lg bg-slate-100" aria-busy="true" aria-label="Loading quotations" />}
      {rows?.length === 0 && !error && (
        <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-600">{tabs.find((t) => t.key === state)?.empty}</p>
      )}

      {rows && rows.length > 0 && (
        <ul ref={topRef} className="scroll-mt-4 space-y-3">
          {rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((q) => {
            const offer = q.offerMonthlyTotal != null;
            return (
              <li key={q.id} data-testid="check-row" className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-col gap-4 md:flex-row md:justify-between">
                  <div className="min-w-0">
                    <Link href={`/leads/${q.leadId}?tab=finance`} className="font-semibold text-slate-900 hover:underline">{q.studentName}</Link>
                    <p className="mt-0.5 text-xs text-slate-600">{q.quotationNumber}, {fmtIstDate(q.quotationDate)}, by {senderName(q.creator)}</p>
                    <ul className="mt-3 space-y-1 text-sm text-slate-700">
                      {(q.lineItems ?? []).map((l: any) => (
                        <li key={l.id}>
                          {l.subjectName}: {Number(l.monthlyHours)} h a month at{' '}
                          {l.appliedOfferHourlyRate != null ? (
                            <><span className="font-medium text-emerald-700">{money(q.currency, l.appliedOfferHourlyRate)}</span> (normal {money(q.currency, l.originalHourlyRate)}){l.offerDuration && `, ${OFFER_DURATION_LABELS[l.offerDuration as OfferDuration].toLowerCase()}`}</>
                          ) : money(q.currency, l.originalHourlyRate)}
                        </li>
                      ))}
                    </ul>
                    {q.rateChanged && <p className="mt-2 text-sm font-medium text-amber-800">Changes the agreed rate</p>}
                    <QuotationReasons quotation={q} className="mt-2" />
                    {q.feeRemovedReason && <p className="mt-2 text-sm text-slate-700">Registration fee removed: {q.feeRemovedReason}</p>}
                    {q.headCheck === 'REJECTED' && q.headCheckReason && <p className="mt-2 text-sm text-red-800">{q.headCheckReason}</p>}
                  </div>
                  <div className="shrink-0 tabular-nums md:text-right">
                    <QuotationStateChip state={quotationState(q)} />
                    <p className="mt-2 text-xs text-slate-600">{amountDueLabel(q.registrationFee)}</p>
                    <p className="text-xl font-bold text-slate-900">{money(q.currency, q.totalAmountDue)}</p>
                    <p className="text-xs text-slate-600">{money(q.currency, offer ? q.offerMonthlyTotal : q.normalMonthlyTotal)} a month</p>
                    {offer && <p className="text-xs font-medium text-emerald-700">{money(q.currency, q.savingAmount)} off ({Number(q.savingPercentage).toFixed(1)}%)</p>}
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                  <HeadCheckActions quotation={q} leadId={q.leadId} onEdit={edit} onDone={() => load(state)} />
                  {!needsHead(q) && (
                    <Button size="sm" variant="ghost" className="gap-1" aria-label={`Download ${q.quotationNumber} as PDF`} onClick={() => window.open(`/api/v1/quotations/${q.id}/pdf`, '_blank')}>
                      <Download className="h-4 w-4" aria-hidden="true" /> PDF
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Pagination page={page} pageSize={PAGE_SIZE} total={rows?.length ?? 0} onChange={setPage} noun="quotations" topRef={topRef} />

      {editing && (
        <GenerateQuotationDialog
          student={editing.student}
          lead={editing.lead}
          quotation={editing.quotation}
          isOpen
          onClose={() => setEditing(null)}
          onSuccess={() => {
            setEditing(null);
            load(state);
          }}
        />
      )}
    </div>
  );
}
