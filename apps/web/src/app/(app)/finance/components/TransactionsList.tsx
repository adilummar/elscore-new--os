import * as React from 'react';
import Link from 'next/link';

import { Card } from '@/components/ui/Card';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { TRANSACTION_TYPES, type TransactionRow, type TransactionStatus } from '@/lib/finance/reports';

const STATUS: Record<TransactionStatus, { label: string; className: string }> = {
  PENDING_VERIFICATION: { label: 'Pending verification', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
  PENDING_APPROVAL: { label: 'Pending approval', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
  APPROVED: { label: 'Approved', className: 'bg-sky-50 text-sky-800 ring-sky-200' },
  PAID: { label: 'Paid / received', className: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  REJECTED: { label: 'Rejected', className: 'bg-red-50 text-red-800 ring-red-200' },
  RETURNED: { label: 'Sent back', className: 'bg-orange-50 text-orange-800 ring-orange-200' },
  CANCELLED: { label: 'Cancelled', className: 'bg-slate-100 text-slate-700 ring-slate-200' },
  OVERDUE: { label: 'Overdue', className: 'bg-red-50 text-red-800 ring-red-200' },
  OPEN: { label: 'Not paid yet', className: 'bg-slate-50 text-slate-700 ring-slate-200' },
};

/** Bills and collections bring money in; every other type pays money out. */
const MONEY_IN = new Set(['revenue', 'collections']);

const typeLabel = (t: string) => TRANSACTION_TYPES.find((x) => x.value === t)?.label ?? t;

/** The records behind Home, newest first, each opening its own page. */
export function TransactionsList({ rows, more, heading }: { rows: TransactionRow[]; more: boolean; heading: string }) {
  return (
    <section aria-labelledby="tx-heading" className="space-y-3">
      <h2 id="tx-heading" className="text-base font-medium text-slate-900">
        Transactions <span className="text-sm font-normal text-slate-500">· {heading}</span>
      </h2>
      {rows.length === 0 ? (
        <Card className="p-5 text-sm text-slate-600">Nothing matches these filters. Try a longer period or another status.</Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">Date</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Type</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Record</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Account</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">Amount</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={`${r.type}-${r.id}`} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDate(r.date)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">{typeLabel(r.type)}</td>
                    <td className="max-w-[320px] px-4 py-3">
                      <Link href={r.href} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                        {r.title}
                      </Link>
                      <p className="truncate text-xs text-slate-500">
                        {r.reference} · {r.detail}
                      </p>
                    </td>
                    <td className="max-w-[200px] px-4 py-3" data-testid="tx-account">
                      {r.account ? (
                        <>
                          <span className="block text-xs text-slate-500">{MONEY_IN.has(r.type) ? 'Into' : 'From'}</span>
                          <span className={`block truncate ${r.account.endsWith('not confirmed yet') ? 'text-amber-800' : 'text-slate-700'}`} title={r.account}>{r.account}</span>
                        </>
                      ) : (
                        <span className="text-slate-400">{r.type === 'revenue' ? 'Bill only' : r.type === 'collections' ? 'Not stated' : 'Not paid yet'}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-900">{formatMoney(r.amount, r.currency)}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS[r.status].className}`}>{STATUS[r.status].label}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {more && <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">Showing the newest {rows.length}. Narrow the period, type or status to see the others.</p>}
        </Card>
      )}
    </section>
  );
}
