import * as React from 'react';

import { formatMoney } from '@/lib/finance/format';
import type { DashboardMonth, MoneyByCurrency } from '@/lib/finance/reports';
import type { Currency } from '@/lib/finance/types';

type Key = 'revenue' | 'expenses' | 'moneyIn' | 'cashPaid' | 'netCash';
interface Series {
  key: Key;
  label: string;
  /** Tailwind classes for the bar or swatch fill. */
  fill: string;
  /** SVG stroke colour class for lines. */
  stroke?: string;
  /** Border colour class for line points. */
  border?: string;
  dashed?: boolean;
}

const num = (m: MoneyByCurrency, c: string) => Number(m[c] ?? 0);

function monthLabel(key: string) {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });
}

function Legend({ series }: { series: Series[] }) {
  return (
    <span className="flex flex-wrap items-center gap-4 text-xs text-slate-500">
      {series.map((s) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          {s.dashed ? (
            <svg width="14" height="4" aria-hidden="true"><line x1="0" y1="2" x2="14" y2="2" className={s.stroke} strokeWidth="2" strokeDasharray="3 2" /></svg>
          ) : (
            <span className={`h-2.5 w-2.5 rounded-sm ${s.fill}`} aria-hidden="true" />
          )}
          {s.label}
        </span>
      ))}
    </span>
  );
}

function NumbersTable({ months, currency, series }: { months: DashboardMonth[]; currency: Currency; series: Series[] }) {
  return (
    <details className="text-xs text-slate-500">
      <summary className="cursor-pointer select-none rounded py-1 hover:text-slate-700">Show the numbers</summary>
      <table className="mt-2 w-full text-left tabular-nums">
        <thead>
          <tr className="text-slate-400">
            <th className="py-1 font-medium">Month</th>
            {series.map((s) => (
              <th key={s.key} className="py-1 text-right font-medium">{s.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {months.map((m) => (
            <tr key={m.month} className="border-t border-slate-100">
              <td className="py-1">{monthLabel(m.month)} {m.month.slice(0, 4)}</td>
              {series.map((s) => (
                <td key={s.key} className="py-1 text-right">{formatMoney(num(m[s.key], currency), currency)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function summary(months: DashboardMonth[], currency: Currency, series: Series[]) {
  return series.map((s) => `${s.label} ${formatMoney(months.reduce((t, m) => t + num(m[s.key], currency), 0), currency)}`).join(', ');
}

/** Side-by-side bars per month, for comparing amounts. */
export function MonthBars({ title, months, currency, series }: { title: string; months: DashboardMonth[]; currency: Currency; series: Series[] }) {
  const max = Math.max(1, ...months.flatMap((m) => series.map((s) => num(m[s.key], currency))));
  const empty = months.every((m) => series.every((s) => num(m[s.key], currency) === 0));
  const height = 140;
  return (
    <figure className="space-y-3">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium text-slate-900">{title} <span className="font-normal text-slate-500">({currency})</span></span>
        <Legend series={series} />
      </figcaption>
      {empty ? (
        <p className="flex h-[140px] items-center justify-center rounded-md bg-slate-50 text-sm text-slate-500">Nothing recorded in these months yet.</p>
      ) : (
        <div className="flex items-end gap-2 overflow-x-auto pb-1" role="img" aria-label={`${title}, ${currency}, by month. Totals: ${summary(months, currency, series)}`}>
          {months.map((m) => (
            <div key={m.month} className="flex min-w-[40px] flex-1 flex-col items-center gap-2">
              <div className="flex items-end gap-1" style={{ height }}>
                {series.map((s) => {
                  const v = num(m[s.key], currency);
                  return (
                    <div
                      key={s.key}
                      className={`w-3.5 rounded-t ${s.fill} transition-[height] duration-300 motion-reduce:transition-none`}
                      style={{ height: `${Math.max(v > 0 ? 3 : 0, (v / max) * height)}px` }}
                      title={`${s.label}, ${monthLabel(m.month)}: ${formatMoney(v, currency)}`}
                    />
                  );
                })}
              </div>
              <span className="text-xs text-slate-500">{monthLabel(m.month)}</span>
            </div>
          ))}
        </div>
      )}
      <NumbersTable months={months} currency={currency} series={series} />
    </figure>
  );
}

/** Lines over time for money in, money paid out and the net between them. */
export function CashFlowChart({ months, currency }: { months: DashboardMonth[]; currency: Currency }) {
  const series: Series[] = [
    { key: 'moneyIn', label: 'Money in', fill: 'bg-brand-600', stroke: 'stroke-brand-600', border: 'border-brand-600' },
    { key: 'cashPaid', label: 'Paid out', fill: 'bg-amber-500', stroke: 'stroke-amber-500', border: 'border-amber-500' },
    { key: 'netCash', label: 'Net cash flow', fill: 'bg-slate-700', stroke: 'stroke-slate-700', border: 'border-slate-700', dashed: true },
  ];
  const values = months.flatMap((m) => series.map((s) => num(m[s.key], currency)));
  const empty = values.every((v) => v === 0);
  const hi = Math.max(1, ...values);
  const lo = Math.min(0, ...values);
  const W = 600;
  const H = 160;
  const pad = 8;
  const x = (i: number) => (months.length === 1 ? W / 2 : pad + (i * (W - pad * 2)) / (months.length - 1));
  const y = (v: number) => pad + ((hi - v) * (H - pad * 2)) / (hi - lo || 1);

  return (
    <figure className="space-y-3">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium text-slate-900">Cash flow trend <span className="font-normal text-slate-500">({currency})</span></span>
        <Legend series={series} />
      </figcaption>
      {empty ? (
        <p className="flex h-[160px] items-center justify-center rounded-md bg-slate-50 text-sm text-slate-500">No money has moved in these months yet.</p>
      ) : (
        <div>
          <div className="relative h-40">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" role="img" aria-label={`Cash flow trend, ${currency}, by month. Totals: ${summary(months, currency, series)}`}>
            <line x1={0} x2={W} y1={y(0)} y2={y(0)} className="stroke-slate-300" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            {series.map((s) => (
              <g key={s.key}>
                <polyline
                  fill="none"
                  className={s.stroke}
                  strokeWidth={2}
                  strokeDasharray={s.dashed ? '6 4' : undefined}
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  points={months.map((m, i) => `${x(i)},${y(num(m[s.key], currency))}`).join(' ')}
                />
              </g>
            ))}
          </svg>
          {/* Points are HTML so they stay round while the lines stretch to the card width. */}
          {series.map((s) =>
            months.map((m, i) => (
              <span
                key={`${s.key}-${m.month}`}
                className={`absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-white ${s.border}`}
                style={{ left: `${(x(i) / W) * 100}%`, top: `${(y(num(m[s.key], currency)) / H) * 100}%` }}
                title={`${s.label}, ${monthLabel(m.month)}: ${formatMoney(num(m[s.key], currency), currency)}`}
              />
            )),
          )}
          </div>
          <div className="relative mt-2 h-4 text-xs text-slate-500" aria-hidden="true">
            {months.map((m, i) => (
              <span key={m.month} className="absolute -translate-x-1/2" style={{ left: `${(x(i) / W) * 100}%` }}>{monthLabel(m.month)}</span>
            ))}
          </div>
        </div>
      )}
      <NumbersTable months={months} currency={currency} series={series} />
    </figure>
  );
}
