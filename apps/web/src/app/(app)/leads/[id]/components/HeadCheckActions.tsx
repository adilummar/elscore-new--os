"use client";

import * as React from 'react';
import { Check, Pencil, X } from 'lucide-react';

import { FormError } from '@/app/(app)/finance/components/FormBits';
import { usePermissions } from '@/components/providers/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { headCheckActions } from '@/lib/leads/quotation-rules';

import { rejectQuotationAction, verifyQuotationAction } from '../../actions';
import { plainError } from '@/lib/errors/plain-error';

/** Verify, Reject and Edit on one quotation. Used on the lead's Finance tab and on the Sales Head's list. */
export function HeadCheckActions({ quotation, leadId, onEdit, onDone }: {
  quotation: any;
  leadId: string;
  onEdit: (quotation: any) => void;
  onDone: (updated: any) => void;
}) {
  const { hasPermission } = usePermissions();
  const can = headCheckActions(quotation, { isHead: hasPermission('lead.reassign'), canCreate: hasPermission('quotation.create') });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [rejecting, setRejecting] = React.useState(false);

  if (!can.verify && !can.reject && !can.edit) return null;

  const verify = async () => {
    setBusy(true);
    setError(null);
    const result = await verifyQuotationAction(quotation.id, quotation.updatedAt, leadId).catch((e) => ({ ok: false as const, error: plainError(e, 'Could not verify the quotation.') }));
    setBusy(false);
    if (!result.ok) return setError(result.error);
    onDone(result.data);
  };

  return (
    <>
      {can.verify && (
        <Button size="sm" className="gap-1.5" onClick={verify} isLoading={busy} aria-label={`Verify ${quotation.quotationNumber}`}>
          <Check className="h-4 w-4" aria-hidden="true" /> Verify
        </Button>
      )}
      {can.edit && (
        <Button size="sm" variant="outline" className="gap-1.5" onClick={() => onEdit(quotation)} disabled={busy} aria-label={`${can.verify || can.reject ? 'Edit' : 'Correct'} ${quotation.quotationNumber}`}>
          <Pencil className="h-4 w-4" aria-hidden="true" /> {can.verify || can.reject ? 'Edit' : 'Correct'}
        </Button>
      )}
      {can.reject && (
        <Button size="sm" variant="ghost" className="gap-1.5 text-red-700" onClick={() => setRejecting(true)} disabled={busy} aria-label={`Reject ${quotation.quotationNumber}`}>
          <X className="h-4 w-4" aria-hidden="true" /> Reject
        </Button>
      )}
      {error && <p role="alert" className="w-full text-xs text-red-700 sm:text-right">{error}</p>}
      {rejecting && <RejectDialog quotation={quotation} leadId={leadId} onClose={() => setRejecting(false)} onDone={onDone} />}
    </>
  );
}

function RejectDialog({ quotation, leadId, onClose, onDone }: { quotation: any; leadId: string; onClose: () => void; onDone: (updated: any) => void }) {
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return setError('Say what must change');
    setBusy(true);
    setError(null);
    const result = await rejectQuotationAction(quotation.id, quotation.updatedAt, reason.trim(), leadId).catch((e) => ({ ok: false as const, error: plainError(e, 'Could not reject the quotation.') }));
    setBusy(false);
    if (!result.ok) return setError(result.error);
    onClose();
    onDone(result.data);
  }

  return (
    <Modal isOpen onClose={busy ? () => undefined : onClose} size="md">
      <form onSubmit={submit} className="space-y-4 p-1" noValidate>
        <h2 className="text-lg font-semibold text-slate-900">Reject {quotation.quotationNumber}</h2>
        <div>
          <label htmlFor="reject-reason" className="mb-1 block text-sm font-medium text-slate-700">What must change?</label>
          <textarea
            id="reject-reason"
            value={reason}
            maxLength={500}
            rows={3}
            autoFocus
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-md border border-slate-300 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>Back</Button>
          <Button type="submit" variant="danger" isLoading={busy}>Reject</Button>
        </div>
      </form>
    </Modal>
  );
}
