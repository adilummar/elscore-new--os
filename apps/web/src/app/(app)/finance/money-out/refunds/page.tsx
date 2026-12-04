import * as React from 'react';
import Link from 'next/link';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { formatDate, formatMoney } from '@/lib/finance/format';
import type { RefundRow, RefundState } from '@/lib/finance/refunds';
import { cn } from '@/lib/utils';

import { RefundDecision } from '../../components/RefundActions';

const STATUS: Record<RefundState, { label: string; tone: string }> = {
  REQUESTED: { label: 'To approve', tone: 'bg-amber-100 text-amber-800' },
  APPROVED: { label: 'Approved', tone: 'bg-blue-100 text-blue-800' },
  REJECTED: { label: 'Rejected', tone: 'bg-slate-100 text-slate-500' },
  CANCELLED: { label: 'Withdrawn', tone: 'bg-slate-100 text-slate-500' },
};

function payLabel(r: RefundRow) {
  if (r.status !== 'APPROVED' || !r.expense) return null;
  if (r.expense.paymentStatus === 'PAID') return { text: 'Paid out', tone: 'text-brand-700' };
  if (r.expense.paymentStatus === 'PARTIALLY_PAID') return { text: `${formatMoney(r.expense.remaining, r.currency)} still to pay`, tone: 'text-amber-700' };
  if (r.expense.paymentStatus === 'CANCELLED') return { text: 'Payment cancelled', tone: 'text-slate-500' };
  return { text: 'Waiting to be paid', tone: 'text-amber-700' };
}

export default async function RefundsPage({ searchParams }: { searchParams: { status?: string } }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);
  if (!access.canReadRefunds) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see refunds</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }
  const refunds = await financeApi.refunds({ status: searchParams.status });
  const filters = [
    { key: '', name: 'All' },
    { key: 'REQUESTED', name: 'To approve' },
    { key: 'APPROVED', name: 'Approved' },
    { key: 'REJECTED', name: 'Rejected' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Refunds</h1>
        <p className="mt-1 text-sm text-slate-500">Money given back from a verified payment. Ask for one from the bill. Once approved it shows up in Expenses, where it is paid.</p>
      </div>

      <nav className="flex gap-4 text-sm" aria-label="Filter refunds">
        {filters.map((f) => (
          <Link
            key={f.key}
            href={f.key ? `/finance/money-out/refunds?status=${f.key}` : '/finance/money-out/refunds'}
            className={cn('font-medium', (searchParams.status ?? '') === f.key ? 'text-brand-700' : 'text-slate-500 hover:text-slate-700')}
          >
            {f.name}
          </Link>
        ))}
      </nav>

      {refunds.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">No refunds here.</Card>
      ) : (
        <ul className="space-y-3">
          {refunds.map((r) => {
            const pay = payLabel(r);
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-surface px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">
                    {r.student.name} · {formatMoney(r.amount, r.currency)}
                    <span className={cn('ml-3 rounded-full px-2 py-0.5 text-xs font-semibold', STATUS[r.status].tone)}>{STATUS[r.status].label}</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {r.businessId} · from {r.collection.businessId} on{' '}
                    <Link href={`/finance/money-in/bills/${r.bill.id}`} className="text-brand-700 hover:underline">{r.bill.businessId}</Link> · asked {formatDate(r.requestedAt)} · {r.reason}
                    {r.decisionNote && ` · ${r.decisionNote}`}
                  </p>
                  {pay && r.expense && (
                    <p className={cn('mt-0.5 text-xs font-medium', pay.tone)}>
                      {pay.text}{' · '}
                      <Link href={`/finance/money-out/${r.expense.id}`} className="underline">{r.expense.businessId}</Link>
                    </p>
                  )}
                </div>
                <RefundDecision refund={r} currentUserId={user?.id ?? ''} canDecide={access.canDecideRefund} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
