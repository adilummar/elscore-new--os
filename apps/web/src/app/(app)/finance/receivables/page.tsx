import * as React from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { DEPARTMENT_LABELS, OUTCOME_LABELS, formatDate, formatMonth, formatMoney } from '@/lib/finance/format';
import { DUE_PERIODS, billingMonthOptions, dueRange } from '@/lib/finance/period';
import { followUpLabel } from '@/lib/finance/receivables';
import { cn } from '@/lib/utils';

import { ClassesWithoutBill } from '../components/ClassesWithoutBill';
import { ListFilters } from '../components/ListFilters';
import { StatusPill } from '../components/ReceivableBits';

interface SearchParams {
  kind?: string;
  status?: string;
  department?: string;
  assignedTo?: string;
  search?: string;
  /** Due-date choice: today, week, overdue or custom (with from/to). */
  period?: string;
  from?: string;
  to?: string;
  /** Billing month, YYYY-MM. */
  month?: string;
  page?: string;
}

const KINDS = [
  { value: '', label: 'All' },
  { value: 'BILLED', label: 'Billed' },
  { value: 'PART_PAID', label: 'Part paid' },
  { value: 'UNBILLED', label: 'Not billed yet' },
];

const STATUS_OPTIONS = [
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'UNPAID', label: 'Unpaid' },
  { value: 'PARTIALLY_PAID', label: 'Part paid' },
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

  // Classes held with no bill at all. Shown to people who see every receivable.
  const noBillTab = access.canSeeAllReceivables && searchParams.kind === 'NO_BILL';
  const withoutBill = access.canSeeAllReceivables ? await financeApi.classesWithoutBill() : null;
  const kinds = withoutBill ? [...KINDS, { value: 'NO_BILL', label: `Classes, no bill (${withoutBill.rows.length})` }] : KINDS;

  const due = dueRange(searchParams.period, searchParams.from, searchParams.to);
  const page = await financeApi.receivables({
    kind: noBillTab ? undefined : searchParams.kind,
    status: searchParams.status,
    department: searchParams.department,
    assignedTo: searchParams.assignedTo,
    search: searchParams.search,
    billingMonth: searchParams.month,
    dueFrom: due.from,
    dueTo: due.to,
    page: searchParams.page,
    pageSize: '25',
  });

  const filtered = ['kind', 'status', 'department', 'assignedTo', 'search', 'period', 'month'].some((k) => searchParams[k as keyof SearchParams]);
  const partPaidOnly = searchParams.kind === 'PART_PAID' && !['status', 'department', 'assignedTo', 'search', 'period', 'month'].some((k) => searchParams[k as keyof SearchParams]);
  // Status, due date and billing month describe bills, so unbilled amounts drop out while one is set.
  const billFilterOn = Boolean(searchParams.status || searchParams.month || due.from || due.to);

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
              <Tile label={`${searchParams.kind === 'PART_PAID' ? 'Owed on part-paid bills' : 'Owed on bills'} (${t.currency})`} value={formatMoney(t.billedOutstanding, t.currency)} />
              <Tile label={`Overdue (${t.currency})`} value={formatMoney(t.overdue, t.currency)} tone={Number(t.overdue) > 0 ? 'warn' : 'plain'} />
              {searchParams.kind !== 'PART_PAID' && <Tile label={`Not billed yet (${t.currency})`} value={formatMoney(t.unbilled, t.currency)} />}
            </React.Fragment>
          ))}
        </div>
      )}

      <nav className="inline-flex rounded-md border border-slate-300 p-0.5" aria-label="Type">
        {kinds.map((k) => {
          const current = (searchParams.kind ?? '') === k.value;
          return (
            <Link
              key={k.value}
              href={k.value === 'NO_BILL' ? '/finance/receivables?kind=NO_BILL' : noBillTab ? `/finance/receivables${k.value ? `?kind=${k.value}` : ''}` : link({ kind: k.value || undefined })}
              aria-current={current ? 'page' : undefined}
              className={cn('inline-flex min-h-[40px] items-center rounded px-3 text-sm font-medium', current ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100')}
            >
              {k.label}
            </Link>
          );
        })}
      </nav>

      {noBillTab && withoutBill ? (
        <ClassesWithoutBill rows={withoutBill.rows} canClear={withoutBill.canClear} canCreateBill={access.canCreateBill} />
      ) : (
      <>
      <ListFilters
        label="Receivable filters"
        searchLabel="Search"
        searchPlaceholder="Student, parent or bill number"
        dateLabel="Due date"
        anyDateLabel="Any due date"
        periods={DUE_PERIODS}
        selects={[
          { name: 'status', label: 'Status', allLabel: 'Any status', options: STATUS_OPTIONS },
          { name: 'month', label: 'Billing month', allLabel: 'Any month', options: billingMonthOptions() },
          ...(access.canFilterDepartments ? [{ name: 'department', label: 'Department', allLabel: 'All departments', options: Object.entries(DEPARTMENT_LABELS).map(([value, label]) => ({ value, label })) }] : []),
          ...(access.canSeeAllReceivables || access.canAssign
            ? [{ name: 'assignedTo', label: 'Assigned to', allLabel: 'Anyone', options: [{ value: 'me', label: 'Assigned to me' }, { value: 'unassigned', label: 'Not assigned' }] }]
            : []),
        ]}
      />

      {billFilterOn && !['BILLED', 'PART_PAID'].includes(searchParams.kind ?? '') && (
        <p className="text-sm text-slate-500" role="status">Showing bills only. Status, due date and billing month don&apos;t apply to amounts not billed yet.</p>
      )}

      {page.data.length === 0 ? (
        <Card className="p-8 text-center">
          <h2 className="text-base font-medium text-slate-900">{partPaidOnly ? 'No part payments' : filtered ? 'Nothing matches' : access.canSeeAllReceivables ? 'Nothing is owed' : access.canAssign ? 'Nothing to follow up' : 'Nothing is assigned to you'}</h2>
          <p className="mt-2 text-sm text-slate-500">
            {partPaidOnly ? 'When a parent pays only part of a quotation or bill, the rest shows here.' : filtered ? 'Try a different due date or clear a filter.' : access.canSeeAllReceivables ? 'Bills with a balance and unbilled amounts show up here.' : access.canAssign ? 'When Finance asks you or your department to follow something up, it will appear here.' : 'When someone assigns you a follow-up it will appear here.'}
          </p>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
          <table className="w-full min-w-[1040px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-2.5">Student and parent</th>
                <th scope="col" className="px-4 py-2.5">Bill</th>
                <th scope="col" className="px-4 py-2.5 text-right">Owed</th>
                <th scope="col" className="px-4 py-2.5">Due</th>
                <th scope="col" className="px-4 py-2.5">Status</th>
                <th scope="col" className="px-4 py-2.5">Follow-up</th>
                <th scope="col" className="px-4 py-2.5">Next follow-up</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {page.data.map((r) => (
                <tr key={`${r.kind}-${r.id}`} className="align-top hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <Link href={`/finance/receivables/${r.kind.toLowerCase()}/${r.id}`} className="font-medium text-brand-700 hover:underline">{r.student.name}</Link>
                    <span className="block text-xs text-slate-500">{r.parentName ? `Parent: ${r.parentName}` : r.student.businessId}</span>
                  </td>
                  <td className="px-4 py-3">
                    {r.kind === 'BILLED' ? (
                      <>
                        <Link href={`/finance/money-in/bills/${r.id}`} className="text-slate-900 hover:text-brand-700 hover:underline">{r.reference}</Link>
                        <span className="block text-xs text-slate-500">
                          {r.billDate && `Billed ${formatDate(r.billDate)}`}
                          {r.billingMonth && ` · for ${formatMonth(r.billingMonth)}`}
                        </span>
                        {(r.reason || r.department) && (
                          <span className="block max-w-[220px] truncate text-xs text-slate-500" title={r.reason ?? undefined}>
                            {[r.quotationNumber, r.reason, r.department ? DEPARTMENT_LABELS[r.department] : null].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="text-slate-900">{r.reference}</span>
                        <span className="block max-w-[220px] truncate text-xs text-slate-500" title={r.reason ?? undefined}>
                          {[r.reason, r.department ? DEPARTMENT_LABELS[r.department] : null].filter(Boolean).join(' · ')}
                        </span>
                      </>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <span className="font-medium tabular-nums text-slate-900">{formatMoney(r.amountOwed, r.currency)}</span>
                    {r.kind === 'BILLED' && r.totalAmount && (
                      <span className="block text-xs tabular-nums text-slate-500">
                        Collected {formatMoney(r.collected ?? '0', r.currency)} of {formatMoney(r.totalAmount, r.currency)}
                      </span>
                    )}
                    {r.waiting && <span className="block text-xs tabular-nums text-amber-800">{formatMoney(r.waiting, r.currency)} waiting for Finance</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                    {r.kind === 'BILLED' ? (
                      <>
                        {r.date ? formatDate(r.date) : <span className="text-slate-400">No due date</span>}
                        {r.daysOverdue > 0 && <span className="block text-xs font-medium text-red-700">{r.daysOverdue} day{r.daysOverdue === 1 ? '' : 's'} late</span>}
                      </>
                    ) : (
                      <span className="text-slate-500">Found {r.date ? formatDate(r.date) : '—'}</span>
                    )}
                  </td>
                  <td className="px-4 py-3"><StatusPill item={r} /></td>
                  <td className="px-4 py-3 text-slate-700">
                    <span className={cn('block', r.followUpStatus === 'NOT_CONTACTED' && 'text-slate-500')}>
                      {followUpLabel(r.followUpStatus, OUTCOME_LABELS)}
                      {r.lastContact && <span className="text-xs text-slate-500"> · {formatDate(r.lastContact.at)}</span>}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {r.assignedTo ? `With ${r.assignedTo.name ?? (r.assignedTo.department ? DEPARTMENT_LABELS[r.assignedTo.department] : 'someone')}` : 'Not assigned'}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700">{r.nextFollowUpDate ? formatDate(r.nextFollowUpDate) : <span className="text-slate-400">None set</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-between text-sm text-slate-500">
        <span>{page.pagination.total} item{page.pagination.total === 1 ? '' : 's'}</span>
        <div className="flex gap-2">
          {page.pagination.page > 1 && <Link href={link({ page: String(page.pagination.page - 1) })} className="inline-flex h-10 items-center rounded-md border border-slate-300 px-4 font-medium text-slate-700 hover:bg-slate-50">Previous</Link>}
          {page.pagination.hasNextPage && <Link href={link({ page: String(page.pagination.page + 1) })} className="inline-flex h-10 items-center rounded-md border border-slate-300 px-4 font-medium text-slate-700 hover:bg-slate-50">Next</Link>}
        </div>
      </div>
      </>
      )}
    </div>
  );
}

function Tile({ label, value, tone = 'plain' }: { label: string; value: string; tone?: 'plain' | 'warn' }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-surface p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={cn('mt-1 text-xl font-semibold tabular-nums', tone === 'warn' ? 'text-red-700' : 'text-slate-900')}>{value}</p>
    </div>
  );
}
