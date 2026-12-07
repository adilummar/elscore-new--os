import * as React from 'react';

import type { TutorStatement } from '@/lib/finance/tutor-payments';
import { cn } from '@/lib/utils';

/** One plain status that folds the statement review and the payment of its expense together. */
export function tutorStatus(s: Pick<TutorStatement, 'status' | 'expense'>): { label: string; tone: string } {
  switch (s.status) {
    case 'PENDING_REVIEW':
      return { label: 'Pending finance review', tone: 'bg-amber-50 text-amber-800 ring-amber-600/20' };
    case 'RETURNED':
      return { label: 'Sent back', tone: 'bg-amber-50 text-amber-800 ring-amber-600/20' };
    case 'CANCELLED':
      return { label: 'Cancelled', tone: 'bg-slate-50 text-slate-500 ring-slate-500/20' };
    default:
      break;
  }
  if (s.expense?.paymentStatus === 'PAID') return { label: 'Paid', tone: 'bg-brand-50 text-brand-800 ring-brand-600/20' };
  if (s.expense?.paymentStatus === 'PARTIALLY_PAID') return { label: 'Partially paid', tone: 'bg-blue-50 text-blue-800 ring-blue-600/20' };
  if (s.expense?.paymentStatus === 'CANCELLED') return { label: 'Cancelled', tone: 'bg-slate-50 text-slate-500 ring-slate-500/20' };
  if (s.expense?.requiresApproval) return { label: 'Needs approval', tone: 'bg-blue-50 text-blue-800 ring-blue-600/20' };
  return { label: 'Finalized, to pay', tone: 'bg-slate-50 text-slate-700 ring-slate-500/20' };
}

export function TutorStatusChip({ statement }: { statement: Pick<TutorStatement, 'status' | 'expense'> }) {
  const { label, tone } = tutorStatus(statement);
  return <span className={cn('inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset', tone)}>{label}</span>;
}
