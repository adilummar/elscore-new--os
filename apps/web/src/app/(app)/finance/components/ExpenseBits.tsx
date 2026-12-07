import * as React from 'react';

import type { Expense } from '@/lib/finance/expenses';
import { cn } from '@/lib/utils';

const chip = 'inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset';

/** One plain status that combines review and payment, for places with room for a single chip. */
export function expenseStatus(e: Pick<Expense, 'verification' | 'paymentStatus' | 'requiresApproval' | 'cancelledAt'>): { label: string; tone: string } {
  if (e.cancelledAt) return { label: 'Cancelled', tone: 'bg-slate-100 text-slate-500' };
  switch (e.verification) {
    case 'PENDING_VERIFICATION':
      return { label: 'To verify', tone: 'bg-amber-100 text-amber-800' };
    case 'RETURNED':
      return { label: 'Sent back', tone: 'bg-amber-100 text-amber-800' };
    case 'REJECTED':
      return { label: 'Rejected', tone: 'bg-red-100 text-red-800' };
    default:
      break;
  }
  if (e.requiresApproval) return { label: 'Needs approval', tone: 'bg-blue-100 text-blue-800' };
  if (e.paymentStatus === 'PAID') return { label: 'Paid', tone: 'bg-brand-100 text-brand-800' };
  if (e.paymentStatus === 'PARTIALLY_PAID') return { label: 'Part paid', tone: 'bg-blue-100 text-blue-800' };
  return { label: 'To pay', tone: 'bg-slate-100 text-slate-700' };
}

export function ExpenseStatusChip({ expense }: { expense: Pick<Expense, 'verification' | 'paymentStatus' | 'requiresApproval' | 'cancelledAt'> }) {
  const { label, tone } = expenseStatus(expense);
  return <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold', tone)}>{label}</span>;
}

export const EXPENSE_VERIFICATION_LABELS: Record<Expense['verification'], string> = {
  PENDING_VERIFICATION: 'Pending verification',
  VERIFIED: 'Verified',
  RETURNED: 'Returned',
  REJECTED: 'Rejected',
};

export const EXPENSE_PAYMENT_LABELS: Record<string, string> = {
  UNPAID: 'Unpaid',
  PARTIALLY_PAID: 'Partially paid',
  PAID: 'Paid',
  CANCELLED: 'Cancelled',
};

/** Finance review in words. A verified expense that still waits for a manager says so. */
export function VerificationChip({ expense }: { expense: Pick<Expense, 'verification' | 'requiresApproval' | 'cancelledAt'> }) {
  if (expense.verification === 'VERIFIED' && expense.requiresApproval && !expense.cancelledAt) {
    return <span className={cn(chip, 'bg-blue-50 text-blue-800 ring-blue-200')}>Needs approval</span>;
  }
  const tone =
    expense.verification === 'VERIFIED'
      ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
      : expense.verification === 'REJECTED'
        ? 'bg-red-50 text-red-800 ring-red-200'
        : 'bg-amber-50 text-amber-800 ring-amber-200';
  return <span className={cn(chip, tone)}>{EXPENSE_VERIFICATION_LABELS[expense.verification]}</span>;
}

/** Payment in words: what has actually left an account, apart from the amount owed. */
export function PaymentChip({ status }: { status: Expense['paymentStatus'] }) {
  const tone =
    status === 'PAID'
      ? 'bg-brand-50 text-brand-800 ring-brand-200'
      : status === 'PARTIALLY_PAID'
        ? 'bg-blue-50 text-blue-800 ring-blue-200'
        : status === 'CANCELLED'
          ? 'bg-slate-50 text-slate-500 ring-slate-200'
          : 'bg-slate-100 text-slate-700 ring-slate-200';
  return <span className={cn(chip, tone)}>{EXPENSE_PAYMENT_LABELS[status] ?? status}</span>;
}
