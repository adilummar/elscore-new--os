import * as React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

import { getSession } from '@/lib/api/auth';
import { financeApi } from '@/lib/finance/api';
import { formatDate, formatMoney } from '@/lib/finance/format';

import { EntriesTable } from '../../components/EntriesTable';
import { NewTransferButton } from '../../components/NewTransferButton';
import { PendingTransfers } from '../../components/PendingTransfers';
import { RecordEntryButton } from '../../components/RecordEntryButton';

export default async function AccountDetailPage({ params }: { params: { id: string } }) {
  const user = await getSession();
  const permissions: string[] = user?.permissions ?? [];

  let account;
  try {
    account = await financeApi.account(params.id);
  } catch {
    notFound();
  }

  const [entries, pending, accounts] = await Promise.all([
    financeApi.entries(params.id),
    financeApi.transfers('PENDING_CONFIRMATION').catch(() => ({ data: [], pagination: { nextCursor: null, hasNextPage: false, limit: 20 } })),
    permissions.includes('finance.transfer.create') ? financeApi.accounts({ status: 'ACTIVE' }) : Promise.resolve([]),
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

      <section className="space-y-3" aria-label="Activity">
        <h2 className="text-base font-medium text-slate-900">Activity</h2>
        <EntriesTable accountId={params.id} initial={entries.data} initialCursor={entries.pagination.nextCursor} />
      </section>
    </div>
  );
}
