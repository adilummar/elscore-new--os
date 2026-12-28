import * as React from 'react';
import Link from 'next/link';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { DEPARTMENT_LABELS, formatDate, formatMoney } from '@/lib/finance/format';
import { RECEIPT_STATUS_LABELS, RECEIVED_INTO_LABELS } from '@/lib/finance/money-in';
import { billingMonthOptions, listRange } from '@/lib/finance/period';

import { ListFilters } from '../../components/ListFilters';
import { MoneyInTabs } from '../../components/MoneyInTabs';
import { ReceiptDownloadLink, ReceiptStatusChip } from '../../components/ReceiptBits';

interface SearchParams {
  search?: string;
  period?: string;
  from?: string;
  to?: string;
  status?: string;
  department?: string;
  month?: string;
  cursor?: string;
}

/** Every receipt issued for a verified bill payment, newest first. */
export default async function ReceiptsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);
  const range = listRange(searchParams.period, searchParams.from, searchParams.to);

  const [page, queue] = await Promise.all([
    financeApi.receipts({
      search: searchParams.search,
      status: searchParams.status,
      department: searchParams.department,
      billingMonth: searchParams.month,
      from: range.from,
      to: range.to,
      cursor: searchParams.cursor,
      limit: '25',
    }),
    access.canVerify ? financeApi.queue().catch(() => null) : Promise.resolve(null),
  ]);

  const filtered = ['search', 'period', 'status', 'department', 'month'].some((k) => searchParams[k as keyof SearchParams]);
  const nextHref = (() => {
    if (!page.pagination.nextCursor) return null;
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...searchParams, cursor: page.pagination.nextCursor })) if (v) q.set(k, v);
    return `/finance/money-in/receipts?${q.toString()}`;
  })();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Money in</h1>
        <p className="mt-1 text-sm text-slate-500">Bills and the payments against them.</p>
      </div>

      <MoneyInTabs active="receipts" canReadPayments={access.canReadPayments} canVerify={access.canVerify} waiting={queue?.data.length ?? 0} />

      <ListFilters
        label="Receipt filters"
        searchLabel="Search"
        searchPlaceholder="Receipt, bill, student, parent or reference"
        dateLabel="Receipt date"
        selects={[
          { name: 'status', label: 'Status', allLabel: 'All', options: Object.entries(RECEIPT_STATUS_LABELS).map(([value, label]) => ({ value, label })) },
          ...(access.canFilterDepartments ? [{ name: 'department', label: 'Source department', allLabel: 'All departments', options: Object.entries(DEPARTMENT_LABELS).map(([value, label]) => ({ value, label })) }] : []),
          { name: 'month', label: 'Billing month', allLabel: 'Any month', options: billingMonthOptions() },
        ]}
      />

      {page.data.length === 0 ? (
        <Card className="p-8 text-center">
          <h2 className="text-base font-medium text-slate-900">No receipts here</h2>
          <p className="mt-2 text-sm text-slate-500">
            {filtered ? 'Nothing matches those filters. Try a longer date range or clear a filter.' : 'A receipt is issued each time Finance verifies a payment.'}
          </p>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-2.5">Receipt</th>
                <th scope="col" className="px-4 py-2.5">Bill and student</th>
                <th scope="col" className="px-4 py-2.5">Payment</th>
                <th scope="col" className="px-4 py-2.5 text-right">Amount</th>
                <th scope="col" className="px-4 py-2.5">Verified</th>
                <th scope="col" className="px-4 py-2.5">Status</th>
                <th scope="col" className="px-4 py-2.5"><span className="sr-only">Download</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {page.data.map((r) => (
                <tr key={r.id} className="align-top hover:bg-slate-50/60">
                  <td className="whitespace-nowrap px-4 py-3">
                    <Link href={`/finance/money-in/bills/${r.bill.id}/receipts/${r.id}`} className="font-medium text-brand-700 hover:underline">{r.businessId}</Link>
                    <span className="block text-xs text-slate-500">{formatDate(r.generatedAt)}</span>
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/finance/money-in/bills/${r.bill.id}`} className="text-slate-900 hover:text-brand-700 hover:underline">{r.bill.businessId}</Link>
                    <span className="block text-xs text-slate-500">
                      {r.student.name}
                      {r.parentName && ` · Parent: ${r.parentName}`}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {r.payment.method}
                    {r.payment.receivedInto && <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">{RECEIVED_INTO_LABELS[r.payment.receivedInto]}</span>}
                    <span className="block text-xs text-slate-500">
                      Paid {formatDate(r.payment.paymentDate)}
                      {r.payment.transactionReference && ` · ${r.payment.transactionReference}`}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-900">{formatMoney(r.amount, r.currency)}</td>
                  <td className="px-4 py-3 text-slate-700">
                    {formatDate(r.payment.verifiedAt)}
                    {r.payment.verifiedByName && <span className="block max-w-[180px] truncate text-xs text-slate-500" title={r.payment.verifiedByName}>by {r.payment.verifiedByName}</span>}
                  </td>
                  <td className="px-4 py-3"><ReceiptStatusChip status={r.status} /></td>
                  <td className="px-2 py-1.5 text-right"><ReceiptDownloadLink id={r.id} label={r.businessId} compact /></td>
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
