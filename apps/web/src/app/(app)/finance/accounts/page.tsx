import * as React from 'react';
import Link from 'next/link';
import { ArrowLeftRight, Banknote, Landmark } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeApi } from '@/lib/finance/api';
import { formatMoney } from '@/lib/finance/format';
import type { FinanceAccount } from '@/lib/finance/types';

import { CreateAccountButton } from '../components/CreateAccountButton';
import { ListFilters } from '../components/ListFilters';

interface SearchParams {
  new?: string;
  search?: string;
  status?: string;
  type?: string;
  currency?: string;
  country?: string;
}

export default async function AccountsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSession();
  const permissions: string[] = user?.permissions ?? [];
  const canManage = permissions.includes('finance.account.manage');

  // Every account, for the filter choices; the list itself narrows by the filters.
  const all = await financeApi.accounts();
  const text = searchParams.search?.trim().toLowerCase();
  const visible = all.filter(
    (a) =>
      (!searchParams.status || a.status === searchParams.status) &&
      (!searchParams.type || a.type === searchParams.type) &&
      (!searchParams.currency || a.currency === searchParams.currency) &&
      (!searchParams.country || (a.country ?? '').toLowerCase() === searchParams.country.toLowerCase()) &&
      (!text || [a.name, a.businessId, a.institution ?? ''].some((v) => v.toLowerCase().includes(text))),
  );
  const filtered = ['search', 'status', 'type', 'currency', 'country'].some((k) => searchParams[k as keyof SearchParams]);

  const currencies = Array.from(new Set(visible.map((a) => a.currency))).sort();
  const countries = Array.from(new Set(all.map((a) => a.country?.trim()).filter((c): c is string => !!c))).sort();
  const allCurrencies = Array.from(new Set(all.map((a) => a.currency))).sort();

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Accounts</h1>
          <p className="mt-1 text-sm text-slate-500">Bank and cash accounts. Balances are worked out from every recorded movement.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/finance/accounts/transfers" className="inline-flex h-10 items-center gap-1.5 rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            Transfers
          </Link>
          {canManage && <CreateAccountButton defaultOpen={searchParams.new === '1'} />}
        </div>
      </div>

      {all.length > 0 && (
        <ListFilters
          label="Account filters"
          searchLabel="Search"
          searchPlaceholder="Account name, ID or bank"
          selects={[
            { name: 'status', label: 'Status', allLabel: 'Active and inactive', options: [{ value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive' }] },
            { name: 'type', label: 'Type', allLabel: 'Bank and cash', options: [{ value: 'BANK', label: 'Bank' }, { value: 'CASH', label: 'Cash' }] },
            { name: 'currency', label: 'Currency', allLabel: 'All', options: allCurrencies.map((c) => ({ value: c, label: c })) },
            // Only when some account has a country recorded, so the choice means something.
            ...(countries.length > 0 ? [{ name: 'country', label: 'Country', allLabel: 'All', options: countries.map((c) => ({ value: c, label: c })) }] : []),
          ]}
        />
      )}

      {visible.length === 0 && (
        <Card className="p-8 text-center">
          <h2 className="text-base font-medium text-slate-900">{filtered ? 'No account matches' : 'Add your first account'}</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
            {filtered ? 'Clear a filter to see more accounts.' : 'Money in and out is recorded against an account, so start with the bank or cash box you use most.'}
          </p>
        </Card>
      )}

      {currencies.map((currency) => {
        const group = visible.filter((a) => a.currency === currency);
        const active = group.filter((a) => a.status === 'ACTIVE');
        const total = active.reduce((sum, a) => sum + Number(a.balance), 0);
        return (
          <section key={currency} className="space-y-3" aria-label={`${currency} accounts`}>
            <div className="flex items-baseline justify-between">
              <h2 className="text-base font-medium text-slate-900">{currency} accounts</h2>
              <p className="text-sm text-slate-500">
                Total {currency} <span className="font-semibold tabular-nums text-slate-900">{formatMoney(total, currency)}</span>
                {active.length !== group.length && <span className="ml-1 text-xs">(active accounts only)</span>}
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
    </div>
  );
}

function AccountCard({ account }: { account: FinanceAccount }) {
  const Icon = account.type === 'BANK' ? Landmark : Banknote;
  const closed = account.status === 'INACTIVE';
  return (
    <Link href={`/finance/accounts/${account.id}`} className="block rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40">
      <Card className="flex items-center gap-4 p-4 transition-colors hover:border-slate-300">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-900">
            {account.name}
            {closed && (
              <span className="ml-2 inline-flex rounded-full bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-500 ring-1 ring-inset ring-slate-500/20">Inactive</span>
            )}
          </p>
          <p className="truncate text-xs text-slate-500">
            {account.businessId} · {account.type === 'BANK' ? account.institution || 'Bank account' : 'Cash'}
            {account.country && ` · ${account.country}`}
          </p>
        </div>
        <p className="text-sm font-semibold tabular-nums text-slate-900">{formatMoney(account.balance, account.currency)}</p>
      </Card>
    </Link>
  );
}
