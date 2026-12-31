'use client';

import * as React from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { INDIA_TIMEZONE } from '@/lib/time';

/** The India calendar day (YYYY-MM-DD) of a moment, or '' when there is none. */
const indiaDay = (iso: string) => {
  const at = new Date(iso);
  return iso && !Number.isNaN(at.getTime()) ? at.toLocaleDateString('en-CA', { timeZone: INDIA_TIMEZONE }) : '';
};
const DATE_INPUT = 'h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

export function PeriodSelector({
  currentPeriod,
  currentFrom,
  currentTo,
  className,
}: {
  currentPeriod: string;
  currentFrom: string;
  currentTo: string;
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [custom, setCustom] = React.useState(!!currentFrom);
  const [from, setFrom] = React.useState(indiaDay(currentFrom));
  const [to, setTo] = React.useState(indiaDay(currentTo));
  const problem = !from || !to ? 'Choose both dates.' : from > to ? 'The end date is before the start date.' : null;

  const open = (set: Record<string, string>) => {
    const params = new URLSearchParams(searchParams?.toString() || '');
    params.delete('from');
    params.delete('to');
    Object.entries(set).forEach(([key, value]) => params.set(key, value));
    router.push(`${pathname || '/dashboard/ceo'}?${params.toString()}`);
  };

  // Whole India days, both included.
  const applyDates = (e: React.FormEvent) => {
    e.preventDefault();
    if (problem) return;
    open({ period: 'custom', from: new Date(`${from}T00:00:00.000+05:30`).toISOString(), to: new Date(`${to}T23:59:59.999+05:30`).toISOString() });
  };

  const handlePeriodChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setCustom(val === 'custom');
    if (val !== 'custom') open({ period: val });
  };

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className || ''}`}>
      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Period:</span>
      <select
        className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-lg px-2.5 py-1 text-xs font-medium outline-none focus:ring-1 focus:ring-brand-500 shadow-xs cursor-pointer"
        value={custom ? 'custom' : currentPeriod}
        onChange={handlePeriodChange}
      >
        <option value="month">This Month</option>
        <option value="today">Today</option>
        <option value="7d">Last 7 Days</option>
        <option value="30d">Last 30 Days</option>
        <option value="custom">Custom dates</option>
      </select>
      {custom && (
        <form onSubmit={applyDates} className="flex flex-wrap items-center gap-2">
          <input type="date" aria-label="From" className={DATE_INPUT} value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          <span className="text-xs text-slate-500 dark:text-slate-400">to</span>
          <input type="date" aria-label="To" className={DATE_INPUT} value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          <Button type="submit" size="sm" variant="outline" disabled={!!problem}>Apply</Button>
          {problem && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-900">{problem}</span>}
        </form>
      )}
    </div>
  );
}

