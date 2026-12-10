import * as React from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { formatDate, formatMoney } from '@/lib/finance/format';
import type { MoneyByCurrency, ReportMonth, ReportRecord } from '@/lib/finance/reports';
import type { Currency } from '@/lib/finance/types';
import { cn } from '@/lib/utils';

/** The core reports from the client document (Module 10), plus the data checks. */
export const REPORT_TABS = [
  { value: 'summary', label: 'Profitability' },
  { value: 'income', label: 'Income & collection' },
  { value: 'expenses', label: 'Expenses' },
  { value: 'cash', label: 'Cash & bank' },
  { value: 'people', label: 'Payroll & tutor cost' },
  { value: 'receivables', label: 'Receivables' },
  { value: 'refunds', label: 'Refunds & adjustments' },
  { value: 'departments', label: 'Departments' },
  { value: 'exceptions', label: 'Exceptions' },
] as const;
export type ReportTab = (typeof REPORT_TABS)[number]['value'];

export function ReportTabs({ current, query, exceptionCount }: { current: ReportTab; query: string; exceptionCount?: number }) {
  return (
    <nav aria-label="Reports" className="-mx-1 overflow-x-auto">
      <ul className="flex min-w-max gap-1 border-b border-slate-200 px-1">
        {REPORT_TABS.map((t) => {
          const active = t.value === current;
          return (
            <li key={t.value}>
              <Link
                href={`/finance/reports?${query ? `${query}&` : ''}tab=${t.value}`}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  '-mb-px inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40',
                  active ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900',
                )}
              >
                {t.label}
                {t.value === 'exceptions' && !!exceptionCount && (
                  <span className="rounded-full bg-amber-50 px-1.5 text-xs font-semibold tabular-nums text-amber-800 ring-1 ring-inset ring-amber-600/20">{exceptionCount}</span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Amounts per currency, one line each; never added across currencies. */
export function MoneyLines({ amounts, empty = '-', className, tone }: { amounts: MoneyByCurrency; empty?: string; className?: string; tone?: 'negative-red' }) {
  const entries = Object.entries(amounts).filter(([, v]) => Number(v) !== 0);
  if (entries.length === 0) return <span className="text-slate-400">{empty}</span>;
  return (
    <span className={cn('flex flex-col tabular-nums', className)}>
      {entries.map(([c, v]) => (
        <span key={c} className={cn(tone === 'negative-red' && Number(v) < 0 && 'text-red-700')}>{formatMoney(v, c as Currency)}</span>
      ))}
    </span>
  );
}

/** A headline figure. `href` opens the records behind it. */
export function Figure({
  label,
  amounts,
  hint,
  href,
  tone,
  linkLabel = 'See records',
}: {
  label: string;
  amounts: MoneyByCurrency;
  hint?: string;
  href?: string;
  tone?: 'default' | 'pending' | 'alert' | 'result';
  linkLabel?: string;
}) {
  const entries = Object.entries(amounts).filter(([, v]) => Number(v) !== 0);
  return (
    <Card className={cn('flex flex-col p-5', tone === 'pending' && 'border-dashed bg-slate-50/60')}>
      <p className="text-sm text-slate-500">{label}</p>
      <div className="mt-1 space-y-0.5">
        {entries.length === 0 ? (
          <p className="text-2xl font-semibold tabular-nums text-slate-300">0.00</p>
        ) : (
          entries.map(([c, v]) => (
            <p
              key={c}
              className={cn(
                'text-2xl font-semibold tabular-nums',
                tone === 'pending' ? 'text-slate-600' : tone === 'alert' ? 'text-red-700' : tone === 'result' && Number(v) < 0 ? 'text-red-700' : 'text-slate-900',
              )}
            >
              {formatMoney(v, c as Currency)}
            </p>
          ))
        )}
      </div>
      {hint && <p className="mt-2 text-xs text-slate-500">{hint}</p>}
      {href && (
        <Link href={href} className="mt-auto inline-flex min-h-[40px] items-center gap-0.5 pt-2 text-sm font-medium text-brand-700 hover:underline">
          {linkLabel}
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
    </Card>
  );
}

function monthLabel(key: string) {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** Month-by-month figures for one currency, with a total row. */
export function MonthTable({
  months,
  currency,
  columns,
  caption,
}: {
  months: ReportMonth[];
  currency: Currency;
  columns: Array<{ label: string; value: (m: ReportMonth) => MoneyByCurrency | string; strong?: boolean }>;
  caption: string;
}) {
  const amount = (v: MoneyByCurrency | string) => Number(typeof v === 'string' ? v : v[currency] ?? 0);
  const totals = columns.map((c) => months.reduce((s, m) => s + amount(c.value(m)), 0));
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
      <table className="w-full min-w-[520px] text-sm">
        <caption className="px-4 pt-3 text-left text-sm font-medium text-slate-900">{caption}</caption>
        <thead className="text-left text-xs font-medium uppercase tracking-wide text-slate-500">
          <tr>
            <th scope="col" className="px-4 py-2">Month</th>
            {columns.map((c) => (
              <th key={c.label} scope="col" className="px-4 py-2 text-right">{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {months.map((m) => (
            <tr key={m.month}>
              <th scope="row" className="whitespace-nowrap px-4 py-2 text-left font-normal text-slate-700">{monthLabel(m.month)}</th>
              {columns.map((c) => {
                const v = amount(c.value(m));
                return (
                  <td key={c.label} className={cn('whitespace-nowrap px-4 py-2 text-right tabular-nums', v === 0 ? 'text-slate-300' : c.strong && v < 0 ? 'text-red-700' : 'text-slate-800')}>
                    {v === 0 ? '-' : formatMoney(v, currency)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold">
          <tr>
            <th scope="row" className="px-4 py-2 text-left text-slate-900">Total</th>
            {totals.map((t, i) => (
              <td key={columns[i].label} className={cn('whitespace-nowrap px-4 py-2 text-right tabular-nums', columns[i].strong && t < 0 ? 'text-red-700' : 'text-slate-900')}>
                {formatMoney(t, currency)}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

const STATUS: Record<string, { label: string; tone: string }> = {
  UNPAID: { label: 'Unpaid', tone: 'bg-slate-50 text-slate-700 ring-slate-500/20' },
  PARTIALLY_PAID: { label: 'Partially paid', tone: 'bg-amber-50 text-amber-800 ring-amber-600/20' },
  OVERDUE: { label: 'Overdue', tone: 'bg-red-50 text-red-700 ring-red-600/20' },
  PAID: { label: 'Paid', tone: 'bg-brand-50 text-brand-800 ring-brand-600/20' },
  PENDING_VERIFICATION: { label: 'Pending verification', tone: 'bg-amber-50 text-amber-800 ring-amber-600/20' },
  REQUESTED: { label: 'Waiting for a decision', tone: 'bg-amber-50 text-amber-800 ring-amber-600/20' },
  APPROVED: { label: 'Approved', tone: 'bg-brand-50 text-brand-800 ring-brand-600/20' },
  REJECTED: { label: 'Rejected', tone: 'bg-slate-50 text-slate-500 ring-slate-500/20' },
  CANCELLED: { label: 'Cancelled', tone: 'bg-slate-50 text-slate-500 ring-slate-500/20' },
  REVERSAL: { label: 'Reversal', tone: 'bg-violet-50 text-violet-800 ring-violet-600/20' },
  ADJUSTMENT: { label: 'Adjustment', tone: 'bg-sky-50 text-sky-800 ring-sky-600/20' },
  ISSUED: { label: 'Issued', tone: 'bg-slate-50 text-slate-700 ring-slate-500/20' },
  OVERPAID: { label: 'Overpaid', tone: 'bg-amber-50 text-amber-800 ring-amber-600/20' },
};

export function StatusChip({ status }: { status?: string }) {
  if (!status) return null;
  const s = STATUS[status] ?? { label: status.replace(/_/g, ' ').toLowerCase(), tone: 'bg-slate-50 text-slate-700 ring-slate-500/20' };
  return <span className={cn('inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset', s.tone)}>{s.label}</span>;
}

/** Words for the modules that raise expenses and ledger entries. */
export const SOURCE_LABELS: Record<string, string> = {
  FINANCE: 'Finance',
  HR: 'HR',
  ACADEMICS: 'Academics',
  MARKETING: 'Marketing',
  ADMINISTRATION: 'Administration',
  INCOME: 'Collections',
  EXPENSE: 'Expense payments',
  TUTOR_PAYMENT: 'Tutor payments',
  PAYROLL: 'Payroll',
  SALARY_ADVANCE: 'Salary advances',
  REFUND: 'Refunds',
  TRANSFER: 'Transfers',
  DIRECT: 'Direct entries',
  ADJUSTMENT: 'Reconciliation adjustments',
  BORROWING: 'Borrowing & lending',
};

const titleCase = (v: string) => (v === 'HR' ? 'HR' : v).replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

/** The records behind a figure, each linking to its source. */
export function RecordTable({ rows, empty, amountLabel = 'Amount' }: { rows: ReportRecord[]; empty: string; amountLabel?: string }) {
  if (rows.length === 0) return <Card className="p-8 text-center text-sm text-slate-500">{empty}</Card>;
  const hasStatus = rows.some((r) => r.status);
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
          <tr>
            <th scope="col" className="px-4 py-2.5">Record</th>
            <th scope="col" className="px-4 py-2.5">Details</th>
            {hasStatus && <th scope="col" className="px-4 py-2.5">Status</th>}
            <th scope="col" className="px-4 py-2.5 text-right">{amountLabel}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.id} className="align-top">
              <td className="px-4 py-3">
                <Link href={r.href} className="font-medium text-brand-700 hover:underline">{r.reference}</Link>
                <span className="block text-xs text-slate-500">{formatDate(r.date)}</span>
              </td>
              <td className="px-4 py-3">
                <span className="block font-medium text-slate-900">{r.title}</span>
                <span className="block text-xs text-slate-500">
                  {r.detail}
                  {r.department && ` · ${titleCase(r.department)}`}
                </span>
              </td>
              {hasStatus && (
                <td className="px-4 py-3">
                  <StatusChip status={r.status} />
                </td>
              )}
              <td className={cn('whitespace-nowrap px-4 py-3 text-right tabular-nums', r.amount && Number(r.amount) < 0 ? 'text-red-700' : 'text-slate-900')}>
                {r.amount && r.currency ? formatMoney(r.amount, r.currency) : <span className="text-slate-400">-</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
