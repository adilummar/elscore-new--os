import * as React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight, CheckCircle2 } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { formatDate, formatMoney, greeting } from '@/lib/finance/format';
import { financeApi } from '@/lib/finance/api';
import type { StatementSummaryRow, Transfer } from '@/lib/finance/types';

interface InboxItem {
  key: string;
  title: string;
  detail: string;
  amount?: string;
  href: string;
  action: string;
}

/** A failed read should not take the whole page down; the section just shows nothing. */
async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

function transferItem(t: Transfer): InboxItem {
  const route = `${t.source?.name ?? 'Account'} to ${t.destination?.name ?? 'account'}`;
  const sourceCurrency = t.source?.currency ?? 'AED';
  return {
    key: `transfer-${t.id}`,
    title: t.approvedBy ? 'Confirm transfer' : 'Transfer waiting',
    detail: `${route} · ${formatDate(t.transferDate)}`,
    amount: formatMoney(t.amountSent, sourceCurrency),
    href: `/finance/accounts/${t.sourceAccountId}`,
    action: 'Open',
  };
}

function statementItem(s: StatementSummaryRow, canApprove: boolean): InboxItem {
  const pending = s.status === 'PENDING_REVIEW';
  return {
    key: `statement-${s.id}`,
    title: pending ? 'Review reconciliation' : 'Reconciliation in progress',
    detail: `${s.account.name} · ${formatDate(s.periodStart)} to ${formatDate(s.periodEnd)}`,
    href: `/finance/statements/${s.id}`,
    action: pending && canApprove ? 'Review' : 'Open',
  };
}

export default async function FinanceHomePage() {
  const user = await getSession();
  const permissions: string[] = user?.permissions ?? [];
  const access = financeAccess(permissions);
  // Sales and Academics have no Finance home; their work starts at Money in.
  if (!access.canDashboard) redirect(access.canSeeBills ? '/finance/money-in' : access.canReceivables ? '/finance/receivables' : '/finance/students');
  const canReadAccounts = permissions.includes('finance.account.read');
  const canApproveRecon = permissions.includes('finance.reconciliation.approve');

  const waiting = access.canVerify ? await safe(() => financeApi.queue(), { data: [], pagination: { nextCursor: null, hasNextPage: false, limit: 50 } }) : null;
  const paymentItems: InboxItem[] = (waiting?.data ?? []).slice(0, 5).map((s) => ({
    key: `payment-${s.id}`,
    title: s.billChanged ? 'Verify payment (bill was edited)' : 'Verify payment',
    detail: `${[s.invoice.student.firstName, s.invoice.student.lastName].filter(Boolean).join(' ')} · ${s.invoice.businessId} · ${s.paymentMethod}`,
    amount: formatMoney(s.amountReceived, s.currency),
    href: '/finance/money-in/verify',
    action: 'Review',
  }));
  const morePayments = Math.max(0, (waiting?.data.length ?? 0) - paymentItems.length);

  const [summary, accounts, transfers, pendingReview, inProgress] = canReadAccounts
    ? await Promise.all([
        safe(() => financeApi.summary(), null),
        safe(() => financeApi.accounts({ status: 'ACTIVE' }), []),
        safe(() => financeApi.transfers('PENDING_CONFIRMATION'), { data: [], pagination: { nextCursor: null, hasNextPage: false, limit: 20 } }),
        safe(() => financeApi.statements('PENDING_REVIEW'), []),
        safe(() => financeApi.statements('IN_PROGRESS'), []),
      ])
    : [null, [], { data: [], pagination: { nextCursor: null, hasNextPage: false, limit: 20 } }, [], []];

  const inbox: InboxItem[] = [
    ...paymentItems,
    ...(morePayments > 0
      ? [{ key: 'more-payments', title: `${morePayments} more payment${morePayments === 1 ? '' : 's'} waiting`, detail: 'See the full list', href: '/finance/money-in/verify', action: 'Open' }]
      : []),
    ...pendingReview.map((s) => statementItem(s, canApproveRecon)),
    ...transfers.data.map(transferItem),
    ...inProgress.map((s) => statementItem(s, canApproveRecon)),
  ];

  return (
    <div className="space-y-8">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">{greeting()}</h1>
          <p className="mt-1 text-sm text-slate-500">Here&apos;s what needs you in Finance today.</p>
        </div>
        {permissions.includes('finance.account.manage') && (
          <Link
            href="/finance/accounts?new=1"
            className="inline-flex h-10 items-center rounded-md bg-brand-600 px-4 text-sm font-medium text-white shadow-sm hover:bg-brand-700"
          >
            New account
          </Link>
        )}
      </div>

      <section aria-labelledby="inbox-heading" className="space-y-3">
        <h2 id="inbox-heading" className="flex items-center gap-2 text-base font-medium text-slate-900">
          Needs your action
          {inbox.length > 0 && <span className="rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-800">{inbox.length}</span>}
        </h2>

        {inbox.length === 0 ? (
          <Card className="flex items-center gap-3 p-5 text-sm text-slate-600">
            <CheckCircle2 className="h-5 w-5 text-brand-600" aria-hidden="true" />
            You&apos;re all caught up. Nothing is waiting on you.
          </Card>
        ) : (
          <ul className="space-y-2">
            {inbox.map((item) => (
              <li key={item.key}>
                <Link
                  href={item.href}
                  className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-surface px-4 py-3 transition-colors hover:border-slate-300 hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">{item.title}</p>
                    <p className="truncate text-sm text-slate-500">{item.detail}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-4">
                    {item.amount && <span className="text-sm font-medium text-slate-900">{item.amount}</span>}
                    <span className="inline-flex items-center gap-1 text-sm font-medium text-brand-700">
                      {item.action}
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {canReadAccounts && (
        <section aria-labelledby="cash-heading" className="space-y-3">
          <h2 id="cash-heading" className="text-base font-medium text-slate-900">Cash and bank</h2>
          {summary && summary.totals.length > 0 ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {summary.totals.map((t) => (
                <Card key={t.currency} className="p-5">
                  <p className="text-sm text-slate-500">Total {t.currency}</p>
                  <p className="mt-1 text-2xl font-semibold text-slate-900">{formatMoney(t.total, t.currency)}</p>
                </Card>
              ))}
              <Link href="/finance/accounts" className="block">
                <Card className="h-full p-5 transition-colors hover:border-slate-300">
                  <p className="text-sm text-slate-500">Active accounts</p>
                  <p className="mt-1 text-2xl font-semibold text-slate-900">{accounts.length}</p>
                  <p className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-brand-700">
                    View accounts <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </p>
                </Card>
              </Link>
            </div>
          ) : (
            <Card className="p-5 text-sm text-slate-600">
              No accounts yet. {permissions.includes('finance.account.manage') ? 'Add your first bank or cash account to get started.' : 'A Finance Manager can add the first account.'}
            </Card>
          )}
        </section>
      )}
    </div>
  );
}
