import * as React from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { DEPARTMENT_LABELS, OUTCOME_LABELS, formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';

import { StatusPill } from '../components/ReceivableBits';

interface SearchParams {
  kind?: string;
  status?: string;
  department?: string;
  assignedTo?: string;
  search?: string;
  page?: string;
}

const KINDS = [
  { value: '', label: 'All' },
  { value: 'BILLED', label: 'Billed' },
  { value: 'UNBILLED', label: 'Not billed yet' },
];

export default async function ReceivablesPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canReceivables) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see receivables</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }

  const page = await financeApi.receivables({ ...searchParams, pageSize: '25' });
  const filtered = Boolean(searchParams.status || searchParams.department || searchParams.assignedTo || searchParams.search || searchParams.kind);

  const link = (patch: Partial<SearchParams>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...searchParams, page: undefined, ...patch })) if (v) q.set(k, v);
    return `/finance/receivables${q.toString() ? `?${q.toString()}` : ''}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Receivables</h1>
          <p className="mt-1 text-sm text-slate-500">
            {access.canSeeAllReceivables ? 'Money customers still owe, billed or not.' : 'The follow-ups assigned to you.'}
          </p>
        </div>
        {access.canRecordUnbilled && (
          <Link href="/finance/receivables/new" className="inline-flex h-10 items-center gap-1.5 rounded-md bg-brand-600 px-4 text-sm font-medium text-white shadow-sm hover:bg-brand-700">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add unbilled amount
          </Link>
        )}
      </div>

      {page.totals.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-3">
          {page.totals.map((t) => (
            <React.Fragment key={t.currency}>
              <Tile label={`Owed on bills (${t.currency})`} value={formatMoney(t.billedOutstanding, t.currency)} />
              <Tile label={`Overdue (${t.currency})`} value={formatMoney(t.overdue, t.currency)} tone={Number(t.overdue) > 0 ? 'warn' : 'plain'} />
              <Tile label={`Not billed yet (${t.currency})`} value={formatMoney(t.unbilled, t.currency)} />
            </React.Fragment>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <nav className="inline-flex rounded-md border border-slate-300 p-0.5" aria-label="Type">
          {KINDS.map((k) => (
            <Link
              key={k.value}
              href={link({ kind: k.value || undefined })}
              aria-current={(searchParams.kind ?? '') === k.value ? 'page' : undefined}
              className={cn('rounded px-3 py-1.5 text-sm font-medium', (searchParams.kind ?? '') === k.value ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100')}
            >
              {k.label}
            </Link>
          ))}
        </nav>
        <form method="get" className="flex flex-wrap items-center gap-3" role="search">
          {searchParams.kind && <input type="hidden" name="kind" value={searchParams.kind} />}
          <input
            type="search"
            name="search"
            defaultValue={searchParams.search ?? ''}
            placeholder="Student or bill number"
            aria-label="Search receivables"
            className="h-10 w-56 rounded-md border border-slate-300 bg-surface px-3 text-sm placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
          <select name="status" defaultValue={searchParams.status ?? ''} aria-label="Status" className="h-10 rounded-md border border-slate-300 bg-surface px-3 text-sm">
            <option value="">Any status</option>
            <option value="OVERDUE">Overdue</option>
            <option value="UNPAID">Unpaid</option>
            <option value="PARTIALLY_PAID">Part paid</option>
          </select>
          <select name="department" defaultValue={searchParams.department ?? ''} aria-label="Department" className="h-10 rounded-md border border-slate-300 bg-surface px-3 text-sm">
            <option value="">All departments</option>
            <option value="SALES">Sales</option>
            <option value="ACADEMICS">Academics</option>
          </select>
          {access.canSeeAllReceivables && (
            <select name="assignedTo" defaultValue={searchParams.assignedTo ?? ''} aria-label="Assigned to" className="h-10 rounded-md border border-slate-300 bg-surface px-3 text-sm">
              <option value="">Anyone</option>
              <option value="me">Assigned to me</option>
              <option value="unassigned">Not assigned</option>
            </select>
          )}
          <button type="submit" className="h-10 rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Apply</button>
          {filtered && <Link href="/finance/receivables" className="text-sm font-medium text-brand-700 hover:underline">Clear</Link>}
        </form>
      </div>

      {page.data.length === 0 ? (
        <Card className="p-8 text-center">
          <h2 className="text-base font-medium text-slate-900">{filtered ? 'Nothing matches' : access.canSeeAllReceivables ? 'Nothing is owed' : 'Nothing is assigned to you'}</h2>
          <p className="mt-2 text-sm text-slate-500">
            {filtered ? 'Try different filters.' : access.canSeeAllReceivables ? 'Bills with a balance and unbilled amounts show up here.' : 'When someone assigns you a follow-up it will appear here.'}
          </p>
        </Card>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Student</th>
                <th className="px-4 py-2.5 text-right">Owed</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="hidden px-4 py-2.5 md:table-cell">Assigned to</th>
                <th className="hidden px-4 py-2.5 lg:table-cell">Next follow-up</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {page.data.map((r) => (
                <tr key={`${r.kind}-${r.id}`} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <Link href={`/finance/receivables/${r.kind.toLowerCase()}/${r.id}`} className="font-medium text-brand-700 hover:underline">{r.student.name}</Link>
                    <p className="text-xs text-slate-500">{r.reference}{r.department ? ` · ${DEPARTMENT_LABELS[r.department]}` : ''}</p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-medium text-slate-900">{formatMoney(r.amountOwed, r.currency)}</td>
                  <td className="px-4 py-3"><StatusPill item={r} /></td>
                  <td className="hidden px-4 py-3 text-slate-600 md:table-cell">
                    {r.assignedTo ? r.assignedTo.name ?? (r.assignedTo.department ? DEPARTMENT_LABELS[r.assignedTo.department] : '—') : <span className="text-slate-400">Not assigned</span>}
                    {r.lastContact?.outcome && <span className="block text-xs text-slate-500">Last: {OUTCOME_LABELS[r.lastContact.outcome]}</span>}
                  </td>
                  <td className="hidden whitespace-nowrap px-4 py-3 text-slate-600 lg:table-cell">{r.nextFollowUpDate ? formatDate(r.nextFollowUpDate) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-between text-sm text-slate-500">
        <span>{page.pagination.total} item{page.pagination.total === 1 ? '' : 's'}</span>
        <div className="flex gap-2">
          {page.pagination.page > 1 && <Link href={link({ page: String(page.pagination.page - 1) })} className="rounded-md border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Previous</Link>}
          {page.pagination.hasNextPage && <Link href={link({ page: String(page.pagination.page + 1) })} className="rounded-md border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Next</Link>}
        </div>
      </div>
    </div>
  );
}

function Tile({ label, value, tone = 'plain' }: { label: string; value: string; tone?: 'plain' | 'warn' }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-surface p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={cn('mt-1 text-xl font-semibold', tone === 'warn' ? 'text-red-700' : 'text-slate-900')}>{value}</p>
    </div>
  );
}
