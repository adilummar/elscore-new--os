import * as React from 'react';

import type { ReceivableItem } from '@/lib/finance/receivables';
import { cn } from '@/lib/utils';

export function StatusPill({ item }: { item: Pick<ReceivableItem, 'status' | 'daysOverdue' | 'partPaid'> }) {
  const tone =
    item.status === 'OVERDUE'
      ? 'bg-red-100 text-red-800'
      : item.partPaid
        ? 'bg-blue-100 text-blue-800'
        : item.status === 'UNBILLED'
          ? 'bg-amber-100 text-amber-800'
          : 'bg-slate-100 text-slate-700';
  const label =
    item.status === 'OVERDUE'
      ? `${item.partPaid ? 'Part paid, overdue' : 'Overdue'} ${item.daysOverdue}d`
      : item.partPaid
        ? 'Part paid'
        : item.status === 'UNBILLED'
          ? 'Not billed yet'
          : 'Unpaid';
  return <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold', tone)}>{label}</span>;
}
