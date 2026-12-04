import * as React from 'react';
import Link from 'next/link';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { formatMoney, formatPeriod } from '@/lib/finance/format';
import { PERIODS, listRange } from '@/lib/finance/period';

import { ListFilters } from '../../../components/ListFilters';
import { PayrollNav } from '../../../components/PayrollNav';
import { PAYROLL_PAYMENT_LABELS, RUN_STATUS_LABELS, RunChip, RunPaymentChip } from '../../../components/PayrollStatus';

interface SearchParams {
  search?: string;
  /** Payroll period: "month", "prev-month", "quarter" or "custom" with from/to; a plain YYYY-MM still works. */
  period?: string;
  from?: string;
  to?: string;
  department?: string;
  status?: string;
  payment?: string;
  page?: string;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const PERIOD_PRESETS = PERIODS.filter((p) => ['month', 'prev-month', 'quarter', 'year', 'custom'].includes(p.value));
const PAYMENT_FILTERS = ['UNPAID', 'PARTIALLY_PAID', 'PAID', 'NOTHING_TO_PAY'] as const;

function periodMonths(sp: SearchParams): { periodFrom?: string; periodTo?: string } {
  if (sp.period && MONTH.test(sp.period)) return { periodFrom: sp.period, periodTo: sp.period };
  const range = listRange(sp.period, sp.from, sp.to);
  return { periodFrom: range.from?.slice(0, 7), periodTo: range.to?.slice(0, 7) };
}

export default async function PayrollRecordsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canReadPayroll) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see payroll</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }

  const months = periodMonths(searchParams);
  const [page, options] = await Promise.all([
    financeApi.payrollRecords({
      ...months,
      search: searchParams.search,
      department: searchParams.department,
      status: searchParams.status,
      paymentStatus: searchParams.payment,
      page: searchParams.page,
      pageSize: '25',
    }),
    financeApi.payrollRecordFilterOptions().catch(() => ({ departments: [] })),
  ]);

  const filtered = ['search', 'period', 'department', 'status', 'payment'].some((k) => searchParams[k as keyof SearchParams]);
  const link = (n: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...searchParams, page: String(n) })) if (v) q.set(k, v);
    return `/finance/money-out/payroll/records?${q.toString()}`;
  };
  const scopeText =
    months.periodFrom && months.periodTo
      ? months.periodFrom === months.periodTo
        ? formatPeriod(months.periodFrom)
        : `${formatPeriod(months.periodFrom)} to ${formatPeriod(months.periodTo)}`
      : 'all months';

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold text-slate-900">Payroll</h1>
        <p className="text-sm text-slate-500">Each employee&apos;s pay for each month: gross, deductions, advance taken back, net pay and what has been paid.</p>
        <PayrollNav current="records" canRuns={access.canReadPayroll} canTerms={access.canSetSalaryTerms || access.canReadPayroll} canAdvances={access.canReadAdvances || access.canRequestAdvance} />
      </div>

      <ListFilters
        label="Employee pay filters"
        searchLabel="Employee"
        searchPlaceholder="Name or employee number (EMP-0001)"
        dateLabel="Payroll period"
        anyDateLabel="All months"
        periods={PERIOD_PRESETS}
        selects={[
          { name: 'department', label: 'Department', allLabel: 'All', options: options.departments.map((d) => ({ value: d.id, label: d.name })) },
          { name: 'status', label: 'Payroll status', allLabel: 'Any', options: Object.entries(RUN_STATUS_LABELS).map(([value, label]) => ({ value, label })) },
          { name: 'payment', label: 'Payment status', allLabel: 'Any', options: PAYMENT_FILTERS.map((value) => ({ value, label: PAYROLL_PAYMENT_LABELS[value] })) },
        ]}
      />

      {page.totals.length > 0 && (
        <section aria-labelledby="payroll-totals" className="space-y-2">
          <h2 id="payroll-totals" className="text-sm font-medium text-slate-700">
            Totals for {scopeText}
            {filtered && <span className="font-normal text-slate-500">, matching the filters</span>}
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {page.totals.map((t) => (
              <React.Fragment key={t.currency}>
                <Tile label={`Net pay (${t.currency})`} value={formatMoney(t.netPay, t.currency)} hint="Includes months not finalized yet" />
                <Tile label={`Paid (${t.currency})`} value={formatMoney(t.paid, t.currency)} />
                <Tile label={`Unpaid salary (${t.currency})`} value={formatMoney(t.outstanding, t.currency)} alert={Number(t.outstanding) > 0} hint="Finalized but not yet paid" />
              </React.Fragment>
            ))}
          </div>
        </section>
      )}

      {page.data.length === 0 ? (
        <Card className="p-8 text-center">
          <h2 className="text-base font-medium text-slate-900">{filtered ? 'Nothing matches' : 'No payroll yet'}</h2>
          <p className="mt-2 text-sm text-slate-500">{filtered ? 'Try another month or clear a filter.' : 'Prepare a month under Pay runs to see each employee here.'}</p>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-2.5">Employee</th>
                <th scope="col" className="px-4 py-2.5">Period</th>
                <th scope="col" className="px-4 py-2.5 text-right">Gross</th>
                <th scope="col" className="px-4 py-2.5 text-right">Deductions</th>
                <th scope="col" className="px-4 py-2.5 text-right">Advance</th>
                <th scope="col" className="px-4 py-2.5 text-right">Net pay</th>
                <th scope="col" className="px-4 py-2.5 text-right">Paid</th>
                <th scope="col" className="px-4 py-2.5">Payroll status</th>
                <th scope="col" className="px-4 py-2.5">Payment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {page.data.map((r) => (
                <tr key={r.id} className="align-top hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <Link href={`/finance/money-out/payroll/employees/${r.employeeId}`} className="font-medium text-brand-700 hover:underline">{r.employeeName}</Link>
                    <span className="block text-xs tabular-nums text-slate-500">{r.employeeNumber} · {r.department}</span>
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/finance/money-out/payroll/${r.runId}`} className="text-slate-700 hover:underline">{formatPeriod(r.period)}</Link>
                    <span className="block text-xs tabular-nums text-slate-500">{r.runNumber}</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">{formatMoney(r.gross, r.currency)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">{Number(r.deductions) > 0 ? `−${formatMoney(r.deductions, r.currency)}` : formatMoney(r.deductions, r.currency)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">{Number(r.advanceRecovery) > 0 ? `−${formatMoney(r.advanceRecovery, r.currency)}` : formatMoney(r.advanceRecovery, r.currency)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-900">{formatMoney(r.netPay, r.currency)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                    <span className="text-slate-700">{formatMoney(r.paid, r.currency)}</span>
                    {Number(r.remaining) > 0 && <span className="block text-xs text-red-700">{formatMoney(r.remaining, r.currency)} left</span>}
                  </td>
                  <td className="px-4 py-3"><RunChip run={{ status: r.runStatus }} /></td>
                  <td className="px-4 py-3">
                    <RunPaymentChip status={r.paymentStatus} />
                    {r.expenseId && Number(r.remaining) > 0 && (
                      <Link href={`/finance/money-out/${r.expenseId}`} className="mt-1 block text-xs font-medium text-brand-700 hover:underline">Pay</Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-between text-sm text-slate-500">
        <span className="tabular-nums">{page.pagination.total} record{page.pagination.total === 1 ? '' : 's'}</span>
        <div className="flex gap-2">
          {page.pagination.page > 1 && <Link href={link(page.pagination.page - 1)} className="inline-flex h-10 items-center rounded-md border border-slate-300 px-4 font-medium text-slate-700 hover:bg-slate-50">Previous</Link>}
          {page.pagination.hasNextPage && <Link href={link(page.pagination.page + 1)} className="inline-flex h-10 items-center rounded-md border border-slate-300 px-4 font-medium text-slate-700 hover:bg-slate-50">Next</Link>}
        </div>
      </div>
    </div>
  );
}

function Tile({ label, value, hint, alert }: { label: string; value: string; hint?: string; alert?: boolean }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-surface p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${alert ? 'text-red-700' : 'text-slate-900'}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
