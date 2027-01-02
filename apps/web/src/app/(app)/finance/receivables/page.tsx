import * as React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Plus } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { DEPARTMENT_LABELS, OUTCOME_LABELS, formatDate, formatMonth, formatMoney, hoursLabel } from '@/lib/finance/format';
import { DUE_PERIODS, billingMonthOptions, dueRange } from '@/lib/finance/period';
import { type ReceivableTab, followUpLabel, matchesSearch, notBilledTotals, receivableTab } from '@/lib/finance/receivables';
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

const FILTERS = ['status', 'department', 'assignedTo', 'search', 'period', 'month'] as const;

const STATUS_OPTIONS = [
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'UNPAID', label: 'Unpaid' },
  { value: 'PARTIALLY_PAID', label: 'Part paid' },
];

export default async function ReceivablesPage({ searchParams }: { searchParams: SearchParams }) {
  // "Part paid" used to be a tab; it is a status of a bill now.
  if (searchParams.kind === 'PART_PAID') redirect('/finance/receivables?status=PARTIALLY_PAID');
  const tab = receivableTab(searchParams.kind);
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

  const onBilled = tab === 'BILLED';
  const due = dueRange(searchParams.period, searchParams.from, searchParams.to);
  const [withoutBill, page, other] = await Promise.all([
    financeApi.classesWithoutBill(),
    financeApi.receivables(
      onBilled
        ? {
            kind: 'BILLED',
            status: searchParams.status,
            department: searchParams.department,
            assignedTo: searchParams.assignedTo,
            search: searchParams.search,
            billingMonth: searchParams.month,
            dueFrom: due.from,
            dueTo: due.to,
            page: searchParams.page,
            pageSize: '25',
          }
        : { kind: 'UNBILLED', search: searchParams.search, page: searchParams.page, pageSize: '25' },
    ),
    // Only for the number on the other tab.
    financeApi.receivables({ kind: onBilled ? 'UNBILLED' : 'BILLED', pageSize: '1' }),
  ]);

  const rows = withoutBill.rows.filter((r) => matchesSearch(r, searchParams.search));
  const totals = notBilledTotals(rows);
  const filtered = FILTERS.some((k) => searchParams[k]);
  const tabs: Array<{ value: ReceivableTab; label: string; count: number | null }> = [
    // While a filter is on, the open tab counts what it shows.
    { value: 'BILLED', label: 'Billed', count: onBilled ? page.pagination.total : other.pagination.total },
    { value: 'NOT_BILLED', label: 'Not billed', count: onBilled ? withoutBill.rows.length + other.pagination.total : rows.length + page.pagination.total },
  ];

  const link = (patch: Partial<SearchParams>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...searchParams, kind: onBilled ? undefined : 'NOT_BILLED', page: undefined, ...patch })) if (v) q.set(k, v);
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

      <nav className="inline-flex rounded-md border border-slate-300 p-0.5" aria-label="Type">
        {tabs.map((t) => (
          <Link
            key={t.value}
            href={t.value === 'BILLED' ? '/finance/receivables' : '/finance/receivables?kind=NOT_BILLED'}
            aria-current={tab === t.value ? 'page' : undefined}
            className={cn('inline-flex min-h-[44px] items-center rounded px-4 text-sm font-medium', tab === t.value ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100')}
          >
            {t.label} ({t.count})
          </Link>
        ))}
      </nav>

      {onBilled
        ? page.totals.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-3">
              {page.totals.map((t) => (
                <React.Fragment key={t.currency}>
                  <Tile label={`Pending (${t.currency})`} value={formatMoney(t.billedOutstanding, t.currency)} />
                  <Tile label={`Pending hours (${t.currency} bills)`} value={hoursLabel(t.pendingHours)} />
                  <Tile label={`Overdue (${t.currency})`} value={formatMoney(t.overdue, t.currency)} tone={Number(t.overdue) > 0 ? 'warn' : 'plain'} />
                </React.Fragment>
              ))}
            </div>
          )
        : (rows.length > 0 || page.totals.length > 0) && (
            <div className="grid gap-4 sm:grid-cols-3">
              {rows.length > 0 && <Tile label="Hours not billed" value={hoursLabel(totals.hours)} />}
              {totals.estimates.map((e) => <Tile key={e.currency} label={`Estimate (${e.currency})`} value={formatMoney(e.amount, e.currency)} />)}
              {page.totals.map((t) => <Tile key={t.currency} label={`Added by hand (${t.currency})`} value={formatMoney(t.unbilled, t.currency)} />)}
            </div>
          )}

      <ListFilters
        label="Receivable filters"
        searchLabel="Search"
        searchPlaceholder={onBilled ? 'Student, parent or bill number' : 'Student, parent, Sales or Mentor'}
        dateLabel={onBilled ? 'Due date' : undefined}
        anyDateLabel="Any due date"
        periods={DUE_PERIODS}
        selects={!onBilled ? [] : [
          { name: 'status', label: 'Status', allLabel: 'Any status', options: STATUS_OPTIONS },
          { name: 'month', label: 'Billing month', allLabel: 'Any month', options: billingMonthOptions() },
          ...(access.canFilterDepartments ? [{ name: 'department', label: 'Department', allLabel: 'All departments', options: Object.entries(DEPARTMENT_LABELS).map(([value, label]) => ({ value, label })) }] : []),
          ...(access.canSeeAllReceivables || access.canAssign
            ? [{ name: 'assignedTo', label: 'Assigned to', allLabel: 'Anyone', options: [{ value: 'me', label: 'Assigned to me' }, { value: 'unassigned', label: 'Not assigned' }] }]
            : []),
        ]}
      />

      {!onBilled && rows.length > 0 && <ClassesWithoutBill rows={rows} canCreateBill={access.canCreateBill} canOpenAccount={access.canStudentAccounts} />}

      {!onBilled && page.data.length > 0 && <h2 className="text-base font-medium text-slate-900">Added by hand</h2>}

      {page.data.length === 0 ? (
        (onBilled || rows.length === 0) && (
          <Card className="p-8 text-center">
            <h2 className="text-base font-medium text-slate-900">{filtered ? 'Nothing matches' : onBilled ? 'No pending bills' : 'Every class taken has a bill'}</h2>
          </Card>
        )
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
          <table className="w-full min-w-[1040px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="min-w-[170px] px-4 py-2.5">Student and parent</th>
                <th scope="col" className="px-4 py-2.5">{onBilled ? 'Bill' : 'Reason'}</th>
                {onBilled && <th scope="col" className="px-4 py-2.5 text-right">Hours pending</th>}
                <th scope="col" className="px-4 py-2.5 text-right">{onBilled ? 'Money pending' : 'Amount'}</th>
                <th scope="col" className="px-4 py-2.5">{onBilled ? 'Due' : 'Found'}</th>
                {onBilled && <th scope="col" className="px-4 py-2.5">Status</th>}
                <th scope="col" className="px-4 py-2.5">Follow-up</th>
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
                  {onBilled && (
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      {r.hours ? (
                        <>
                          <span className="font-medium tabular-nums text-slate-900">{hoursLabel(r.hours.pending)}</span>
                          <span className="block text-xs tabular-nums text-slate-500">{Number(r.hours.billed)} billed, {Number(r.hours.paid)} paid</span>
                        </>
                      ) : (
                        <span className="text-slate-500">No hours</span>
                      )}
                    </td>
                  )}
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <span className="font-medium tabular-nums text-slate-900">{formatMoney(r.amountOwed, r.currency)}</span>
                    {r.kind === 'BILLED' && r.totalAmount && (
                      <span className="block text-xs tabular-nums text-slate-500">
                        {formatMoney(r.totalAmount, r.currency)} billed, {formatMoney(r.collected ?? '0', r.currency)} paid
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
                      r.date && formatDate(r.date)
                    )}
                  </td>
                  {onBilled && <td className="px-4 py-3"><StatusPill item={r} /></td>}
                  <td className="px-4 py-3 text-slate-700">
                    <span className={cn('block', r.followUpStatus === 'NOT_CONTACTED' && 'text-slate-500')}>
                      {followUpLabel(r.followUpStatus, OUTCOME_LABELS)}
                      {r.lastContact && <span className="text-xs text-slate-500"> · {formatDate(r.lastContact.at)}</span>}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {r.assignedTo ? `With ${r.assignedTo.name ?? (r.assignedTo.department ? DEPARTMENT_LABELS[r.assignedTo.department] : 'someone')}` : 'Not assigned'}
                    </span>
                    {r.nextFollowUpDate && <span className="block text-xs text-slate-500">Next {formatDate(r.nextFollowUpDate)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {page.pagination.total > page.data.length && (
      <div className="flex items-center justify-between text-sm text-slate-500">
        <span>{page.pagination.total} items</span>
        <div className="flex gap-2">
          {page.pagination.page > 1 && <Link href={link({ page: String(page.pagination.page - 1) })} className="inline-flex h-10 items-center rounded-md border border-slate-300 px-4 font-medium text-slate-700 hover:bg-slate-50">Previous</Link>}
          {page.pagination.hasNextPage && <Link href={link({ page: String(page.pagination.page + 1) })} className="inline-flex h-10 items-center rounded-md border border-slate-300 px-4 font-medium text-slate-700 hover:bg-slate-50">Next</Link>}
        </div>
      </div>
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
