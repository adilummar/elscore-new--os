import * as React from 'react';

import { PAYMENT_STATUS_LABELS } from '@/lib/finance/format';
import type { PaymentStatus } from '@/lib/finance/money-in';
import { cn } from '@/lib/utils';

const TONES: Record<PaymentStatus, string> = {
  UNPAID: 'bg-slate-100 text-slate-700',
  PARTIALLY_PAID: 'bg-blue-100 text-blue-800',
  PAID: 'bg-brand-100 text-brand-800',
  OVERDUE: 'bg-red-100 text-red-800',
  CANCELLED: 'bg-slate-100 text-slate-500 line-through',
};

export function PaymentStatusChip({ status }: { status: PaymentStatus }) {
  return (
    <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold', TONES[status])}>
      {PAYMENT_STATUS_LABELS[status]}
    </span>
  );
}
