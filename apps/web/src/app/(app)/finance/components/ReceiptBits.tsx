import * as React from 'react';
import { Download } from 'lucide-react';

import { RECEIPT_STATUS_LABELS, type ReceiptStatus } from '@/lib/finance/money-in';
import { cn } from '@/lib/utils';

/** Receipt status in words; colour is only a second cue. */
export function ReceiptStatusChip({ status }: { status: ReceiptStatus }) {
  return (
    <span
      className={cn(
        'inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset',
        status === 'GENERATED' ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-red-50 text-red-800 ring-red-200',
      )}
    >
      {RECEIPT_STATUS_LABELS[status]}
    </span>
  );
}

/** Downloads the receipt as a PDF through the web app (the session cookie goes with it). */
export function ReceiptDownloadLink({ id, label, compact = false }: { id: string; label: string; compact?: boolean }) {
  return (
    <a
      href={`/web-api/finance/receipts/${id}/pdf`}
      download
      aria-label={`Download ${label} as PDF`}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md font-medium text-brand-700 hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40',
        compact ? 'min-h-[44px] px-2 text-sm' : 'h-10 border border-slate-300 px-4 text-sm text-slate-700 hover:bg-slate-50',
      )}
    >
      <Download className="h-4 w-4" aria-hidden="true" />
      {compact ? 'PDF' : 'Download PDF'}
    </a>
  );
}
