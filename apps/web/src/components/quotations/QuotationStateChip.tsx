import { QUOTATION_STATE_LABELS, type QuotationState } from '@/lib/leads/quotation-rules';
import { cn } from '@/lib/utils';

const STYLES: Record<QuotationState, string> = {
  UNVERIFIED: 'border-amber-200 bg-amber-50 text-amber-800',
  HEAD_REJECTED: 'border-red-200 bg-red-50 text-red-800',
  VERIFIED: 'border-sky-200 bg-sky-50 text-sky-800',
  NOT_SENT: 'border-slate-200 bg-slate-50 text-slate-700',
  WITHDRAWN: 'border-slate-200 bg-slate-50 text-slate-700',
  WAITING: 'border-amber-200 bg-amber-50 text-amber-800',
  RETURNED: 'border-orange-200 bg-orange-50 text-orange-900',
  RESEND: 'border-orange-200 bg-orange-50 text-orange-900',
  REJECTED: 'border-red-200 bg-red-50 text-red-800',
  ACCEPTED: 'border-emerald-200 bg-emerald-50 text-emerald-800',
};

/** Where a quotation stands with the Sales Head and Finance, the same words for Sales, Mentors and Finance. */
export function QuotationStateChip({ state }: { state: QuotationState }) {
  return (
    <span data-state={state} className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium', STYLES[state])}>
      {QUOTATION_STATE_LABELS[state]}
    </span>
  );
}
