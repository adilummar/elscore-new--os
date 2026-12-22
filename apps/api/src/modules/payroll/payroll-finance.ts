import { Currency, Prisma, VerificationStatus } from '@prisma/client';

/** Fields of the linked Finance expense that the pay screens need to show where the money stands. */
export const EXPENSE_SELECT = {
  id: true,
  businessId: true,
  verification: true,
  amount: true,
  amountPaid: true,
  currency: true,
  cancelledAt: true,
} satisfies Prisma.ExpenseSelect;

/**
 * Links the older HR pay modules (Tutor HR payables, employee payroll runs) to Finance: finalizing sends the pay to
 * Finance Expenses, and Finance pays it from a cash or bank account. Nothing here is marked paid by hand.
 */

/** One Finance expense per payable run, tutor and currency. Kept stable so finalizing can never create a second one. */
export function payableExpenseReference(runId: string, tutorId: string, currency: Currency): string {
  return `TUTORPAYABLE-${runId}-${tutorId}-${currency}`;
}

/** One Finance expense per employee payroll run and employee. */
export function employeePayrollExpenseReference(runId: string, employeeId: string): string {
  return `EMPPAYROLL-${runId}-${employeeId}`;
}

/** Every month (YYYY-MM) a run from periodStart to periodEnd (YYYY-MM-DD) touches. Finance payroll runs are monthly. */
export function monthsCovered(periodStart: string, periodEnd: string): string[] {
  const months: string[] = [];
  let y = Number(periodStart.slice(0, 4));
  let m = Number(periodStart.slice(5, 7));
  const endKey = periodEnd.slice(0, 7);
  for (let guard = 0; guard < 600; guard++) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    months.push(key);
    if (key >= endKey) break;
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return months;
}

/** First and last calendar day (YYYY-MM-DD) of a YYYY-MM month, for comparing with the older runs' date strings. */
export function monthBounds(period: string): { first: string; last: string } {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { first: `${period}-01`, last: `${period}-${String(lastDay).padStart(2, '0')}` };
}

export type PayableFinanceStage = 'WAITING_FOR_FINANCE' | 'SENT_BACK' | 'REJECTED' | 'CANCELLED' | 'TO_PAY' | 'PARTIALLY_PAID' | 'PAID';

/**
 * Where pay sent to Finance stands, read from the linked expense. Paid amounts come only from Finance payments,
 * so the pay screens can never show money as paid that did not leave an account.
 */
export function financeExpenseStatus(expense: {
  id: string;
  businessId: string;
  verification: VerificationStatus;
  amount: Prisma.Decimal;
  amountPaid: Prisma.Decimal;
  currency: Currency;
  cancelledAt: Date | null;
}) {
  let stage: PayableFinanceStage;
  if (expense.cancelledAt) stage = 'CANCELLED';
  else if (expense.verification === VerificationStatus.REJECTED) stage = 'REJECTED';
  else if (expense.verification === VerificationStatus.RETURNED) stage = 'SENT_BACK';
  else if (expense.verification === VerificationStatus.PENDING_VERIFICATION) stage = 'WAITING_FOR_FINANCE';
  else if (expense.amountPaid.gte(expense.amount)) stage = 'PAID';
  else if (expense.amountPaid.gt(0)) stage = 'PARTIALLY_PAID';
  else stage = 'TO_PAY';

  const paymentStatus = stage === 'PAID' ? 'PAID' : stage === 'PARTIALLY_PAID' ? 'PARTIALLY_PAID' : 'UNPAID';
  return {
    expenseId: expense.id,
    expenseNumber: expense.businessId,
    stage,
    paymentStatus,
    amount: expense.amount.toFixed(2),
    amountPaid: expense.amountPaid.toFixed(2),
    currency: expense.currency,
  };
}
