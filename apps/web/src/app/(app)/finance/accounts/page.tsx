import * as React from 'react';
import Link from 'next/link';
import { Banknote, Landmark } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeApi } from '@/lib/finance/api';
import { formatMoney } from '@/lib/finance/format';
import type { FinanceAccount } from '@/lib/finance/types';

import { CreateAccountButton } from '../components/CreateAccountButton';

export default async function AccountsPage({ searchParams }: { searchParams: { new?: string; inactive?: string } }) {
  const user = await getSession();
  const permissions: string[] = user?.permissions ?? [];
  const canManage = permissions.includes('finance.account.manage');
  const showInactive = searchParams.inactive === '1';

  const accounts = await financeApi.accounts();
  const visible = accounts.filter((a) => showInactive || a.status === 'ACTIVE');
  const inactiveCount = accounts.filter((a) => a.status === 'INACTIVE').length;

  const currencies = Array.from(new Set(visible.map((a) => a.currency)));

  return (
    <div className="space-y-8">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Accounts</h1>
          <p className="mt-1 text-sm text-slate-500">Bank and cash accounts. Balances are worked out from every recorded movement.</p>
        </div>
        {canManage && <CreateAccountButton defaultOpen={searchParams.new === '1'} />}
      </div>

      {visible.length === 0 && (
        <Card className="p-8 text-center">
          <h2 className="text-base font-medium text-slate-900">Add your first account</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
            Money in and out is recorded against an account, so start with the bank or cash box you use most.
          </p>
        </Card>
      )}

      {currencies.map((currency) => {
        const group = visible.filter((a) => a.currency === currency);
        const total = group.filter((a) => a.status === 'ACTIVE').reduce((sum, a) => sum + Number(a.balance), 0);
        return (
          <section key={currency} className="space-y-3" aria-label={`${currency} accounts`}>
            <div className="flex items-baseline justify-between">
              <h2 className="text-base font-medium text-slate-900">{currency} accounts</h2>
              <p className="text-sm text-slate-500">
                Total <span className="font-semibold text-slate-900">{formatMoney(total, currency)}</span>
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {group.map((a) => (
                <AccountCard key={a.id} account={a} />
              ))}
            </div>
          </section>
        );
      })}

      {inactiveCount > 0 && (
        <p className="text-sm text-slate-500">
          <Link href={showInactive ? '/finance/accounts' : '/finance/accounts?inactive=1'} className="font-medium text-brand-700 hover:underline">
            {showInactive ? 'Hide closed accounts' : `Show ${inactiveCount} closed account${inactiveCount === 1 ? '' : 's'}`}
          </Link>
        </p>
      )}
    </div>
  );
}

function AccountCard({ account }: { account: FinanceAccount }) {
  const Icon = account.type === 'BANK' ? Landmark : Banknote;
  const closed = account.status === 'INACTIVE';
  return (
    <Link href={`/finance/accounts/${account.id}`} className="block">
      <Card className="flex items-center gap-4 p-4 transition-colors hover:border-slate-300">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-900">{account.name}</p>
          <p className="truncate text-xs text-slate-500">
            {account.type === 'BANK' ? account.institution || 'Bank account' : 'Cash'}
            {closed && ' · Closed'}
          </p>
        </div>
        <p className="text-sm font-semibold text-slate-900">{formatMoney(account.balance, account.currency)}</p>
      </Card>
    </Link>
  );
}
