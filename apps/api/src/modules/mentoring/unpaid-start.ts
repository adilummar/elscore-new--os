import { Prisma } from '@prisma/client';

/**
 * A student enrolled before any payment (owner decision 2026-12-30). Classes may start, but only for 3 hours in total;
 * then they pause until Finance verifies a payment. Students enrolled before this rule are not marked, so it never
 * touches them.
 */
export const UNPAID_START_MINUTES = 180;

export interface UnpaidStart {
  /** Class time already held without a payment, verified or still waiting for someone. */
  usedMinutes: number;
  limitMinutes: number;
}

/**
 * Enrolled before payment, and Finance has not verified anything since: Sales still owns the first sale. A bill whose
 * payment was reversed stays the first sale's bill, so its accepted quotation closes this.
 */
export const FIRST_SALE_OPEN = {
  enrolledUnpaidAt: { not: null },
  student: {
    invoices: { none: { OR: [{ collections: { some: { status: 'POSTED' } } }, { payments: { some: { status: 'SUCCESS' } } }] } },
    Quotation: { none: { financeAcceptedAt: { not: null } } },
  },
} satisfies Prisma.EnrollmentHandoverWhereInput;

/** "1 h 30 min", "3 h", "45 min". */
export function hoursText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h > 0 && `${h} h`, (m > 0 || h === 0) && `${m} min`].filter(Boolean).join(' ');
}
