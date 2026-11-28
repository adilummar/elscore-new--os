import * as React from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { DEPARTMENT_LABELS, formatDate, formatMonth, formatMoney } from '@/lib/finance/format';

import { PaymentStatusChip } from '../components/StatusChip';

const STATUS_FILTERS = [
  { value: '', label: 'All bills' },
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'UNPAID', label: 'Unpaid' },
  { value: 'PARTIALLY_PAID', label: 'Part paid' },
  { value: 'PAID', label: 'Paid' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

interface SearchParams {
  status?: string;
  department?: string;
  month?: string;
  search?: string;
  cursor?: string;
}

export default async function MoneyInPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  const [page, queue] = await Promise.all([
    financeApi.bills({
      paymentStatus: searchParams.status,
      department: searchParams.department,
      billingMonth: searchParams.month,
      search: searchParams.search,
      cursor: searchParams.cursor,
      limit: '25',
    }),
    access.canVerify ? financeApi.queue().catch(() => null) : Promise.resolve(null),
  ]);

  const waiting = queue?.data.length ?? 0;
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
        <div className="flex gap-2">
          {access.canVerify && (
            <Link
              href="/finance/money-in/verify"
              className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Verify payments
              {waiting > 0 && <span className="rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-800">{waiting}</span>}
            </Link>
          )}
          {access.canCreateBill && (
            <Link href="/finance/money-in/new" className="inline-flex h-10 items-center gap-1.5 rounded-md bg-brand-600 px-4 text-sm font-medium text-white shadow-sm hover:bg-brand-700">
              <Plus className="h-4 w-4" aria-hidden="true" />
              New bill
            </Link>
          )}
        </div>
      </div>

      <form method="get" className="flex flex-wrap items-center gap-3" role="search">
        <input
          type="search"
          name="search"
          defaultValue={searchParams.search ?? ''}
          placeholder="Search by bill number or student"
          aria-label="Search bills"
          className="h-10 w-full max-w-xs rounded-md border border-slate-300 bg-surface px-3 text-sm placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
        <select name="status" defaultValue={searchParams.status ?? ''} aria-label="Status" className="h-10 rounded-md border border-slate-300 bg-surface px-3 text-sm">
          {STATUS_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
        </select>
        <select name="department" defaultValue={searchParams.department ?? ''} aria-label="Department" className="h-10 rounded-md border border-slate-300 bg-surface px-3 text-sm">
          <option value="">All departments</option>
          <option value="SALES">Sales</option>
          <option value="ACADEMICS">Academics</option>
        </select>
        <input type="month" name="month" defaultValue={searchParams.month ?? ''} aria-label="Billing month" className="h-10 rounded-md border border-slate-300 bg-surface px-3 text-sm" />
        <button type="submit" className="h-10 rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Apply</button>
        {(searchParams.search || searchParams.status || searchParams.department || searchParams.month) && (
          <Link href="/finance/money-in" className="text-sm font-medium text-brand-700 hover:underline">Clear</Link>
        )}
      </form>

      {page.data.length === 0 ? (
        <Card className="p-8 text-center">
          <h2 className="text-base font-medium text-slate-900">No bills here</h2>
          <p className="mt-2 text-sm text-slate-500">
            {searchParams.search || searchParams.status || searchParams.department || searchParams.month
              ? 'Nothing matches those filters.'
              : access.canCreateBill
                ? 'Create the first bill to start collecting payments.'
                : 'Bills created by Sales and Academics appear here.'}
          </p>
        </Card>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Bill</th>
                <th className="px-4 py-2.5">Student</th>
                <th className="hidden px-4 py-2.5 md:table-cell">For</th>
                <th className="px-4 py-2.5 text-right">Owed</th>
                <th className="hidden px-4 py-2.5 sm:table-cell">Due</th>
                <th className="px-4 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {page.data.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/60">
                  <td className="whitespace-nowrap px-4 py-3">
                    <Link href={`/finance/money-in/bills/${b.id}`} className="font-medium text-brand-700 hover:underline">{b.businessId}</Link>
                    <p className="text-xs text-slate-500">{b.sourceDepartment ? DEPARTMENT_LABELS[b.sourceDepartment] : ''}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-900">{b.student.name}</td>
                  <td className="hidden px-4 py-3 text-slate-600 md:table-cell">
                    {b.productName}
                    {b.billingMonth && <span className="block text-xs text-slate-500">{formatMonth(b.billingMonth)}</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <span className="font-medium text-slate-900">{formatMoney(b.outstanding, b.currency)}</span>
                    <span className="block text-xs text-slate-500">of {formatMoney(b.total, b.currency)}</span>
                  </td>
                  <td className="hidden whitespace-nowrap px-4 py-3 text-slate-600 sm:table-cell">{b.dueDate ? formatDate(b.dueDate) : '—'}</td>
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
