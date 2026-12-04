import * as React from 'react';

import { PAYMENT_STATUS_LABELS } from '@/lib/finance/format';
import type { PaymentStatus, VerificationState } from '@/lib/finance/money-in';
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

const VERIFICATION: Record<VerificationState, { label: string; tone: string }> = {
  PENDING_VERIFICATION: { label: 'Pending', tone: 'bg-amber-50 text-amber-800 ring-amber-200' },
  VERIFIED: { label: 'Verified', tone: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  RETURNED: { label: 'Returned', tone: 'bg-orange-50 text-orange-800 ring-orange-200' },
  REJECTED: { label: 'Rejected', tone: 'bg-red-50 text-red-800 ring-red-200' },
};

/** A submitted payment's verification state, in words (colour is only a second cue). */
export function VerificationChip({ status }: { status: VerificationState }) {
  return (
    <span className={cn('inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset', VERIFICATION[status].tone)}>
      {VERIFICATION[status].label}
    </span>
  );
}
