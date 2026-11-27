'use client';

import * as React from 'react';

import { Button } from '@/components/ui/Button';
import { RECONCILIATION_LABELS, SOURCE_LABELS, formatDate, formatMoney } from '@/lib/finance/format';
import type { LedgerEntry } from '@/lib/finance/types';
import { cn } from '@/lib/utils';

import { loadMoreEntriesAction } from '../actions';
import { FormError } from './FormBits';

export function EntriesTable({
  accountId,
  initial,
  initialCursor,
}: {
  accountId: string;
  initial: LedgerEntry[];
  initialCursor: string | null;
}) {
  const [entries, setEntries] = React.useState(initial);
  const [cursor, setCursor] = React.useState(initialCursor);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Server data changes after an action (router.refresh); start again from the fresh first page.
  React.useEffect(() => {
    setEntries(initial);
    setCursor(initialCursor);
  }, [initial, initialCursor]);

  async function loadMore() {
    if (!cursor) return;
    setBusy(true);
    setError(null);
    const result = await loadMoreEntriesAction(accountId, cursor);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setEntries((prev) => [...prev, ...result.data.data]);
    setCursor(result.data.pagination.nextCursor);
  }

  if (entries.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center">
        <p className="text-sm font-medium text-slate-900">No activity yet</p>
        <p className="mt-1 text-sm text-slate-500">Payments, expenses and transfers will show up here as they happen.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2.5">Date</th>
              <th className="px-4 py-2.5">Description</th>
              <th className="hidden px-4 py-2.5 sm:table-cell">Status</th>
              <th className="px-4 py-2.5 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {entries.map((e) => {
              const incoming = e.direction === 'MONEY_IN';
              return (
                <tr key={e.id} className={cn(e.status === 'REVERSED' && 'text-slate-400')}>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDate(e.entryDate)}</td>
                  <td className="px-4 py-3">
                    <p className={cn('font-medium', e.status === 'REVERSED' ? 'text-slate-400 line-through' : 'text-slate-900')}>{e.description}</p>
                    <p className="text-xs text-slate-500">
                      {SOURCE_LABELS[e.sourceModule] ?? e.sourceModule}
                      {e.bankReference && ` · ${e.bankReference}`}
                      {e.status === 'REVERSED' && ' · Reversed'}
                      {e.reversesEntryId && ' · Reversal'}
                    </p>
                  </td>
                  <td className="hidden px-4 py-3 text-slate-600 sm:table-cell">{RECONCILIATION_LABELS[e.reconciliation]}</td>
                  <td className={cn('whitespace-nowrap px-4 py-3 text-right font-medium', incoming ? 'text-brand-700' : 'text-slate-900')}>
                    {incoming ? '+' : '−'}
                    {formatMoney(e.amount, e.currency)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <FormError message={error} />
      {cursor && (
        <div className="text-center">
          <Button variant="outline" onClick={loadMore} isLoading={busy}>Show more</Button>
        </div>
      )}
    </div>
  );
}
