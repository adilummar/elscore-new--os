import { Currency, Prisma } from '@prisma/client';

export type ExpensePaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';

/** Payment status is worked out from what was actually paid. Nobody sets it. */
export function expensePaymentStatus(e: { cancelledAt: Date | null; amount: Prisma.Decimal; amountPaid: Prisma.Decimal }): ExpensePaymentStatus {
  if (e.cancelledAt) return 'CANCELLED';
  if (e.amountPaid.gte(e.amount)) return 'PAID';
  return e.amountPaid.gt(0) ? 'PARTIALLY_PAID' : 'UNPAID';
}

/**
 * Expenses at or above this amount need a Finance Manager's approval before they can be paid.
 * Roughly the same real value in each currency; override with EXPENSE_APPROVAL_LIMIT_AED / _INR.
 */
const DEFAULT_LIMITS: Record<Currency, number> = { AED: 10_000, INR: 200_000 };

export function expenseApprovalLimit(currency: Currency): Prisma.Decimal {
  const raw = process.env[`EXPENSE_APPROVAL_LIMIT_${currency}`];
  const parsed = raw ? Number(raw) : NaN;
  return new Prisma.Decimal(Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_LIMITS[currency]);
}

export function needsApproval(e: { amount: Prisma.Decimal; currency: Currency; approvedBy: string | null }): boolean {
  return !e.approvedBy && e.amount.gte(expenseApprovalLimit(e.currency));
}
