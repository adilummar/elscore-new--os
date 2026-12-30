import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeApi } from '@/lib/finance/api';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { PERIODS, listRange } from '@/lib/finance/period';
import type { Transfer } from '@/lib/finance/types';
import { cn } from '@/lib/utils';

import { ListFilters } from '../../components/ListFilters';
import { PendingTransfers } from '../../components/PendingTransfers';
import { emptyIfRefused } from '@/lib/errors/refused';

interface SearchParams {
  search?: string;
  period?: string;
  from?: string;
  to?: string;
  status?: string;
  account?: string;
  cursor?: string;
}

/** Transfer statuses in the client's words (Module 9). */
const STATUS: Record<Transfer['status'], { label: string; tone: string }> = {
  PENDING_CONFIRMATION: { label: 'Pending confirmation', tone: 'bg-amber-50 text-amber-800 ring-amber-600/20' },
  COMPLETED: { label: 'Completed', tone: 'bg-brand-50 text-brand-800 ring-brand-600/20' },
  CANCELLED: { label: 'Cancelled', tone: 'bg-slate-50 text-slate-500 ring-slate-500/20' },
};

export default async function TransfersPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSession();
  const permissions: string[] = user?.permissions ?? [];
  if (!permissions.includes('finance.account.read')) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see transfers</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }

  const range = listRange(searchParams.period, searchParams.from, searchParams.to);
  const scope = { accountId: searchParams.account, from: range.from, to: range.to, search: searchParams.search };
  const [page, waiting, accounts] = await Promise.all([
    financeApi.transfers({ ...scope, status: searchParams.status, cursor: searchParams.cursor, limit: '25' }),
    // The ones waiting on someone, with their buttons, unless the list is already narrowed to another status.
    !searchParams.status || searchParams.status === 'PENDING_CONFIRMATION'
      ? financeApi.transfers({ ...scope, status: 'PENDING_CONFIRMATION', limit: '50' }).catch((e) => emptyIfRefused(e, null))
      : Promise.resolve(null),
    financeApi.accounts().catch((e) => emptyIfRefused(e, [])),
  ]);

  const filtered = ['search', 'period', 'status', 'account'].some((k) => searchParams[k as keyof SearchParams]);
  const nextHref = page.pagination.nextCursor
    ? `/finance/accounts/transfers?${new URLSearchParams(Object.entries({ ...searchParams, cursor: page.pagination.nextCursor }).filter(([, v]) => v) as [string, string][]).toString()}`
    : null;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/finance/accounts" className="inline-flex min-h-[40px] items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Accounts
        </Link>
        <h1 className="text-2xl font-semibold text-slate-900">Transfers</h1>
        <p className="mt-1 text-sm text-slate-500">
          Money moved between El Score&apos;s own accounts. A transfer is not income or an expense, and it is Completed only once both sides are confirmed.
        </p>
      </div>

      <ListFilters
        label="Transfer filters"
        searchLabel="Search"
        searchPlaceholder="Transfer number or reference"
        dateLabel="Transfer date"
        periods={PERIODS}
        selects={[
          { name: 'status', label: 'Transfer status', allLabel: 'Any', options: Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label })) },
          {
            name: 'account',
            label: 'Account',
            allLabel: 'All accounts',
            options: accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})${a.status === 'INACTIVE' ? ' · inactive' : ''}` })),
          },
        ]}
      />

      {waiting && waiting.data.length > 0 && (
        <PendingTransfers
          transfers={waiting.data}
          currentUserId={user?.id ?? ''}
          canConfirm={permissions.includes('finance.transfer.create')}
          canApprove={permissions.includes('finance.transfer.approve')}
        />
      )}

      <section aria-labelledby="transfer-list" className="space-y-3">
        <h2 id="transfer-list" className="text-base font-medium text-slate-900">All transfers</h2>
        {page.data.length === 0 ? (
          <Card className="p-8 text-center">
            <h3 className="text-base font-medium text-slate-900">{filtered ? 'Nothing matches' : 'No transfers yet'}</h3>
            <p className="mt-2 text-sm text-slate-500">{filtered ? 'Try a longer date range or clear a filter.' : 'Start a transfer from an account page.'}</p>
          </Card>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-2.5">Transfer</th>
                  <th scope="col" className="px-4 py-2.5">From and to</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Sent</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Received</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Charges</th>
                  <th scope="col" className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {page.data.map((t) => {
                  const from = t.source?.currency ?? 'AED';
                  const to = t.destination?.currency ?? from;
                  const s = STATUS[t.status];
                  return (
                    <tr key={t.id} className="align-top">
                      <td className="px-4 py-3">
                        <span className="block font-medium tabular-nums text-slate-900">{t.businessId}</span>
                        <span className="block text-xs text-slate-500">
                          {formatDate(t.transferDate)}
                          {t.reference && ` · ref ${t.reference}`}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <span className="flex flex-wrap items-center gap-1">
                          <Link href={`/finance/accounts/${t.sourceAccountId}`} className="text-brand-700 hover:underline">{t.source?.name ?? 'Account'}</Link>
                          <ArrowRight className="h-3.5 w-3.5 text-slate-400" aria-label="to" />
                          <Link href={`/finance/accounts/${t.destinationAccountId}`} className="text-brand-700 hover:underline">{t.destination?.name ?? 'Account'}</Link>
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-900">{formatMoney(t.amountSent, from)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-900">
                        {formatMoney(t.amountReceived, to)}
                        {from !== to && t.exchangeRate && <span className="block text-xs text-slate-500">Rate {Number(t.exchangeRate)}</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">{Number(t.chargesAmount) > 0 ? formatMoney(t.chargesAmount, from) : 'None'}</td>
                      <td className="px-4 py-3">
                        <span className={cn('inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset', s.tone)}>{s.label}</span>
                        {t.status === 'PENDING_CONFIRMATION' && t.approvedBy && <span className="mt-1 block text-xs text-slate-500">Approved</span>}
                        {t.status === 'COMPLETED' && t.completedAt && <span className="mt-1 block text-xs text-slate-500">Confirmed {formatDate(t.completedAt)}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {nextHref && (
        <div className="text-center">
          <Link href={nextHref} className="inline-flex h-10 items-center rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Next page</Link>
        </div>
      )}
    </div>
  );
}
