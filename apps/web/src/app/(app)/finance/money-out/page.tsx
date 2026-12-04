import * as React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Plus } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { EXPENSE_CATEGORY_LABELS, EXPENSE_DEPARTMENT_LABELS, EXPENSE_SOURCE_LABELS, formatDate, formatMoney } from '@/lib/finance/format';
import { PERIODS, listRange } from '@/lib/finance/period';

import { EXPENSE_PAYMENT_LABELS, EXPENSE_VERIFICATION_LABELS, PaymentChip, VerificationChip } from '../components/ExpenseBits';
import { ListFilters } from '../components/ListFilters';

interface SearchParams {
  search?: string;
  /** Expense date: a preset (today, week, month, prev-month) or "custom" with from/to. */
  period?: string;
  from?: string;
  to?: string;
  department?: string;
  category?: string;
  source?: string;
  payment?: string;
  verification?: string;
  /** Older links (Finance Home) used one combined status; still understood. */
  status?: string;
  cursor?: string;
}

const LEGACY_STATUS: Record<string, { verification?: string; payment?: string }> = {
  verify: { verification: 'PENDING_VERIFICATION' },
  unpaid: { verification: 'VERIFIED', payment: 'UNPAID' },
  part: { payment: 'PARTIALLY_PAID' },
  paid: { payment: 'PAID' },
  rejected: { verification: 'REJECTED' },
};

const DATE_PRESETS = PERIODS.filter((p) => ['today', 'week', 'month', 'prev-month', 'custom'].includes(p.value));

export default async function MoneyOutPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canExpenses) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see expenses</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }

  if (searchParams.status) {
    // Turn an old combined status into the two separate filters, so every control shows what is applied.
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...searchParams, status: undefined, cursor: undefined, ...(LEGACY_STATUS[searchParams.status] ?? {}) })) if (v) next.set(k, v);
    redirect(`/finance/money-out${next.toString() ? `?${next.toString()}` : ''}`);
  }
  const { verification, payment } = searchParams;
  // A date preset wins; plain from/to (older links) still work on their own.
  const range = searchParams.period ? listRange(searchParams.period, searchParams.from, searchParams.to) : { from: searchParams.from, to: searchParams.to };

  const [page, summary] = await Promise.all([
    financeApi.expenses({
      search: searchParams.search,
      department: searchParams.department,
      category: searchParams.category,
      source: searchParams.source,
      verification,
      paymentStatus: payment,
      from: range.from,
      to: range.to,
      cursor: searchParams.cursor,
      limit: '25',
    }),
    access.canReadExpenses ? financeApi.expenseSummary().catch(() => []) : Promise.resolve([]),
  ]);

  const filtered = ['search', 'period', 'from', 'to', 'department', 'category', 'source', 'payment', 'verification'].some((k) => searchParams[k as keyof SearchParams]);
  const nextHref = page.pagination.nextCursor
    ? `/finance/money-out?${new URLSearchParams(Object.entries({ ...searchParams, cursor: page.pagination.nextCursor }).filter(([, v]) => v) as [string, string][]).toString()}`
    : null;
  const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Money out</h1>
          <p className="mt-1 text-sm text-slate-500">{access.canReadExpenses ? 'Expenses to verify, approve and pay.' : 'Expenses you have submitted.'}</p>
        </div>
        {access.canRecordExpense && (
          <Link href="/finance/money-out/new" className="inline-flex h-10 items-center gap-1.5 rounded-md bg-brand-600 px-4 text-sm font-medium text-white shadow-sm hover:bg-brand-700">
            <Plus className="h-4 w-4" aria-hidden="true" />
            {access.canFinanceRecordExpense ? 'Record expense' : 'Submit expense'}
          </Link>
        )}
      </div>

      {summary.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {summary.map((s) => (
            <React.Fragment key={s.currency}>
              <Tile
                label={`To verify (${s.currency})`}
                value={String(s.awaitingVerification.count)}
                hint={s.awaitingVerification.count > 0 ? formatMoney(s.awaitingVerification.amount, s.currency) : undefined}
                href="/finance/money-out?verification=PENDING_VERIFICATION"
              />
              <Tile label="Need approval" value={String(s.awaitingApproval.count)} />
              <Tile label={`Ready to pay (${s.currency})`} value={formatMoney(s.readyToPay, s.currency)} href="/finance/money-out?verification=VERIFIED&payment=UNPAID" />
              <Tile label={`Paid this month (${s.currency})`} value={formatMoney(s.paidThisMonth, s.currency)} />
            </React.Fragment>
          ))}
        </div>
      )}

      <ListFilters
        label="Expense filters"
        searchLabel="Search"
        searchPlaceholder="Payee or vendor, description or expense number"
        dateLabel="Expense date"
        periods={DATE_PRESETS}
        selects={[
          { name: 'department', label: 'Department', allLabel: 'All', options: options(EXPENSE_DEPARTMENT_LABELS) },
          { name: 'category', label: 'Category', allLabel: 'All', options: options(EXPENSE_CATEGORY_LABELS) },
          { name: 'source', label: 'Source module', allLabel: 'All', options: options(EXPENSE_SOURCE_LABELS) },
          { name: 'payment', label: 'Payment status', allLabel: 'All', options: options(EXPENSE_PAYMENT_LABELS) },
          { name: 'verification', label: 'Verification status', allLabel: 'All', options: options(EXPENSE_VERIFICATION_LABELS) },
        ]}
      />

      {page.data.length === 0 ? (
        <Card className="p-8 text-center">
          <h2 className="text-base font-medium text-slate-900">{filtered ? 'Nothing matches' : 'No expenses yet'}</h2>
          <p className="mt-2 text-sm text-slate-500">{filtered ? 'Try a longer date range or clear a filter.' : access.canRecordExpense ? 'Record the first expense to start tracking what is spent.' : 'Expenses appear here once they are recorded.'}</p>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-2.5">Expense</th>
                <th scope="col" className="px-4 py-2.5">Payee / vendor</th>
                <th scope="col" className="px-4 py-2.5">Department and category</th>
                <th scope="col" className="px-4 py-2.5">Source</th>
                <th scope="col" className="px-4 py-2.5 text-right">Amount</th>
                <th scope="col" className="px-4 py-2.5">Verification</th>
                <th scope="col" className="px-4 py-2.5">Payment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {page.data.map((e) => (
                <tr key={e.id} className="align-top hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <Link href={`/finance/money-out/${e.id}`} className="block max-w-[260px] truncate font-medium text-brand-700 hover:underline" title={e.description}>
                      {e.description}
                    </Link>
                    <span className="block text-xs tabular-nums text-slate-500">{e.businessId} · {formatDate(e.expenseDate)}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{e.payeeName ?? <span className="text-slate-500">Not given</span>}</td>
                  <td className="px-4 py-3 text-slate-700">
                    {EXPENSE_CATEGORY_LABELS[e.category]}
                    <span className="block text-xs text-slate-500">{EXPENSE_DEPARTMENT_LABELS[e.department]}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {EXPENSE_SOURCE_LABELS[e.sourceModule]}
                    {e.sourceReference && <span className="block max-w-[160px] truncate text-xs text-slate-500" title={e.sourceReference}>{e.sourceReference}</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <span className="font-medium tabular-nums text-slate-900">{formatMoney(e.amount, e.currency)}</span>
                    {Number(e.amountPaid) > 0 && e.paymentStatus !== 'PAID' && (
                      <span className="block text-xs tabular-nums text-slate-500">Paid {formatMoney(e.amountPaid, e.currency)}</span>
                    )}
                  </td>
                  <td className="px-4 py-3"><VerificationChip expense={e} /></td>
                  <td className="px-4 py-3"><PaymentChip status={e.paymentStatus} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {nextHref && (
        <div className="text-center">
          <Link href={nextHref} className="inline-flex h-10 items-center rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Next page</Link>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value, hint, href }: { label: string; value: string; hint?: string; href?: string }) {
  const body = (
    <>
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{value}</p>
      {hint && <p className="mt-0.5 text-xs tabular-nums text-slate-500">{hint}</p>}
    </>
  );
  return href ? (
    <Link href={href} className="block rounded-lg border border-slate-200 bg-surface p-4 hover:border-brand-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40">{body}</Link>
  ) : (
    <div className="rounded-lg border border-slate-200 bg-surface p-4">{body}</div>
  );
}
