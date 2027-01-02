import * as React from 'react';

/** Why the offer was given and the note the parent reads. For staff screens only: the reason never goes to the parent. */
export function QuotationReasons({ quotation, className = '' }: {
  quotation: { offerReason?: string | null; quotationNotes?: string | null } | null | undefined;
  className?: string;
}) {
  if (!quotation?.offerReason && !quotation?.quotationNotes) return null;
  return (
    <div className={`space-y-1 break-words text-sm text-slate-700 [overflow-wrap:anywhere] ${className}`} data-testid="quotation-reasons">
      {quotation.offerReason && <p><span className="font-medium text-slate-900">Reason for the offer:</span> {quotation.offerReason}</p>}
      {quotation.quotationNotes && <p><span className="font-medium text-slate-900">Note to the family:</span> {quotation.quotationNotes}</p>}
    </div>
  );
}
