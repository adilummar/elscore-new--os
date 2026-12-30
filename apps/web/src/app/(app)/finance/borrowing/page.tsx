import * as React from 'react';
import Link from 'next/link';

import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { BORROWING_WORDS, type BorrowingRow, type BorrowingState, type BorrowingSummarySide } from '@/lib/finance/borrowing';
import { formatDate, formatMoney } from '@/lib/finance/format';
import type { Currency, FinanceAccount } from '@/lib/finance/types';
import { cn } from '@/lib/utils';

import { NewBorrowingButton } from '../components/BorrowingActions';
import { emptyIfRefused } from '@/lib/errors/refused';

const STATUS: Record<BorrowingState, { label: string; tone: string }> = {
  OPEN: { label: 'Open', tone: 'bg-amber-100 text-amber-800' },
  SETTLED: { label: 'Settled', tone: 'bg-brand-100 text-brand-800' },
  CANCELLED: { label: 'Cancelled', tone: 'bg-slate-100 text-slate-500' },
};

function moneyList(m: Partial<Record<Currency, string>>) {
  const parts = (Object.entries(m) as Array<[Currency, string]>).filter(([, v]) => Number(v) !== 0).map(([c, v]) => formatMoney(v, c));
  return parts.length ? parts.join(' · ') : formatMoney(0, 'AED');
}

function SummaryCard({ title, side, href, active }: { title: string; side: BorrowingSummarySide; href: string; active: boolean }) {
  return (
    <Link href={href} className={cn('block rounded-lg border bg-surface p-4 transition-colors hover:border-brand-400', active ? 'border-brand-500 ring-1 ring-brand-500' : 'border-slate-200')}>
      <p className="text-sm font-medium text-slate-500">{title}</p>
      <p className="mt-1 text-xl font-semibold text-slate-900">{moneyList(side.outstanding)}</p>
      <p className="mt-1 text-xs text-slate-500">
        {side.openCount} open
        {side.overdueCount > 0 && <span className="ml-2 font-medium text-red-700">· {side.overdueCount} overdue ({moneyList(side.overdue)})</span>}
      </p>
    </Link>
  );
}

export default async function BorrowingPage({ searchParams }: { searchParams: { direction?: string; status?: string; search?: string } }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);
  if (!access.canReadBorrowing) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see borrowing and lending</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }

  const direction = searchParams.direction === 'LENT' ? 'LENT' : 'BORROWED';
  const status = searchParams.status === 'ALL' ? undefined : searchParams.status === 'SETTLED' || searchParams.status === 'CANCELLED' ? searchParams.status : 'OPEN';
  const statusKey = searchParams.status === 'ALL' ? 'ALL' : status;
  const search = searchParams.search?.trim() || undefined;

  let rows: BorrowingRow[];
  let summary: Awaited<ReturnType<typeof financeApi.borrowingSummary>>;
  let accounts: FinanceAccount[] = [];
  try {
    [rows, summary, accounts] = await Promise.all([
      financeApi.borrowings({ direction, status, search }),
      financeApi.borrowingSummary(),
      access.canManageBorrowing ? financeApi.accounts({ status: 'ACTIVE' }).catch((e) => emptyIfRefused(e, [])) : Promise.resolve([]),
    ]);
  } catch (e) {
    return <ErrorState title="Couldn't load borrowing and lending" description={e instanceof Error ? e.message : 'Try again in a moment.'} />;
  }

  const link = (p: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const merged = { direction, status: statusKey, search, ...p };
    for (const [k, v] of Object.entries(merged)) if (v) q.set(k, v);
    return `/finance/borrowing?${q.toString()}`;
  };
  const words = BORROWING_WORDS[direction];
  const filters = [
    { key: 'OPEN', name: 'Open' },
    { key: 'SETTLED', name: 'Settled' },
    { key: 'CANCELLED', name: 'Cancelled' },
    { key: 'ALL', name: 'All' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Borrowing &amp; lending</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Money the company borrowed (we owe it back) or lent (they owe it back). It is never counted as income or an expense, so it does not change profit.
          </p>
        </div>
        {access.canManageBorrowing && <NewBorrowingButton accounts={accounts} defaultDirection={direction} />}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <SummaryCard title="We owe" side={summary.weOwe} href={link({ direction: 'BORROWED' })} active={direction === 'BORROWED'} />
        <SummaryCard title="Owed to us" side={summary.owedToUs} href={link({ direction: 'LENT' })} active={direction === 'LENT'} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex gap-4 text-sm" aria-label="Filter by status">
          {filters.map((f) => (
            <Link key={f.key} href={link({ status: f.key })} className={cn('font-medium', statusKey === f.key ? 'text-brand-700' : 'text-slate-500 hover:text-slate-700')}>
              {f.name}
            </Link>
          ))}
        </nav>
        <form action="/finance/borrowing" className="flex gap-2">
          <input type="hidden" name="direction" value={direction} />
          {statusKey && <input type="hidden" name="status" value={statusKey} />}
          <label className="sr-only" htmlFor="borrowing-search">Search by name</label>
          <input
            id="borrowing-search"
            name="search"
            defaultValue={search}
            placeholder="Search by name"
            className="h-9 w-56 rounded-md border border-slate-300 bg-surface px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </form>
      </div>

      {rows.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          {search ? `Nothing matches “${search}”.` : direction === 'BORROWED' ? 'Nothing borrowed here.' : 'Nothing lent here.'}
        </Card>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/finance/borrowing/${r.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-surface px-4 py-3 hover:border-brand-400">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">
                    {r.partyName}
                    <span className={cn('ml-3 rounded-full px-2 py-0.5 text-xs font-semibold', STATUS[r.status].tone)}>{STATUS[r.status].label}</span>
                    {r.overdue && <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">Overdue</span>}
                    {r.isOpeningBalance && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">Opening balance</span>}
                  </p>
                  <p className="text-xs text-slate-500">
                    {r.businessId} · {formatMoney(r.amount, r.currency)} on {formatDate(r.startDate)}
                    {r.expectedReturnDate && ` · expected back ${formatDate(r.expectedReturnDate)}`}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold text-slate-900">{formatMoney(r.outstanding, r.currency)}</p>
                  <p className="text-xs text-slate-500">{r.status === 'OPEN' ? words.owed.toLowerCase() : `${words.repay.toLowerCase()} ${formatMoney(r.repaid, r.currency)}`}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
