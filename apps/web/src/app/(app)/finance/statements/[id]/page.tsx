import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { getSession } from '@/lib/api/auth';
import { financeApi } from '@/lib/finance/api';
import { STATEMENT_STATUS_LABELS, formatDate } from '@/lib/finance/format';
import { cn } from '@/lib/utils';

import { StatementWorkspace } from '../../components/StatementWorkspace';
import { emptyIfRefused, missingPage } from '@/lib/errors/refused';

export default async function StatementPage({ params }: { params: { id: string } }) {
  const user = await getSession();
  const permissions: string[] = user?.permissions ?? [];

  let statement;
  try {
    statement = await financeApi.statement(params.id);
  } catch (e) {
    missingPage(e);
  }

  const account = await financeApi.account(statement.accountId);
  const canManage = permissions.includes('finance.reconciliation.manage');
  const suggestions =
    statement.status === 'IN_PROGRESS' && canManage ? await financeApi.suggestions(params.id).catch((e) => emptyIfRefused(e, [])) : [];

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/finance/accounts/${account.id}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {account.name}
        </Link>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">Reconcile {account.name}</h1>
            <p className="mt-1 text-sm text-slate-500">
              {formatDate(statement.periodStart)} to {formatDate(statement.periodEnd)} · Statement {statement.businessId}
            </p>
          </div>
          <span
            className={cn(
              'rounded-full px-3 py-1 text-xs font-semibold',
              statement.status === 'CLOSED' && 'bg-brand-100 text-brand-800',
              statement.status === 'PENDING_REVIEW' && 'bg-blue-100 text-blue-800',
              statement.status === 'IN_PROGRESS' && 'bg-slate-100 text-slate-700',
            )}
          >
            {STATEMENT_STATUS_LABELS[statement.status]}
          </span>
        </div>
      </div>

      <StatementWorkspace
        statement={statement}
        suggestions={suggestions}
        currency={account.currency}
        currentUserId={user?.id ?? ''}
        can={{
          manage: canManage,
          recordMissing: canManage && permissions.includes('finance.ledger.post'),
          adjust: canManage && permissions.includes('finance.ledger.reverse'),
          approve: permissions.includes('finance.reconciliation.approve'),
        }}
      />
    </div>
  );
}
