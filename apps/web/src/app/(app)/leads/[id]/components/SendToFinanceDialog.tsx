"use client";

import * as React from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Send } from 'lucide-react';
import { sendQuotationToFinanceAction } from '../../actions';
import { amountDueLabel } from '@/lib/leads/quotation-rules';

const money = (currency: string, value: unknown) =>
  `${currency} ${Number(value ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/**
 * Confirm sending one quotation to Finance. Sales must tick that the payment screenshot was shared.
 * Finance sees only quotations sent this way; sending cannot be undone (owner decision 2026-12-14).
 */
export function SendToFinanceDialog({
  quotation,
  leadId,
  studentName,
  isOpen,
  onClose,
  onSent,
}: {
  quotation: any;
  leadId: string;
  studentName: string;
  isOpen: boolean;
  onClose: () => void;
  onSent: (updated: any) => void;
}) {
  const cancelRef = React.useRef<HTMLButtonElement>(null);
  const [screenshotShared, setScreenshotShared] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isOpen) return;
    setScreenshotShared(false);
    setError(null);
    setLoading(false);
    cancelRef.current?.focus();
  }, [isOpen, quotation?.id]);

  const handleSend = async () => {
    if (loading || !screenshotShared) return;
    setLoading(true);
    setError(null);
    try {
      const updated = await sendQuotationToFinanceAction(quotation.id, true, leadId);
      onSent(updated);
      onClose();
    } catch (e: any) {
      if (e instanceof Error && e.message === 'UNAUTHORIZED') throw e;
      setError(e?.message || 'Could not send the quotation to Finance.');
    } finally {
      setLoading(false);
    }
  };

  const currency = quotation?.currency ?? 'AED';
  const hasOffer = quotation?.offerMonthlyTotal != null;

  return (
    <Modal isOpen={isOpen} onClose={loading ? () => undefined : onClose} size="md">
      <h2 className="text-lg font-bold text-slate-900">Send {quotation?.quotationNumber} to Finance</h2>
      <p className="mt-1 text-sm text-slate-600">Finance will see this quotation. Quotations you do not send are not shown to Finance.</p>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Student</dt>
          <dd className="mt-0.5 font-medium text-slate-900">{studentName || quotation?.studentName || '-'}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{amountDueLabel(quotation?.registrationFee)}</dt>
          <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums">{money(currency, quotation?.totalAmountDue)}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Monthly fee</dt>
          <dd className="mt-0.5 tabular-nums text-slate-900">
            {hasOffer ? (
              <>
                <span className="font-semibold text-emerald-700">{money(currency, quotation.offerMonthlyTotal)}</span>{' '}
                <s className="text-slate-500">{money(currency, quotation.normalMonthlyTotal)}</s>
                <span className="ml-1 text-xs text-slate-600">with offer</span>
              </>
            ) : money(currency, quotation?.normalMonthlyTotal)}
          </dd>
        </div>
      </dl>

      <label
        htmlFor="screenshot-shared"
        className={`mt-4 flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm transition-colors ${screenshotShared ? 'border-emerald-300 bg-emerald-50' : 'border-slate-300 bg-white hover:border-slate-400'}`}
      >
        <input
          id="screenshot-shared"
          type="checkbox"
          checked={screenshotShared}
          onChange={(e) => setScreenshotShared(e.target.checked)}
          disabled={loading}
          className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-emerald-600 focus:ring-2 focus:ring-emerald-500"
          aria-describedby="screenshot-shared-help"
        />
        <span>
          <span className="font-medium text-slate-900">Payment screenshot shared with Finance</span>
          <span id="screenshot-shared-help" className="mt-0.5 block text-slate-600">Required. Tick once the family&apos;s payment screenshot has been sent to Finance.</span>
        </span>
      </label>

      <p className="mt-3 text-sm text-amber-800">Sending cannot be undone.</p>

      {error && <p className="mt-3 rounded-md bg-red-50 p-3 text-sm text-red-700" role="alert">{error}</p>}

      <div className="flex justify-end gap-3 pt-5">
        <Button ref={cancelRef} type="button" variant="outline" onClick={onClose} disabled={loading}>
          Cancel
        </Button>
        <Button type="button" onClick={handleSend} isLoading={loading} disabled={loading || !screenshotShared} className="gap-1.5">
          <Send className="h-4 w-4" aria-hidden="true" />
          Send to Finance
        </Button>
      </div>
    </Modal>
  );
}
