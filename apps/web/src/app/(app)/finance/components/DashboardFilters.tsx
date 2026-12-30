'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { RotateCcw } from 'lucide-react';

import { PERIODS } from '@/lib/finance/period';
import { TRANSACTION_STATUS_FILTERS, TRANSACTION_TYPES } from '@/lib/finance/reports';

const selectClass = 'h-10 rounded-md border border-slate-300 bg-surface px-3 text-sm text-slate-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30';

const DEPARTMENTS = [
  { value: '', label: 'All departments' },
  { value: 'MARKETING', label: 'Marketing' },
  { value: 'SALES', label: 'Sales' },
  { value: 'ACADEMICS', label: 'Academics' },
  { value: 'HR', label: 'HR' },
  { value: 'ADMINISTRATION', label: 'Administration' },
];

/**
 * Filters for Finance Home. Every choice is kept in the address, so Back, refresh and a shared link
 * show the same view. Selects apply at once; a custom range applies with its button.
 */
export function DashboardFilters({
  period,
  from,
  to,
  accounts,
  currencies,
}: {
  period: string;
  from: string;
  to: string;
  accounts: Array<{ id: string; name: string; currency: string }>;
  currencies: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = React.useTransition();
  const [customFrom, setCustomFrom] = React.useState(from);
  const [customTo, setCustomTo] = React.useState(to);

  const go = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    startTransition(() => router.push(`${pathname}${next.toString() ? `?${next.toString()}` : ''}`, { scroll: false }));
  };

  const filtered = ['period', 'department', 'accountId', 'currency', 'type', 'status'].some((k) => params.get(k));

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      aria-label="Dashboard filters"
      aria-busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        if (customFrom && customTo && customFrom <= customTo) go({ period: 'custom', from: customFrom, to: customTo });
      }}
    >
      <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
        Period
        <select
          className={selectClass}
          value={period}
          onChange={(e) => (e.target.value === 'custom' ? go({ period: 'custom', from: customFrom, to: customTo }) : go({ period: e.target.value === 'month' ? null : e.target.value, from: null, to: null }))}
        >
          {PERIODS.map((p) => (
            <option key={p.value} value={p.value}>{p.label}</option>
          ))}
        </select>
      </label>

      {period === 'custom' && (
        <>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
            From
            <input type="date" className={selectClass} value={customFrom} max={customTo} onChange={(e) => setCustomFrom(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
            To
            <input type="date" className={selectClass} value={customTo} min={customFrom} onChange={(e) => setCustomTo(e.target.value)} />
          </label>
          <button type="submit" className="h-10 rounded-md bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50" disabled={!customFrom || !customTo || customFrom > customTo}>
            Apply
          </button>
          {(!customFrom || !customTo || customFrom > customTo) && <span className="self-center text-xs text-slate-600">{customFrom && customTo ? 'The end date is before the start date.' : 'Choose both dates.'}</span>}
        </>
      )}

      <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
        Department
        <select className={selectClass} value={params.get('department') ?? ''} onChange={(e) => go({ department: e.target.value || null })}>
          {DEPARTMENTS.map((d) => (
            <option key={d.value} value={d.value}>{d.label}</option>
          ))}
        </select>
      </label>

      {accounts.length > 0 && (
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
          Account
          <select className={selectClass} value={params.get('accountId') ?? ''} onChange={(e) => go({ accountId: e.target.value || null })}>
            <option value="">All accounts</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>
            ))}
          </select>
        </label>
      )}

      {currencies.length > 1 && (
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
          Currency
          <select className={selectClass} value={params.get('currency') ?? ''} onChange={(e) => go({ currency: e.target.value || null })}>
            <option value="">All currencies</option>
            {currencies.map((c) => (
              <option key={c} value={c}>{c} only</option>
            ))}
          </select>
        </label>
      )}

      <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
        Transaction type
        <select className={selectClass} value={params.get('type') ?? ''} onChange={(e) => go({ type: e.target.value || null })}>
          <option value="">All types</option>
          {TRANSACTION_TYPES.map((t) => (
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
        Status
        <select className={selectClass} value={params.get('status') ?? ''} onChange={(e) => go({ status: e.target.value || null })}>
          <option value="">All statuses</option>
          {TRANSACTION_STATUS_FILTERS.map((t) => (
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>
      </label>

      {filtered && (
        <button
          type="button"
          onClick={() => go({ period: null, from: null, to: null, department: null, accountId: null, currency: null, type: null, status: null })}
          className="inline-flex h-10 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-slate-600 hover:bg-slate-100"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          Reset
        </button>
      )}
      {pending && <span className="h-10 self-end py-2.5 text-xs text-slate-500" role="status">Updating…</span>}
    </form>
  );
}
