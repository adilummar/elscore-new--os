import * as React from 'react';
import Link from 'next/link';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { formatMoney } from '@/lib/finance/format';
import { billingMonthOptions } from '@/lib/finance/period';
import { ADDITIONAL_BILL_LABELS, ENROLLMENT_LABELS, HOURS_LABELS } from '@/lib/finance/receivables';
import { cn } from '@/lib/utils';

import { ListFilters } from '../components/ListFilters';
import { RunAlertsButton } from '../components/StudentAccountActions';
import { AdditionalBillChip, HoursChip } from '../components/StudentBits';

interface SearchParams {
  search?: string;
  course?: string;
  /** Billing period: a month (YYYY-MM) or "custom" with from/to. */
  period?: string;
  from?: string;
  to?: string;
  paymentStatus?: string;
  hours?: string;
  additionalBill?: string;
  page?: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** A month gives its first and last day; a custom range needs both dates in order, or it filters nothing. */
function billingPeriod(period?: string, from?: string, to?: string): { from?: string; to?: string } {
  if (period && MONTH.test(period)) {
    const [y, m] = period.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: `${period}-01`, to: `${period}-${String(last).padStart(2, '0')}` };
  }
  if (period === 'custom' && from && to && DAY.test(from) && DAY.test(to) && from <= to) return { from, to };
  return {};
}

const PAYMENT_OPTIONS = [
  { value: 'UNPAID', label: 'Submitted' },
  { value: 'PARTIALLY_PAID', label: 'Partially paid' },
  { value: 'PAID', label: 'Paid' },
  { value: 'OVERDUE', label: 'Overdue' },
];

export default async function StudentsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canStudentAccounts) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see student accounts</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }

  const range = billingPeriod(searchParams.period, searchParams.from, searchParams.to);
  const [page, options] = await Promise.all([
    financeApi.studentAccounts({
      search: searchParams.search,
      course: searchParams.course,
      paymentStatus: searchParams.paymentStatus,
      hours: searchParams.hours,
      additionalBill: searchParams.additionalBill,
      periodFrom: range.from,
      periodTo: range.to,
      page: searchParams.page,
      pageSize: '25',
    }),
    financeApi.studentAccountFilterOptions().catch(() => ({ courses: [] as string[] })),
  ]);

  const filtered = ['search', 'course', 'period', 'paymentStatus', 'hours', 'additionalBill'].some((k) => searchParams[k as keyof SearchParams]);
  const link = (n: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...searchParams, page: String(n) })) if (v) q.set(k, v);
    return `/finance/students?${q.toString()}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Students</h1>
          <p className="mt-1 text-sm text-slate-500">Each student&apos;s bills, verified payments and hours in one place. Students who need attention come first.</p>
        </div>
        {access.canRunAlerts && <RunAlertsButton />}
      </div>

      <ListFilters
        label="Student account filters"
        searchLabel="Search"
        searchPlaceholder="Student name, student ID or parent"
        dateLabel="Billing period"
        anyDateLabel="Any period"
        periods={[...billingMonthOptions(), { value: 'custom', label: 'Custom range' }]}
        selects={[
          { name: 'course', label: 'Course / subject', allLabel: 'All courses', options: options.courses.map((c) => ({ value: c, label: c })) },
          { name: 'paymentStatus', label: 'Bill payment status', allLabel: 'All', options: PAYMENT_OPTIONS },
          { name: 'hours', label: 'Hour balance', allLabel: 'All', options: Object.entries(HOURS_LABELS).map(([value, label]) => ({ value, label })) },
          { name: 'additionalBill', label: 'Additional bill', allLabel: 'All', options: Object.entries(ADDITIONAL_BILL_LABELS).map(([value, label]) => ({ value, label })) },
        ]}
      />

      {page.data.length === 0 ? (
        <Card className="p-8 text-center">
          <h2 className="text-base font-medium text-slate-900">{filtered ? 'Nothing matches' : 'No students with bills yet'}</h2>
          <p className="mt-2 text-sm text-slate-500">{filtered ? 'Try a different billing period or clear a filter.' : 'Students appear here once a bill has been created for them.'}</p>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
          <table className="w-full min-w-[960px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-2.5">Student</th>
                <th scope="col" className="px-4 py-2.5 text-right">Billed</th>
                <th scope="col" className="px-4 py-2.5 text-right">Collected</th>
                <th scope="col" className="px-4 py-2.5 text-right">Owes</th>
                <th scope="col" className="px-4 py-2.5">Hours</th>
                <th scope="col" className="px-4 py-2.5">Additional bill</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {page.data.map((s) => (
                <tr key={s.id} className="align-top hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <Link href={`/finance/students/${s.id}`} className="font-medium text-brand-700 hover:underline">{s.name}</Link>
                    <span className="block text-xs text-slate-500">
                      {s.businessId} · {ENROLLMENT_LABELS[s.enrollmentState]}
                    </span>
                    {s.parentName && <span className="block text-xs text-slate-500">Parent: {s.parentName}</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                    {s.totals.map((t) => <span key={t.currency} className="block">{formatMoney(t.billed, t.currency)}</span>)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                    {s.totals.map((t) => <span key={t.currency} className="block">{formatMoney(t.collected, t.currency)}</span>)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                    {s.totals.every((t) => Number(t.outstanding) === 0) ? (
                      <span className="text-slate-500">Nothing</span>
                    ) : (
                      s.totals
                        .filter((t) => Number(t.outstanding) > 0)
                        .map((t) => <span key={t.currency} className={cn('block font-medium', s.overdue ? 'text-red-700' : 'text-slate-900')}>{formatMoney(t.outstanding, t.currency)}</span>)
                    )}
                    {s.overdue && <span className="block text-xs font-medium text-red-700">Overdue</span>}
                  </td>
                  <td className="px-4 py-3">
                    <HoursChip hours={s.hours} />
                    {Number(s.hours.purchased) + Number(s.hours.consumed) > 0 && (
                      <span className="mt-0.5 block text-xs tabular-nums text-slate-500">{Number(s.hours.consumed)}h used of {Number(s.hours.purchased)}h</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <AdditionalBillChip status={s.hours.additionalBill} />
                    {Number(s.hours.uncovered) > 0 && <span className="mt-0.5 block text-xs tabular-nums text-red-700">{Number(s.hours.uncovered)}h not billed</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-between text-sm text-slate-500">
        <span>{page.pagination.total} student{page.pagination.total === 1 ? '' : 's'}</span>
        <div className="flex gap-2">
          {page.pagination.page > 1 && <Link href={link(page.pagination.page - 1)} className="inline-flex h-10 items-center rounded-md border border-slate-300 px-4 font-medium text-slate-700 hover:bg-slate-50">Previous</Link>}
          {page.pagination.hasNextPage && <Link href={link(page.pagination.page + 1)} className="inline-flex h-10 items-center rounded-md border border-slate-300 px-4 font-medium text-slate-700 hover:bg-slate-50">Next</Link>}
        </div>
      </div>
    </div>
  );
}
