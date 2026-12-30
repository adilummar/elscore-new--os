import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { getSession } from '@/lib/api/auth';
import { financeApi } from '@/lib/finance/api';
import { RECONCILIATION_LABELS, SOURCE_LABELS, STATEMENT_STATUS_LABELS, formatDate, formatMoney } from '@/lib/finance/format';
import { PERIODS, listRange } from '@/lib/finance/period';

import { EntriesTable } from '../../components/EntriesTable';
import { ListFilters } from '../../components/ListFilters';
import { NewTransferButton } from '../../components/NewTransferButton';
import { PendingTransfers } from '../../components/PendingTransfers';
import { RecordEntryButton } from '../../components/RecordEntryButton';
import { emptyIfRefused, missingPage } from '@/lib/errors/refused';

interface SearchParams {
  period?: string;
  from?: string;
  to?: string;
  direction?: string;
  source?: string;
  reconciliation?: string;
}

const DIRECTIONS = [
  { value: 'MONEY_IN', label: 'Money in' },
  { value: 'MONEY_OUT', label: 'Money out' },
];

export default async function AccountDetailPage({ params, searchParams }: { params: { id: string }; searchParams: SearchParams }) {
  const user = await getSession();
  const permissions: string[] = user?.permissions ?? [];

  let account;
  try {
    account = await financeApi.account(params.id);
  } catch (e) {
    missingPage(e);
  }

  const range = listRange(searchParams.period, searchParams.from, searchParams.to);
  const entryFilters = Object.fromEntries(
    Object.entries({ from: range.from, to: range.to, direction: searchParams.direction, sourceModule: searchParams.source, reconciliation: searchParams.reconciliation }).filter(
      (kv): kv is [string, string] => !!kv[1],
    ),
  );

  const [entries, pending, accounts, statements] = await Promise.all([
    financeApi.entries(params.id, undefined, 25, entryFilters),
    financeApi.transfers('PENDING_CONFIRMATION').catch((e) => emptyIfRefused(e, { data: [], pagination: { nextCursor: null, hasNextPage: false, limit: 20 } })),
    permissions.includes('finance.transfer.create') ? financeApi.accounts({ status: 'ACTIVE' }) : Promise.resolve([]),
    financeApi.accountStatements(params.id).catch((e) => emptyIfRefused(e, [])),
  ]);

  const mine = pending.data.filter((t) => t.sourceAccountId === params.id || t.destinationAccountId === params.id);
  const others = accounts.filter((a) => a.id !== params.id);
  const closed = account.status === 'INACTIVE';

  return (
    <div className="space-y-8">
      <div>
        <Link href="/finance/accounts" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Accounts
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">{account.name}</h1>
            <p className="mt-1 text-sm text-slate-500">
              {account.type === 'BANK' ? account.institution || 'Bank account' : 'Cash'} · {account.currency}
              {closed && account.closingBalance !== null && ` · Closed with ${formatMoney(account.closingBalance, account.currency)}`}
            </p>
          </div>
          <div className="flex gap-2">
            {permissions.includes('finance.ledger.post') && <RecordEntryButton account={account} />}
            {permissions.includes('finance.transfer.create') && <NewTransferButton from={account} others={others} />}
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-surface p-6">
        <p className="text-sm text-slate-500">Balance</p>
        <p className="mt-1 text-3xl font-semibold text-slate-900">{formatMoney(account.balance, account.currency)}</p>
        <p className="mt-1 text-xs text-slate-500">Opened with {formatMoney(account.openingBalance, account.currency)} on {formatDate(account.openingBalanceDate)}</p>
      </div>

      <PendingTransfers
        transfers={mine}
        currentUserId={user?.id ?? ''}
        canConfirm={permissions.includes('finance.transfer.create')}
        canApprove={permissions.includes('finance.transfer.approve')}
      />

      <section className="space-y-3" aria-label="Reconciliation">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-medium text-slate-900">Bank reconciliation</h2>
          {permissions.includes('finance.reconciliation.manage') && (
            <Link href={`/finance/accounts/${params.id}/reconcile/new`} className="text-sm font-medium text-brand-700 hover:underline">
              Import a statement
            </Link>
          )}
        </div>
        {statements.length === 0 ? (
          <p className="text-sm text-slate-500">No statements yet. Import your bank statement to check that this account agrees with the bank.</p>
        ) : (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-surface">
            {statements.map((st) => (
              <li key={st.id}>
                <Link href={`/finance/statements/${st.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-slate-50">
                  <span className="font-medium text-slate-900">{formatDate(st.periodStart)} to {formatDate(st.periodEnd)}</span>
                  <span className="text-slate-500">{STATEMENT_STATUS_LABELS[st.status]}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="activity-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="activity-heading" className="text-base font-medium text-slate-900">Activity</h2>
          <Link href={`/finance/accounts/transfers?account=${params.id}`} className="text-sm font-medium text-brand-700 hover:underline">Transfers for this account</Link>
        </div>
        <ListFilters
          label="Activity filters"
          dateLabel="Date"
          periods={PERIODS}
          selects={[
            { name: 'direction', label: 'Money in / out', allLabel: 'Both', options: DIRECTIONS },
            { name: 'source', label: 'Source module', allLabel: 'All', options: Object.entries(SOURCE_LABELS).map(([value, label]) => ({ value, label })) },
            { name: 'reconciliation', label: 'Reconciliation', allLabel: 'Any', options: Object.entries(RECONCILIATION_LABELS).map(([value, label]) => ({ value, label })) },
          ]}
        />
        <EntriesTable accountId={params.id} initial={entries.data} initialCursor={entries.pagination.nextCursor} filters={entryFilters} />
      </section>
    </div>
  );
}
