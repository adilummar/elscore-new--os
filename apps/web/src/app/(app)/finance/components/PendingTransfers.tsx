'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { formatDate, formatMoney } from '@/lib/finance/format';
import type { Transfer } from '@/lib/finance/types';

import { approveTransferAction, cancelTransferAction, confirmTransferAction } from '../actions';
import { FormError } from './FormBits';

export function PendingTransfers({
  transfers,
  currentUserId,
  canConfirm,
  canApprove,
}: {
  transfers: Transfer[];
  currentUserId: string;
  canConfirm: boolean;
  canApprove: boolean;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  if (transfers.length === 0) return null;

  async function act(id: string, fn: (id: string) => Promise<{ ok: boolean } & { error?: string }>) {
    setBusyId(id);
    setError(null);
    const result = await fn(id);
    setBusyId(null);
    if (!result.ok) {
      setError(result.error ?? 'Something went wrong. Try again.');
      return;
    }
    router.refresh();
  }

  return (
    <section aria-label="Transfers waiting" className="space-y-3">
      <h2 className="text-base font-medium text-slate-900">Transfers waiting</h2>
      <FormError message={error} />
      <ul className="space-y-2">
        {transfers.map((t) => {
          const sourceCurrency = t.source?.currency ?? 'AED';
          const destinationCurrency = t.destination?.currency ?? sourceCurrency;
          const canApproveThis = canApprove && !t.approvedBy && t.createdBy !== currentUserId;
          return (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-surface px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">
                  {t.source?.name} to {t.destination?.name}
                </p>
                <p className="text-sm text-slate-500">
                  {formatMoney(t.amountSent, sourceCurrency)}
                  {sourceCurrency !== destinationCurrency && ` → ${formatMoney(t.amountReceived, destinationCurrency)}`} · {formatDate(t.transferDate)}
                  {t.approvedBy && ' · Approved'}
                </p>
              </div>
              <div className="flex gap-2">
                {canApproveThis && (
                  <Button size="sm" variant="outline" isLoading={busyId === t.id} onClick={() => act(t.id, approveTransferAction)}>
                    Approve
                  </Button>
                )}
                {canConfirm && (
                  <Button size="sm" isLoading={busyId === t.id} onClick={() => act(t.id, confirmTransferAction)}>
                    Confirm
                  </Button>
                )}
                {canConfirm && (
                  <Button size="sm" variant="ghost" disabled={busyId === t.id} onClick={() => act(t.id, cancelTransferAction)}>
                    Cancel
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
