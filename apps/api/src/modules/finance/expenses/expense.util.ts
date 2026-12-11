import { Currency, Prisma } from '@prisma/client';

export type ExpensePaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';

/** Payment status is worked out from what was actually paid. Nobody sets it. */
export function expensePaymentStatus(e: { cancelledAt: Date | null; amount: Prisma.Decimal; amountPaid: Prisma.Decimal }): ExpensePaymentStatus {
  if (e.cancelledAt) return 'CANCELLED';
  if (e.amountPaid.gte(e.amount)) return 'PAID';
  return e.amountPaid.gt(0) ? 'PARTIALLY_PAID' : 'UNPAID';
}

/**
 * There is no extra sign-off for large expenses: the owner decided (2026-12-10) that one check is
 * enough. The Finance Manager (or CEO) verifies, then the expense can be paid. Kept as a function so
 * every screen that asks "is this waiting for approval?" keeps one answer.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function needsApproval(_e: { amount: Prisma.Decimal; currency: Currency; approvedBy: string | null }): boolean {
  return false;
}
