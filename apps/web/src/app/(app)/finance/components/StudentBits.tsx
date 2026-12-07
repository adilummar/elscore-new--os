import * as React from 'react';

import { ADDITIONAL_BILL_LABELS, type AdditionalBill, type HoursState } from '@/lib/finance/receivables';
import { cn } from '@/lib/utils';

const chip = 'inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset';

/** Hour balance in words; colour is only a second cue. */
export function HoursChip({ hours }: { hours: { state: HoursState; remaining: string; purchased: string; consumed: string; additionalBill: AdditionalBill } }) {
  const remaining = Number(hours.remaining);
  const { label, tone } =
    Number(hours.purchased) === 0 && Number(hours.consumed) === 0
      ? { label: 'No hours bought', tone: 'bg-slate-50 text-slate-600 ring-slate-200' }
      : hours.state === 'NEGATIVE'
      ? hours.additionalBill === 'EXCEPTION_APPROVED'
        ? { label: `${Math.abs(remaining)}h over, not chargeable`, tone: 'bg-slate-100 text-slate-700 ring-slate-200' }
        : { label: `${Math.abs(remaining)}h over, no bill`, tone: 'bg-red-50 text-red-800 ring-red-200' }
      : hours.state === 'ZERO'
        ? { label: 'No hours left', tone: 'bg-amber-50 text-amber-800 ring-amber-200' }
        : { label: `${remaining}h left`, tone: 'bg-brand-50 text-brand-800 ring-brand-200' };
  return <span className={cn(chip, tone)}>{label}</span>;
}

/** Whether hours taught beyond what was bought have been billed, excused, or still need a bill. */
export function AdditionalBillChip({ status }: { status: AdditionalBill }) {
  if (status === 'NOT_REQUIRED') return <span className="text-xs text-slate-500">{ADDITIONAL_BILL_LABELS.NOT_REQUIRED}</span>;
  const tone =
    status === 'BILL_MISSING'
      ? 'bg-red-50 text-red-800 ring-red-200'
      : status === 'BILL_CREATED'
        ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
        : 'bg-slate-100 text-slate-700 ring-slate-200';
  return <span className={cn(chip, tone)}>{ADDITIONAL_BILL_LABELS[status]}</span>;
}
