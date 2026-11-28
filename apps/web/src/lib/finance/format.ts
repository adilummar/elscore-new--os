import type { Currency } from './types';

/** Amounts arrive from the API as decimal strings; they are only converted for display. */
export function formatMoney(amount: string | number, currency: Currency): string {
  const value = typeof amount === 'number' ? amount : Number(amount);
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-AE', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatDate(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function greeting(now = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/** Friendly labels for ledger sources, so people never see raw enum names. */
export const SOURCE_LABELS: Record<string, string> = {
  INCOME: 'Collection',
  EXPENSE: 'Expense',
  TUTOR_PAYMENT: 'Tutor payment',
  PAYROLL: 'Salary',
  SALARY_ADVANCE: 'Salary advance',
  REFUND: 'Refund',
  TRANSFER: 'Transfer',
  DIRECT: 'Direct entry',
  ADJUSTMENT: 'Adjustment',
};

export const RECONCILIATION_LABELS: Record<string, string> = {
  UNMATCHED: 'Not matched',
  MATCHED: 'Matched',
  DIFFERENCE: 'Needs a look',
  RECONCILED: 'Reconciled',
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  UNPAID: 'Unpaid',
  PARTIALLY_PAID: 'Part paid',
  PAID: 'Paid',
  OVERDUE: 'Overdue',
  CANCELLED: 'Cancelled',
};

export const DEPARTMENT_LABELS: Record<string, string> = { SALES: 'Sales', ACADEMICS: 'Academics' };
export const BILL_TYPE_LABELS: Record<string, string> = { NEW_SALE: 'New sale', RECURRING_TUITION: 'Monthly tuition' };

export function formatMonth(value: string): string {
  return new Date(value).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** Only http(s) links are ever rendered as links, so a pasted javascript: value can never run. */
export function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export const STATEMENT_STATUS_LABELS: Record<string, string> = {
  IN_PROGRESS: 'In progress',
  PENDING_REVIEW: 'Waiting for review',
  CLOSED: 'Closed',
};

export const OUTCOME_LABELS: Record<string, string> = {
  PROMISED_TO_PAY: 'Promised to pay',
  PAY_LATER: 'Will pay later',
  NO_ANSWER: 'No answer',
  DISPUTED: 'Disputed',
  PAID: 'Says it is paid',
  OTHER: 'Other',
};

/** "1 hour", "2 hours", "1.5 hours": no "1 hours". */
export function hoursLabel(value: number | string): string {
  const n = Number(value);
  return `${n} ${n === 1 ? 'hour' : 'hours'}`;
}
