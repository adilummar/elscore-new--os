'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { formatMoney, formatPeriod } from '@/lib/finance/format';
import type { VariablePayApproval } from '@/lib/finance/payroll';

import { decideVariablePayAction } from '../actions';

export function VariablePayList({ items }: { items: VariablePayApproval[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [rejecting, setRejecting] = React.useState<VariablePayApproval | null>(null);
  const [reason, setReason] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  async function decide(item: VariablePayApproval, approve: boolean, why?: string) {
    setError(null);
    setBusyId(item.id);
    const res = await decideVariablePayAction(item.id, approve, why);
    setBusyId(null);
    if (!res.ok) return setError(res.error);
    setRejecting(null);
    router.refresh();
  }

  if (items.length === 0) {
    return <p className="rounded-md border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Nothing is waiting for your approval.</p>;
  }

  return (
    <div className="space-y-3">
      {error && !rejecting && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">
                {item.employee.name} <span className="font-normal text-slate-500">· {item.employee.number} · {item.employee.department}</span>
              </p>
              <p className="text-sm text-slate-700">
                {item.label}: <span className="font-semibold tabular-nums">{formatMoney(item.amount, item.currency)}</span>
              </p>
              <p className="text-xs text-slate-500">{formatPeriod(item.run.period)} payroll · {item.run.businessId}</p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={busyId === item.id} onClick={() => { setReason(''); setError(null); setRejecting(item); }}>Turn down</Button>
              <Button size="sm" disabled={busyId === item.id} onClick={() => decide(item, true)}>{busyId === item.id ? 'Saving…' : 'Approve'}</Button>
            </div>
          </li>
        ))}
      </ul>
      <Modal isOpen={!!rejecting} onClose={() => setRejecting(null)} size="md">
        {rejecting && (
          <div className="space-y-4 p-1">
            <h2 className="text-lg font-semibold text-slate-900">Turn down {rejecting.label}?</h2>
            <p className="text-sm text-slate-600">
              {formatMoney(rejecting.amount, rejecting.currency)} comes off {rejecting.employee.name}&apos;s {formatPeriod(rejecting.run.period)} pay. HR sees your reason.
            </p>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Reason</span>
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm" />
            </label>
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRejecting(null)}>Cancel</Button>
              <Button disabled={!reason.trim() || busyId === rejecting.id} onClick={() => decide(rejecting, false, reason.trim())}>Turn down</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
