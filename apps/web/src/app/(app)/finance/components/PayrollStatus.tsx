import * as React from 'react';

import type { PayrollEntryRow, PayrollPaymentState, RunState } from '@/lib/finance/payroll';
import { cn } from '@/lib/utils';

/** Payroll statuses in the client's words (Module 8). */
export const RUN_STATUS_LABELS: Record<RunState, string> = {
  PREPARING: 'Preparing',
  PENDING_REVIEW: 'Pending Finance review',
  RETURNED: 'Returned',
  FINALIZED: 'Finalized',
  CANCELLED: 'Cancelled',
};

export const PAYROLL_PAYMENT_LABELS: Record<PayrollPaymentState, string> = {
  NOT_FINAL: 'Not final yet',
  UNPAID: 'Unpaid',
  PARTIALLY_PAID: 'Partially paid',
  PAID: 'Paid',
  NOTHING_TO_PAY: 'Nothing to pay',
  CANCELLED: 'Cancelled',
};

const CHIP = 'inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset';

const RUN_TONES: Record<RunState, string> = {
  PREPARING: 'bg-slate-50 text-slate-700 ring-slate-500/20',
  PENDING_REVIEW: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  RETURNED: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  FINALIZED: 'bg-brand-50 text-brand-800 ring-brand-600/20',
  CANCELLED: 'bg-slate-50 text-slate-500 ring-slate-500/20',
};

const PAYMENT_TONES: Record<PayrollPaymentState, string> = {
  NOT_FINAL: 'bg-slate-50 text-slate-500 ring-slate-500/20',
  UNPAID: 'bg-slate-50 text-slate-700 ring-slate-500/20',
  PARTIALLY_PAID: 'bg-blue-50 text-blue-800 ring-blue-600/20',
  PAID: 'bg-brand-50 text-brand-800 ring-brand-600/20',
  NOTHING_TO_PAY: 'bg-slate-50 text-slate-500 ring-slate-500/20',
  CANCELLED: 'bg-slate-50 text-slate-500 ring-slate-500/20',
};

export function runStatus(run: { status: RunState }): { label: string; tone: string } {
  return { label: RUN_STATUS_LABELS[run.status], tone: RUN_TONES[run.status] };
}

export function RunChip({ run }: { run: { status: RunState } }) {
  const { label, tone } = runStatus(run);
  return <span className={cn(CHIP, tone)}>{label}</span>;
}

export function RunPaymentChip({ status }: { status: PayrollPaymentState }) {
  return <span className={cn(CHIP, PAYMENT_TONES[status])}>{PAYROLL_PAYMENT_LABELS[status]}</span>;
}

export function entryPayLabel(e: Pick<PayrollEntryRow, 'expense' | 'netPay'>): { label: string; tone: string } {
  if (!e.expense) return Number(e.netPay) > 0 ? { label: 'Not final yet', tone: 'text-slate-500' } : { label: 'Nothing to pay', tone: 'text-slate-500' };
  switch (e.expense.paymentStatus) {
    case 'PAID':
      return { label: 'Paid', tone: 'text-brand-700' };
    case 'PARTIALLY_PAID':
      return { label: 'Partially paid', tone: 'text-blue-700' };
    case 'CANCELLED':
      return { label: 'Cancelled', tone: 'text-slate-500' };
    default:
      return { label: 'Unpaid', tone: 'text-slate-700' };
  }
}
