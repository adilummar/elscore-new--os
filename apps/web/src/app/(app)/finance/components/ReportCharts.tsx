import * as React from 'react';

import { formatMoney } from '@/lib/finance/format';
import type { MoneyByCurrency, ReportOverview } from '@/lib/finance/reports';
import type { Currency } from '@/lib/finance/types';

const num = (m: MoneyByCurrency, c: string) => Number(m[c] ?? 0);

export function currenciesIn(report: ReportOverview): Currency[] {
  const set = new Set<string>();
  for (const m of report.months) for (const k of [...Object.keys(m.moneyIn), ...Object.keys(m.expenses)]) set.add(k);
  return [...set].sort() as Currency[];
}

function monthLabel(key: string) {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });
}

/** Money in against expenses for each month, one chart per currency (currencies are never mixed). */
export function MonthlyChart({ report, currency }: { report: ReportOverview; currency: Currency }) {
  const max = Math.max(1, ...report.months.flatMap((m) => [num(m.moneyIn, currency), num(m.expenses, currency)]));
  const height = 140;
  return (
    <figure className="space-y-3">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium text-slate-900">{currency}: money in and expenses by month</span>
        <span className="flex items-center gap-4 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-brand-600" aria-hidden="true" />Money in</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-amber-500" aria-hidden="true" />Expenses</span>
        </span>
      </figcaption>
      <div className="flex items-end gap-3 overflow-x-auto pb-1" role="img" aria-label={`${currency} money in and expenses by month`}>
        {report.months.map((m) => {
          const a = num(m.moneyIn, currency);
          const b = num(m.expenses, currency);
          return (
            <div key={m.month} className="flex min-w-[44px] flex-1 flex-col items-center gap-2">
              <div className="flex items-end gap-1" style={{ height }}>
                <div className="w-4 rounded-t bg-brand-600" style={{ height: `${Math.max(a > 0 ? 3 : 0, (a / max) * height)}px` }} title={`Money in ${formatMoney(a, currency)}`} />
                <div className="w-4 rounded-t bg-amber-500" style={{ height: `${Math.max(b > 0 ? 3 : 0, (b / max) * height)}px` }} title={`Expenses ${formatMoney(b, currency)}`} />
              </div>
              <span className="text-xs text-slate-500">{monthLabel(m.month)}</span>
            </div>
          );
        })}
      </div>
      <details className="text-xs text-slate-500">
        <summary className="cursor-pointer select-none">Show the numbers</summary>
        <table className="mt-2 w-full text-left">
          <thead>
            <tr className="text-slate-400">
              <th className="py-1 font-medium">Month</th>
              <th className="py-1 text-right font-medium">Money in</th>
              <th className="py-1 text-right font-medium">Expenses</th>
            </tr>
          </thead>
          <tbody>
            {report.months.map((m) => (
              <tr key={m.month} className="border-t border-slate-100">
                <td className="py-1">{m.month}</td>
                <td className="py-1 text-right">{formatMoney(num(m.moneyIn, currency), currency)}</td>
                <td className="py-1 text-right">{formatMoney(num(m.expenses, currency), currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** Horizontal bars for a list of labelled amounts in one currency. */
export function BarList({ rows, currency }: { rows: Array<{ label: string; amount: number; href?: string }>; currency: Currency }) {
  const max = Math.max(1, ...rows.map((r) => r.amount));
  if (rows.length === 0) return <p className="text-sm text-slate-500">Nothing in this period.</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            {r.href ? <a href={r.href} className="font-medium text-slate-800 hover:text-brand-700 hover:underline">{r.label}</a> : <span className="font-medium text-slate-800">{r.label}</span>}
            <span className="text-slate-600">{formatMoney(r.amount, currency)}</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-slate-100" aria-hidden="true">
            <div className="h-2 rounded-full bg-brand-500" style={{ width: `${Math.max(2, (r.amount / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function titleCase(value: string) {
  if (value === 'HR') return 'HR';
  return value.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}
