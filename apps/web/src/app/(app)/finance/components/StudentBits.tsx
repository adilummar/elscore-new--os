import * as React from 'react';

import type { AdditionalBill, HoursState } from '@/lib/finance/receivables';
import { cn } from '@/lib/utils';

export function HoursChip({ hours }: { hours: { state: HoursState; remaining: string; additionalBill: AdditionalBill } }) {
  const remaining = Number(hours.remaining);
  const { label, tone } =
    hours.state === 'NEGATIVE'
      ? hours.additionalBill === 'EXCEPTION_APPROVED'
        ? { label: `${Math.abs(remaining)}h over, not chargeable`, tone: 'bg-slate-100 text-slate-700' }
        : { label: `${Math.abs(remaining)}h over, no bill`, tone: 'bg-red-100 text-red-800' }
      : hours.state === 'ZERO'
        ? { label: 'No hours left', tone: 'bg-amber-100 text-amber-800' }
        : { label: `${remaining}h left`, tone: 'bg-brand-100 text-brand-800' };
  return <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold', tone)}>{label}</span>;
}
