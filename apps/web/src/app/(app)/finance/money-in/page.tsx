import * as React from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { BILL_TYPE_LABELS, DEPARTMENT_LABELS, formatDate, formatMonth, formatMoney } from '@/lib/finance/format';
import type { BillFilterOptions } from '@/lib/finance/money-in';
import { listRange } from '@/lib/finance/period';

import { ListFilters } from '../components/ListFilters';
import { MoneyInTabs } from '../components/MoneyInTabs';
import { PaymentStatusChip } from '../components/StatusChip';
import { businessToday } from '@/lib/time';

const STATUS_FILTERS = [
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'UNPAID', label: 'Submitted' },
  { value: 'PARTIALLY_PAID', label: 'Part paid' },
  { value: 'PAID', label: 'Paid' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const NO_OPTIONS: BillFilterOptions = { products: [], creators: [], submitters: [], verifiers: [] };

interface SearchParams {
  status?: string;
  department?: string;
  month?: string;
  search?: string;
  period?: string;
  from?: string;
  to?: string;
  billType?: string;
  product?: string;
  createdBy?: string;
  cursor?: string;
}

/** The last twelve billing months and the next two, newest first. */
function billingMonths(now = businessToday()) {
  return Array.from({ length: 15 }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2 - i, 1));
    const value = d.toISOString().slice(0, 7);
    return { value, label: formatMonth(`${value}-01`) };
  });
}

export default async function MoneyInPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);
  const range = listRange(searchParams.period, searchParams.from, searchParams.to);

  const [page, queue, options] = await Promise.all([
    financeApi.bills({
      paymentStatus: searchParams.status,
      department: searchParams.department,
      billingMonth: searchParams.month,
      search: searchParams.search,
      billType: searchParams.billType,
      product: searchParams.product,
      createdBy: searchParams.createdBy,
      from: range.from,
      to: range.to,
      cursor: searchParams.cursor,
      limit: '25',
    }),
    access.canVerify ? financeApi.queue().catch(() => null) : Promise.resolve(null),
    financeApi.billFilterOptions().catch(() => NO_OPTIONS),
  ]);

  const waiting = queue?.data.length ?? 0;
  const filtered = ['search', 'status', 'department', 'month', 'period', 'billType', 'product', 'createdBy'].some((k) => searchParams[k as keyof SearchParams]);
  const nextHref = (() => {
    if (!page.pagination.nextCursor) return null;
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...searchParams, cursor: page.pagination.nextCursor })) if (v) q.set(k, v);
    return `/finance/money-in?${q.toString()}`;
  })();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Money in</h1>
          <p className="mt-1 text-sm text-slate-500">Bills and the payments against them.</p>
        </div>
        {access.canCreateBill && (
          <Link href="/finance/money-in/new" className="inline-flex h-10 items-center gap-1.5 rounded-md bg-brand-600 px-4 text-sm font-medium text-white shadow-sm hover:bg-brand-700">
            <Plus className="h-4 w-4" aria-hidden="true" />
            New bill
          </Link>
        )}
      </div>

      <MoneyInTabs active="bills" canReadPayments={access.canReadPayments} canVerify={access.canVerify} waiting={waiting} />

      <ListFilters
        label="Bill filters"
        searchLabel="Search"
        searchPlaceholder="Bill number, student or parent"
        dateLabel="Bill date"
        selects={[
          { name: 'status', label: 'Status', allLabel: 'All statuses', options: STATUS_FILTERS },
          { name: 'billType', label: 'Billing model', allLabel: 'All models', options: Object.entries(BILL_TYPE_LABELS).map(([value, label]) => ({ value, label })) },
          { name: 'product', label: 'Product or course', allLabel: 'All products', options: options.products.map((p) => ({ value: p, label: p })) },
          { name: 'createdBy', label: 'Created by', allLabel: 'Anyone', options: options.creators.map((c) => ({ value: c.id, label: c.name })) },
          ...(access.canFilterDepartments ? [{ name: 'department', label: 'Department', allLabel: 'All departments', options: Object.entries(DEPARTMENT_LABELS).map(([value, label]) => ({ value, label })) }] : []),
          { name: 'month', label: 'Billing month', allLabel: 'Any month', options: billingMonths() },
        ]}
      />

      {page.data.length === 0 ? (
        <Card className="p-8 text-center">
          <h2 className="text-base font-medium text-slate-900">No bills here</h2>
          <p className="mt-2 text-sm text-slate-500">
            {filtered
              ? 'Nothing matches those filters. Try a longer date range or clear a filter.'
              : access.canCreateBill
                ? 'Create the first bill to start collecting payments.'
                : 'Bills created by Sales and Academics appear here.'}
          </p>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-2.5">Bill</th>
                <th scope="col" className="px-4 py-2.5">Bill date</th>
                <th scope="col" className="px-4 py-2.5">Student</th>
                <th scope="col" className="px-4 py-2.5">For</th>
                <th scope="col" className="px-4 py-2.5 text-right">Owed</th>
                <th scope="col" className="px-4 py-2.5">Due</th>
                <th scope="col" className="px-4 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {page.data.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/60">
                  <td className="whitespace-nowrap px-4 py-3">
                    <Link href={`/finance/money-in/bills/${b.id}`} className="font-medium text-brand-700 hover:underline">{b.businessId}</Link>
                    <p className="text-xs text-slate-500">
                      {[b.sourceDepartment ? DEPARTMENT_LABELS[b.sourceDepartment] : null, b.billType ? BILL_TYPE_LABELS[b.billType] : null].filter(Boolean).join(' · ')}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                    {formatDate(b.createdAt)}
                    <span className="block max-w-[160px] truncate text-xs text-slate-500" title={b.creatorName}>by {b.creatorName}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-900">{b.student.name}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {b.productName}
                    {b.billingMonth && <span className="block text-xs text-slate-500">{formatMonth(b.billingMonth)}</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                    <span className="font-medium text-slate-900">{formatMoney(b.outstanding, b.currency)}</span>
                    <span className="block text-xs text-slate-500">of {formatMoney(b.total, b.currency)}</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{b.dueDate ? formatDate(b.dueDate) : '—'}</td>
                  <td className="px-4 py-3"><PaymentStatusChip status={b.paymentStatus} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {nextHref && (
        <div className="text-center">
          <Link href={nextHref} className="inline-flex h-10 items-center rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Next page</Link>
        </div>
      )}
    </div>
  );
}
