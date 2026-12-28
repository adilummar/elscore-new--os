'use client';

import * as React from 'react';
import { Download } from 'lucide-react';

import { classStatementAction } from '@/app/(app)/finance/actions';
import { Input } from '@/components/ui/Input';
import { StatementRange, StatementSummary, quickRanges, rangeProblem, statementPdfHref, summaryText } from '@/lib/finance/class-statement';
import { businessTodayIso } from '@/lib/time';

/** The classes a student took between two dates, as a PDF the parent can be sent. Shown beside the bills. */
export function ClassStatement({ studentId, today = businessTodayIso() }: { studentId: string; today?: string }) {
  const choices = quickRanges(today);
  const [range, setRange] = React.useState<StatementRange>({ from: choices[0].from, to: choices[0].to });
  const [summary, setSummary] = React.useState<StatementSummary | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const problem = rangeProblem(range);

  React.useEffect(() => {
    setSummary(null);
    setError(null);
    if (problem) return undefined;
    let current = true;
    // A short wait, so typing a date does not ask for every keystroke.
    const timer = setTimeout(async () => {
      const result = await classStatementAction(studentId, range).catch(() => ({ ok: false as const, error: 'Could not count the classes. Try again.' }));
      if (!current) return;
      if (result.ok) setSummary(result.data);
      else setError(result.error);
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [studentId, range, problem]);

  const ready = !problem && !!summary && summary.classes > 0;
  return (
    <section aria-label="Class statement" className="space-y-3" data-testid="class-statement">
      <h2 className="text-base font-semibold text-slate-900">Class statement</h2>
      <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Dates">
          {choices.map((c) => {
            const on = c.from === range.from && c.to === range.to;
            return (
              <button
                key={c.label}
                type="button"
                aria-pressed={on}
                onClick={() => setRange({ from: c.from, to: c.to })}
                className={`min-h-[36px] rounded-full border px-3 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${on ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}
              >
                {c.label}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">From</span>
            <Input type="date" value={range.from} max={range.to || undefined} onChange={(e) => setRange({ ...range, from: e.target.value })} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">To</span>
            <Input type="date" value={range.to} min={range.from || undefined} onChange={(e) => setRange({ ...range, to: e.target.value })} />
          </label>
          {ready ? (
            <a href={statementPdfHref(studentId, range)} download className="inline-flex h-10 items-center gap-1.5 rounded-md bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2">
              <Download className="h-4 w-4" aria-hidden="true" />
              Download PDF
            </a>
          ) : (
            <button type="button" disabled className="inline-flex h-10 cursor-not-allowed items-center gap-1.5 rounded-md bg-slate-200 px-4 text-sm font-medium text-slate-600">
              <Download className="h-4 w-4" aria-hidden="true" />
              Download PDF
            </button>
          )}
        </div>
        <p role="status" className={`text-sm ${problem || error ? 'text-red-700' : 'text-slate-600'}`}>
          {problem ?? error ?? (summary ? summaryText(summary) : 'Counting the classes…')}
        </p>
      </div>
    </section>
  );
}
