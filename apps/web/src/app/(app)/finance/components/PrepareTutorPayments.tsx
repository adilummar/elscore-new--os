'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { formatMoney } from '@/lib/finance/format';
import type { PrepareResult, PreviewRow } from '@/lib/finance/tutor-payments';

import { prepareTutorPaymentsAction, previewTutorPaymentsAction } from '../actions';
import { Field, FormError, inputClass } from './FormBits';

/** Pick a month, see what would be included, then build the statements. */
export function PrepareTutorPayments({ defaultPeriod }: { defaultPeriod: string }) {
  const router = useRouter();
  const [period, setPeriod] = React.useState(defaultPeriod);
  const [rows, setRows] = React.useState<PreviewRow[] | null>(null);
  const [result, setResult] = React.useState<PrepareResult | null>(null);
  const [busy, setBusy] = React.useState<'preview' | 'prepare' | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function preview() {
    if (!period) return setError('Pick a month');
    setBusy('preview');
    setError(null);
    setResult(null);
    const res = await previewTutorPaymentsAction(period);
    setBusy(null);
    if (!res.ok) return setError(res.error);
    setRows(res.data);
  }

  async function prepare() {
    setBusy('prepare');
    setError(null);
    const res = await prepareTutorPaymentsAction(period);
    setBusy(null);
    if (!res.ok) return setError(res.error);
    setResult(res.data);
    setRows(null);
    router.refresh();
  }

  return (
    <section aria-label="Prepare tutor payments" className="space-y-4 rounded-lg border border-slate-200 bg-surface p-5">
      <div>
        <h2 className="text-base font-medium text-slate-900">Prepare a month</h2>
        <p className="mt-1 text-sm text-slate-500">Builds each tutor&apos;s statement from classes that were verified and are not on a statement yet.</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-48">
          <Field label="Month">
            <input type="month" className={inputClass} value={period} onChange={(e) => { setPeriod(e.target.value); setRows(null); }} />
          </Field>
        </div>
        <Button variant="outline" isLoading={busy === 'preview'} onClick={preview}>See what is ready</Button>
      </div>
      <FormError message={error} />

      {rows && rows.length === 0 && <p className="text-sm text-slate-500">No verified classes are waiting for that month.</p>}
      {rows && rows.length > 0 && (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-md border border-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">Tutor</th>
                  <th className="px-3 py-2 text-right">Classes</th>
                  <th className="px-3 py-2 text-right">Hours</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={`${r.tutorUserId}-${r.currency}`}>
                    <td className="px-3 py-2 text-slate-900">
                      {r.tutorName}
                      {r.needAttention > 0 && <span className="ml-2 text-xs text-amber-700">{r.needAttention} need attention</span>}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-600">{r.classes}</td>
                    <td className="px-3 py-2 text-right text-slate-600">{Number(r.eligibleHours)}</td>
                    <td className="px-3 py-2 text-right font-medium text-slate-900">{formatMoney(r.estimatedAmount, r.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button isLoading={busy === 'prepare'} onClick={prepare}>Prepare {rows.length} statement{rows.length === 1 ? '' : 's'}</Button>
        </div>
      )}
      {result && (
        <p role="status" className="text-sm text-slate-700">
          Done: {result.statementsCreated} created, {result.statementsUpdated} updated, {result.classesAdded} classes added
          {result.classesLeftForNextPeriod > 0 && `, ${result.classesLeftForNextPeriod} left for next month because their statement was already finalized`}.
        </p>
      )}
    </section>
  );
}
