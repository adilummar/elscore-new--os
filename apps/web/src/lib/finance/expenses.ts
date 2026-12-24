import type { Currency } from './types';

export type ExpenseCategory = 'SALARIES' | 'TUTOR_PAYMENTS' | 'MARKETING' | 'SOFTWARE' | 'OFFICE' | 'OPERATIONAL' | 'REFUNDS' | 'OTHER';
export type ExpenseDepartment = 'MARKETING' | 'SALES' | 'ACADEMICS' | 'HR' | 'ADMINISTRATION';
export type ExpenseSource = 'FINANCE' | 'HR' | 'ACADEMICS' | 'MARKETING' | 'ADMINISTRATION';
export type ExpensePaymentState = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';

export interface Expense {
  id: string;
  businessId: string;
  expenseDate: string;
  department: ExpenseDepartment;
  category: ExpenseCategory;
  description: string;
  payeeName: string | null;
  amount: string;
  amountPaid: string;
  remaining: string;
  currency: Currency;
  sourceModule: ExpenseSource;
  sourceReference: string | null;
  evidenceUrl: string | null;
  verification: 'PENDING_VERIFICATION' | 'VERIFIED' | 'RETURNED' | 'REJECTED';
  verificationNote: string | null;
  verifiedBy: string | null;
  approvedBy: string | null;
  createdBy: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  paymentStatus: ExpensePaymentState;
  requiresApproval: boolean;
}

export interface ExpensePaymentRow {
  id: string;
  businessId: string;
  amount: string;
  currency: Currency;
  paidAt: string;
  method: string;
  reference: string | null;
  status: 'POSTED' | 'REVERSED';
  reverseReason: string | null;
  accountName: string | null;
}

export interface ExpenseDetail extends Expense {
  payments: ExpensePaymentRow[];
  /** Expenses that look like this one entered twice. Empty once this one is paid, rejected or cancelled. */
  similar: Array<{ id: string; label: string }>;
}

export interface ExpenseSummaryRow {
  currency: Currency;
  awaitingVerification: { count: number; amount: string };
  awaitingApproval: { count: number };
  readyToPay: string;
  paidThisMonth: string;
}
