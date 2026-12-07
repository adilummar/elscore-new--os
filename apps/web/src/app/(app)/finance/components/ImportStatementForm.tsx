'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Upload } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { formatDate, formatMoney } from '@/lib/finance/format';
import type { Currency, ParsedCsv } from '@/lib/finance/types';

import { importStatementAction, parseCsvAction } from '../actions';
import { Field, FormError, fromCents, inputClass, toCents } from './FormBits';

const PREVIEW_ROWS = 6;

function lastDayOfMonth(isoDate: string): string {
  const d = new Date(isoDate + 'T00:00:00Z');
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
}

export function ImportStatementForm({ accountId, currency }: { accountId: string; currency: Currency }) {
  const router = useRouter();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = React.useState<string | null>(null);
  const [parsed, setParsed] = React.useState<ParsedCsv | null>(null);
  const [parsing, setParsing] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [periodStart, setPeriodStart] = React.useState('');
  const [periodEnd, setPeriodEnd] = React.useState('');
  const [opening, setOpening] = React.useState('');
  const [closing, setClosing] = React.useState('');
  const [closingTouched, setClosingTouched] = React.useState(false);

  const lines = parsed?.lines ?? [];
  const netCents = lines.reduce((sum, l) => sum + (l.direction === 'MONEY_IN' ? 1 : -1) * (toCents(l.amount) ?? 0), 0);
  const openingCents = toCents(opening);
  const closingCents = toCents(closing);

  // Closing balance follows from opening + the lines unless the person typed their own.
  React.useEffect(() => {
    if (!closingTouched && openingCents !== null && lines.length > 0) setClosing(fromCents(openingCents + netCents));
  }, [openingCents, netCents, closingTouched, lines.length]);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setError(null);
    setParsed(null);
    setParsing(true);
    const text = await file.text();
    const result = await parseCsvAction(text);
    setParsing(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setParsed(result.data);
    const dates = result.data.lines.map((l) => l.lineDate).sort();
    if (dates.length > 0) {
      setPeriodStart(dates[0].slice(0, 8) + '01');
      setPeriodEnd(lastDayOfMonth(dates[dates.length - 1]));
    }
  }

  const gap = openingCents !== null && closingCents !== null ? closingCents - (openingCents + netCents) : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (lines.length === 0) return setError('Choose a statement file first');
    if (!periodStart || !periodEnd) return setError('Set the statement period');
    if (openingCents === null) return setError('Enter the opening balance shown on the statement');
    if (closingCents === null) return setError('Enter the closing balance shown on the statement');
    if (gap !== 0) return setError(`The lines don't add up to the balances (off by ${fromCents(gap ?? 0)}). Check the opening and closing balance.`);

    setBusy(true);
    setError(null);
    const result = await importStatementAction(accountId, {
      periodStart,
      periodEnd,
      openingBalance: fromCents(openingCents),
      closingBalance: fromCents(closingCents),
      lines: lines.map((l) => ({ lineDate: l.lineDate, description: l.description, reference: l.reference, direction: l.direction, amount: l.amount })),
    });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    router.push(`/finance/statements/${result.data.id}`);
  }

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <div>
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="sr-only" onChange={onFile} aria-label="Bank statement CSV file" />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-surface px-6 py-10 text-center transition-colors hover:border-brand-500 hover:bg-slate-50"
        >
          <Upload className="h-6 w-6 text-slate-400" aria-hidden="true" />
          <span className="text-sm font-medium text-slate-900">{fileName ?? 'Choose your bank statement (CSV)'}</span>
          <span className="text-xs text-slate-500">Download it from your bank as CSV. It needs a Date column and either Debit and Credit columns or one Amount column.</span>
        </button>
        {parsing && <p className="mt-2 text-sm text-slate-500">Reading the file…</p>}
      </div>

      {parsed && parsed.errors.length > 0 && (
        <div role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">{parsed.errors.length} row{parsed.errors.length === 1 ? '' : 's'} couldn&apos;t be read and will be left out</p>
          <ul className="mt-1 list-disc pl-5">
            {parsed.errors.slice(0, 5).map((er) => (
              <li key={er.row}>Line {er.row}: {er.message}</li>
            ))}
            {parsed.errors.length > 5 && <li>and {parsed.errors.length - 5} more</li>}
          </ul>
          <p className="mt-2">Fix the file and choose it again if those rows matter.</p>
        </div>
      )}

      {lines.length > 0 && (
        <>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-surface">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Description</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.slice(0, PREVIEW_ROWS).map((l) => (
                  <tr key={l.rowNumber}>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{formatDate(l.lineDate)}</td>
                    <td className="px-4 py-2.5 text-slate-900">{l.description}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
                      {l.direction === 'MONEY_IN' ? '+' : '−'}
                      {formatMoney(l.amount, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-500">
              {lines.length} transaction{lines.length === 1 ? '' : 's'}
              {lines.length > PREVIEW_ROWS && ` (showing the first ${PREVIEW_ROWS})`} · net {formatMoney(fromCents(netCents), currency)}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Statement starts">
              <input type="date" className={inputClass} value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
            </Field>
            <Field label="Statement ends">
              <input type="date" className={inputClass} value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
            </Field>
            <Field label={`Opening balance (${currency})`} hint="The balance at the top of the statement">
              <input className={inputClass} inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="0.00" />
            </Field>
            <Field
              label={`Closing balance (${currency})`}
              hint={closingTouched ? 'Check it against the bottom of the statement' : 'Worked out from the lines. Change it if your statement shows a different figure.'}
            >
              <input
                className={inputClass}
                inputMode="decimal"
                value={closing}
                onChange={(e) => {
                  setClosingTouched(true);
                  setClosing(e.target.value);
                }}
                placeholder="0.00"
              />
            </Field>
          </div>

          {gap !== null && gap !== 0 && (
            <p className="text-sm text-amber-800">The lines don&apos;t add up to these balances (off by {formatMoney(fromCents(gap), currency)}).</p>
          )}
        </>
      )}

      <FormError message={error} />

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button>
        <Button type="submit" isLoading={busy} disabled={lines.length === 0}>Import statement</Button>
      </div>
    </form>
  );
}
