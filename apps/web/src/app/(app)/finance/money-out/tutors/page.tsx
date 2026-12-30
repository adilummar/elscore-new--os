import * as React from 'react';
import Link from 'next/link';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { formatMoney, formatPeriod } from '@/lib/finance/format';
import { PERIODS, listRange } from '@/lib/finance/period';

import { ListFilters } from '../../components/ListFilters';
import { PrepareTutorPayments } from '../../components/PrepareTutorPayments';
import { TutorStatusChip } from '../../components/TutorBits';
import { emptyIfRefused } from '@/lib/errors/refused';

interface SearchParams {
  search?: string;
  /** Payment period: "month", "prev-month" or "custom" with from/to; a plain YYYY-MM still works. */
  period?: string;
  from?: string;
  to?: string;
  /** One status covering review and payment, see STATUS_FILTERS. */
  status?: string;
  subject?: string;
  grade?: string;
  eligibility?: string;
  department?: string;
  page?: string;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const PERIOD_PRESETS = PERIODS.filter((p) => ['month', 'prev-month', 'custom'].includes(p.value));

/** Review states go to the API as status, payment states as paymentStatus (those are finalized statements). */
const STATUS_FILTERS: Array<{ value: string; label: string; query: Record<string, string> }> = [
  { value: 'PENDING_REVIEW', label: 'Pending finance review', query: { status: 'PENDING_REVIEW' } },
  { value: 'RETURNED', label: 'Sent back', query: { status: 'RETURNED' } },
  { value: 'UNPAID', label: 'Finalized, not paid', query: { paymentStatus: 'UNPAID' } },
  { value: 'PARTIALLY_PAID', label: 'Partially paid', query: { paymentStatus: 'PARTIALLY_PAID' } },
  { value: 'PAID', label: 'Paid', query: { paymentStatus: 'PAID' } },
  { value: 'CANCELLED', label: 'Cancelled', query: { status: 'CANCELLED' } },
];

const ELIGIBILITY = [
  { value: 'ELIGIBLE', label: 'Has eligible classes' },
  { value: 'NOT_ELIGIBLE', label: 'Has classes not eligible' },
  { value: 'UNDER_REVIEW', label: 'Has classes under review (no rate yet)' },
];

/** The payment-period months a filter covers. */
function periodMonths(sp: SearchParams): { periodFrom?: string; periodTo?: string } {
  if (sp.period && MONTH.test(sp.period)) return { periodFrom: sp.period, periodTo: sp.period };
  const range = listRange(sp.period, sp.from, sp.to);
  return { periodFrom: range.from?.slice(0, 7), periodTo: range.to?.slice(0, 7) };
}

export default async function TutorPaymentsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canTutorPayments) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see tutor payments</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }

  const canRead = access.canReviewTutorPayments || Boolean(user?.permissions?.includes('finance.tutor-payment.read'));
  const months = periodMonths(searchParams);
  const scope = { ...months, search: searchParams.search, department: searchParams.department };
  const statusQuery = STATUS_FILTERS.find((s) => s.value === searchParams.status)?.query ?? {};

  const [page, summary, options] = canRead
    ? await Promise.all([
        financeApi.tutorStatements({
          ...scope,
          ...statusQuery,
          subject: searchParams.subject,
          grade: searchParams.grade,
          eligibility: searchParams.eligibility,
          page: searchParams.page,
          pageSize: '25',
        }),
        financeApi.tutorPaySummary(scope).catch((e) => emptyIfRefused(e, [])),
        financeApi.tutorPayFilterOptions().catch(() => ({ subjects: [], grades: [], departments: [] })),
      ])
    : [null, [], { subjects: [], grades: [], departments: [] }];

  const now = new Date();
  const defaultPeriod = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const filtered = ['search', 'period', 'status', 'subject', 'grade', 'eligibility', 'department'].some((k) => searchParams[k as keyof SearchParams]);
  const link = (n: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...searchParams, page: String(n) })) if (v) q.set(k, v);
    return `/finance/money-out/tutors?${q.toString()}`;
  };
  /** Same period and tutor filters, one status. */
  const statusLink = (status: string) => {
    const q = new URLSearchParams();
    for (const k of ['search', 'period', 'from', 'to', 'department'] as const) if (searchParams[k]) q.set(k, searchParams[k] as string);
    q.set('status', status);
    return `/finance/money-out/tutors?${q.toString()}`;
  };
  const scopeText =
    months.periodFrom && months.periodTo
      ? months.periodFrom === months.periodTo
        ? formatPeriod(months.periodFrom)
        : `${formatPeriod(months.periodFrom)} to ${formatPeriod(months.periodTo)}`
      : 'All months';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Tutor payments</h1>
        <p className="mt-1 text-sm text-slate-500">Each tutor&apos;s monthly pay, worked out from verified classes. Finalizing a statement sends it to Expenses to be paid.</p>
      </div>

      {access.canPrepareTutorPayments && <PrepareTutorPayments defaultPeriod={defaultPeriod} />}

      {page && (
        <>
          <ListFilters
            label="Tutor payment filters"
            searchLabel="Tutor"
            searchPlaceholder="Name, email or tutor ID (EMP-0001)"
            dateLabel="Payment period"
            anyDateLabel="All months"
            periods={PERIOD_PRESETS}
            selects={[
              { name: 'status', label: 'Status', allLabel: 'Any status', options: STATUS_FILTERS.map(({ value, label }) => ({ value, label })) },
              { name: 'subject', label: 'Subject', allLabel: 'All subjects', options: options.subjects.map((s) => ({ value: s, label: s })) },
              { name: 'grade', label: 'Grade', allLabel: 'All grades', options: options.grades.map((g) => ({ value: g, label: g })) },
              { name: 'eligibility', label: 'Eligibility', allLabel: 'Any', options: ELIGIBILITY },
              { name: 'department', label: 'Department / team', allLabel: 'All', options: options.departments.map((d) => ({ value: d.id, label: d.name })) },
            ]}
          />

          {summary.length > 0 && (
            <section aria-labelledby="tutor-pay-totals" className="space-y-2">
              <h2 id="tutor-pay-totals" className="text-sm font-medium text-slate-700">
                Totals for {scopeText}
                <span className="font-normal text-slate-500">{(searchParams.search || searchParams.department) && ', matching tutor filters'}</span>
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {summary.map((s) => (
                  <React.Fragment key={s.currency}>
                    <Tile label={`In review (${s.currency})`} value={formatMoney(s.inReview, s.currency)} hint="Not final yet" href={statusLink('PENDING_REVIEW')} />
                    <Tile label={`Payable (${s.currency})`} value={formatMoney(s.payable, s.currency)} hint="Finalized statements" />
                    <Tile label={`Paid (${s.currency})`} value={formatMoney(s.paid, s.currency)} href={statusLink('PAID')} />
                    <Tile label={`Outstanding (${s.currency})`} value={formatMoney(s.outstanding, s.currency)} alert={Number(s.outstanding) > 0} href={statusLink('UNPAID')} />
                  </React.Fragment>
                ))}
              </div>
            </section>
          )}

          {page.data.length === 0 ? (
            <Card className="p-8 text-center">
              <h2 className="text-base font-medium text-slate-900">{filtered ? 'Nothing matches' : 'No statements yet'}</h2>
              <p className="mt-2 text-sm text-slate-500">{filtered ? 'Try another month or clear a filter.' : 'Prepare a month to build the first statements.'}</p>
            </Card>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
              <table className="w-full min-w-[820px] text-sm">
                <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">Tutor</th>
                    <th scope="col" className="px-4 py-2.5">Period</th>
                    <th scope="col" className="px-4 py-2.5 text-right">Hours</th>
                    <th scope="col" className="px-4 py-2.5 text-right">To pay</th>
                    <th scope="col" className="px-4 py-2.5 text-right">Paid</th>
                    <th scope="col" className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {page.data.map((s) => (
                    <tr key={s.id} className="align-top hover:bg-slate-50/60">
                      <td className="px-4 py-3">
                        <Link href={`/finance/money-out/tutors/${s.id}`} className="font-medium text-brand-700 hover:underline">{s.tutorName}</Link>
                        <span className="block text-xs tabular-nums text-slate-500">
                          {[s.tutorCode, s.tutorDepartment, s.businessId].filter(Boolean).join(' · ')}
                        </span>
                        {s.needAttention > 0 && (
                          <span className="block text-xs font-medium text-red-700">{s.needAttention} class{s.needAttention === 1 ? '' : 'es'} not eligible</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{formatPeriod(s.period)}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-600">{Number(s.eligibleHours)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-900">{formatMoney(s.totalAmount, s.currency)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                        {s.expense ? (
                          <>
                            <span className="text-slate-700">{formatMoney(s.expense.amountPaid, s.currency)}</span>
                            {Number(s.expense.remaining) > 0 && s.expense.paymentStatus !== 'CANCELLED' && (
                              <span className="block text-xs text-slate-500">{formatMoney(s.expense.remaining, s.currency)} left</span>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-500">Not final</span>
                        )}
                      </td>
                      <td className="px-4 py-3"><TutorStatusChip statement={s} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex items-center justify-between text-sm text-slate-500">
            <span className="tabular-nums">{page.pagination.total} statement{page.pagination.total === 1 ? '' : 's'}</span>
            <div className="flex gap-2">
              {page.pagination.page > 1 && <Link href={link(page.pagination.page - 1)} className="inline-flex h-10 items-center rounded-md border border-slate-300 px-4 font-medium text-slate-700 hover:bg-slate-50">Previous</Link>}
              {page.pagination.hasNextPage && <Link href={link(page.pagination.page + 1)} className="inline-flex h-10 items-center rounded-md border border-slate-300 px-4 font-medium text-slate-700 hover:bg-slate-50">Next</Link>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Tile({ label, value, hint, href, alert }: { label: string; value: string; hint?: string; href?: string; alert?: boolean }) {
  const body = (
    <>
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${alert ? 'text-red-700' : 'text-slate-900'}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </>
  );
  return href ? (
    <Link href={href} className="block rounded-lg border border-slate-200 bg-surface p-4 hover:border-brand-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40">{body}</Link>
  ) : (
    <div className="rounded-lg border border-slate-200 bg-surface p-4">{body}</div>
  );
}
