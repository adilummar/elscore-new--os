import * as React from 'react';
import Link from 'next/link';

import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { BORROWING_WORDS, type BorrowingRow } from '@/lib/finance/borrowing';
import { formatDate, formatMoney } from '@/lib/finance/format';
import type { FinanceAccount } from '@/lib/finance/types';
import { cn } from '@/lib/utils';

import { EditBorrowingDetailsButton, RecordRepaymentButton, ReverseMovementButton } from '../../components/BorrowingActions';
import { emptyIfRefused } from '@/lib/errors/refused';

const STATUS = {
  OPEN: { label: 'Open', tone: 'bg-amber-100 text-amber-800' },
  SETTLED: { label: 'Settled', tone: 'bg-brand-100 text-brand-800' },
  CANCELLED: { label: 'Cancelled', tone: 'bg-slate-100 text-slate-500' },
} as const;

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 text-sm text-slate-900">{children}</dd>
    </div>
  );
}

export default async function BorrowingDetailPage({ params }: { params: { id: string } }) {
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

  let b: BorrowingRow;
  let accounts: FinanceAccount[] = [];
  try {
    [b, accounts] = await Promise.all([
      financeApi.borrowing(params.id),
      access.canManageBorrowing ? financeApi.accounts({ status: 'ACTIVE' }).catch((e) => emptyIfRefused(e, [])) : Promise.resolve([]),
    ]);
  } catch (e) {
    return <ErrorState title="Couldn't load this record" description={e instanceof Error ? e.message : 'Try again in a moment.'} />;
  }

  const words = BORROWING_WORDS[b.direction];
  const back = `/finance/borrowing?direction=${b.direction}`;

  return (
    <div className="space-y-6">
      <div>
        <Link href={back} className="text-sm text-brand-700 hover:underline">← {words.list}</Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">
              {words.party} {b.partyName}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {b.businessId}
              <span className={cn('ml-3 rounded-full px-2 py-0.5 text-xs font-semibold', STATUS[b.status].tone)}>{STATUS[b.status].label}</span>
              {b.overdue && <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">Overdue</span>}
              {b.isOpeningBalance && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">Opening balance</span>}
            </p>
          </div>
          {access.canManageBorrowing && (
            <div className="flex flex-wrap gap-2">
              <EditBorrowingDetailsButton borrowing={b} />
              <RecordRepaymentButton borrowing={b} accounts={accounts} />
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-sm text-slate-500">{b.direction === 'BORROWED' ? 'Borrowed' : 'Lent'}</p>
          <p className="mt-1 text-xl font-semibold text-slate-900">{formatMoney(b.amount, b.currency)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-sm text-slate-500">{words.repay}</p>
          <p className="mt-1 text-xl font-semibold text-slate-900">{formatMoney(b.repaid, b.currency)}</p>
        </Card>
        <Card className={cn('p-4', b.overdue && 'border-red-300')}>
          <p className="text-sm text-slate-500">{words.owed}</p>
          <p className={cn('mt-1 text-xl font-semibold', b.overdue ? 'text-red-700' : 'text-slate-900')}>{formatMoney(b.outstanding, b.currency)}</p>
        </Card>
      </div>

      <Card className="p-5">
        <dl className="grid gap-5 sm:grid-cols-3">
          <Fact label="Started">{formatDate(b.startDate)}</Fact>
          <Fact label="Expected back">{b.expectedReturnDate ? formatDate(b.expectedReturnDate) : 'No date agreed'}</Fact>
          <Fact label="Contact">{b.partyContact || '—'}</Fact>
          <div className="sm:col-span-3">
            <Fact label="Notes">{b.notes ? <span className="whitespace-pre-line">{b.notes}</span> : '—'}</Fact>
          </div>
        </dl>
      </Card>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">History</h2>
        <p className="text-sm text-slate-500">Every movement stays here. A mistake is reversed, never deleted.</p>
        <ul className="space-y-2">
          {b.movements.map((m) => {
            const reversed = m.status === 'REVERSED';
            const label = m.kind === 'START' ? (b.isOpeningBalance ? 'Opening balance' : words.start) : words.repay;
            return (
              <li key={m.id} className={cn('flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-surface px-4 py-3', reversed && 'opacity-60')}>
                <div className="min-w-0">
                  <p className={cn('text-sm font-medium text-slate-900', reversed && 'line-through')}>
                    {label} · {formatMoney(m.amount, b.currency)}
                    {m.direction && (
                      <span className={cn('ml-2 text-xs font-semibold', m.direction === 'MONEY_IN' ? 'text-brand-700' : 'text-slate-600')}>
                        {m.direction === 'MONEY_IN' ? 'money in' : 'money out'}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatDate(m.date)}
                    {m.account ? (
                      <>
                        {' · '}
                        <Link href={`/finance/accounts/${m.account.id}`} className="text-brand-700 hover:underline">{m.account.name}</Link>
                      </>
                    ) : (
                      ' · no account (no money moved)'
                    )}
                    {m.paymentMethod && ` · ${m.paymentMethod}`}
                    {m.reference && ` · ref ${m.reference}`}
                    {m.ledgerEntry && ` · ${m.ledgerEntry.businessId}`}
                    {m.note && ` · ${m.note}`}
                  </p>
                  {reversed && (
                    <p className="mt-0.5 text-xs font-medium text-slate-600">
                      Reversed {m.reversedAt ? formatDate(m.reversedAt) : ''}: {m.reversalReason}
                    </p>
                  )}
                </div>
                {access.canManageBorrowing && <ReverseMovementButton borrowing={b} movement={m} />}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
