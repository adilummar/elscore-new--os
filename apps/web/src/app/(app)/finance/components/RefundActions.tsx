'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { formatMoney } from '@/lib/finance/format';
import type { RefundRow } from '@/lib/finance/refunds';
import type { Currency } from '@/lib/finance/types';

import { cancelRefundAction, decideRefundAction, requestRefundAction } from '../actions';
import { Field, FormError, inputClass, normaliseAmount } from './FormBits';

/** Shown next to a verified collection on a bill. */
export function RequestRefundButton({ collectionId, label, amount, currency }: { collectionId: string; label: string; amount: string; currency: Currency }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [value, setValue] = React.useState(Number(amount).toFixed(2));
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Refund</Button>
      <Modal isOpen={open} onClose={() => setOpen(false)}>
        <form
          className="space-y-4 p-1"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            const n = normaliseAmount(value);
            if (!n) return setError('Enter an amount like 150.00');
            if (Number(n) > Number(amount)) return setError(`That is more than the ${formatMoney(amount, currency)} collected`);
            if (!reason.trim()) return setError('Say why this is being refunded');
            setBusy(true);
            setError(null);
            const result = await requestRefundAction({ collectionId, amount: n, reason: reason.trim() });
            setBusy(false);
            if (!result.ok) return setError(result.error);
            setOpen(false);
            router.refresh();
          }}
        >
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Refund from {label}</h2>
            <p className="mt-1 text-sm text-slate-500">A manager approves it first. Then it is paid from an account like any other payment out.</p>
          </div>
          <Field label={`Amount (${currency})`}>
            <input className={inputClass} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
          </Field>
          <Field label="Reason">
            <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Back</Button>
            <Button type="submit" isLoading={busy}>Ask for refund</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function RefundDecision({ refund, currentUserId, canDecide }: { refund: RefundRow; currentUserId: string; canDecide: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [rejecting, setRejecting] = React.useState(false);
  const [note, setNote] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  async function act(key: string, fn: () => ReturnType<typeof decideRefundAction>) {
    setBusy(key);
    setError(null);
    const result = await fn();
    setBusy(null);
    if (!result.ok) return setError(result.error);
    setRejecting(false);
    router.refresh();
  }

  if (refund.status !== 'REQUESTED') return null;
  const mine = refund.requestedBy === currentUserId;
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-2">
        {canDecide && !mine && (
          <>
            <Button size="sm" isLoading={busy === 'approve'} onClick={() => act('approve', () => decideRefundAction(refund.id, true))}>Approve</Button>
            <Button size="sm" variant="ghost" onClick={() => setRejecting(true)}>Reject</Button>
          </>
        )}
        {mine && <Button size="sm" variant="ghost" isLoading={busy === 'cancel'} onClick={() => act('cancel', () => cancelRefundAction(refund.id))}>Withdraw</Button>}
      </div>
      {canDecide && mine && <p className="text-xs text-slate-500">You asked for this, so someone else decides.</p>}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      <Modal isOpen={rejecting} onClose={() => setRejecting(false)}>
        <form
          className="space-y-4 p-1"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!note.trim()) return setError('Say why it is being rejected');
            void act('reject', () => decideRefundAction(refund.id, false, note.trim()));
          }}
        >
          <h2 className="text-lg font-semibold text-slate-900">Reject {refund.businessId}</h2>
          <Field label="Reason">
            <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
          </Field>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setRejecting(false)}>Back</Button>
            <Button type="submit" variant="danger" isLoading={busy === 'reject'}>Reject refund</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
