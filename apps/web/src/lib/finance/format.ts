import type { Currency } from './types';
import { BUSINESS_TIMEZONE } from '@/lib/time';

/** Amounts arrive from the API as decimal strings; they are only converted for display. */
export function formatMoney(amount: string | number, currency: Currency): string {
  const value = typeof amount === 'number' ? amount : Number(amount);
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-AE', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

/**
 * Calendar days (due dates, payment dates: stored as UTC midnight or sent as YYYY-MM-DD) keep their day. Real moments
 * (bill created, verified at) are shown as the day in the business timezone, so a bill made at 00:30 UAE on 12 Dec
 * no longer reads 11 Dec.
 */
export function formatDate(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  const calendarDay = (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) || d.getTime() % 86_400_000 === 0;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: calendarDay ? 'UTC' : BUSINESS_TIMEZONE });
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
  BORROWING: 'Borrowing or lending',
};

export const RECONCILIATION_LABELS: Record<string, string> = {
  UNMATCHED: 'Unmatched',
  MATCHED: 'Matched',
  DIFFERENCE: 'Difference',
  RECONCILED: 'Reconciled',
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  // A new bill nobody has paid yet reads "Submitted", as in the client documents (owner decision 2026-12-22).
  UNPAID: 'Submitted',
  PARTIALLY_PAID: 'Part paid',
  PAID: 'Paid',
  OVERDUE: 'Overdue',
  CANCELLED: 'Cancelled',
};

export const DEPARTMENT_LABELS: Record<string, string> = { SALES: 'Sales', ACADEMICS: 'Academics' };
export const BILL_TYPE_LABELS: Record<string, string> = { NEW_SALE: 'New sale', RECURRING_TUITION: 'Monthly tuition', ADDITIONAL_HOURS: 'Extra hours' };

export function formatMonth(value: string): string {
  return new Date(value).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** Only http(s) links and uploaded proof files are rendered as links, so a pasted javascript: value can never run. */
/** A link that is safe to open: an uploaded proof file (served through the app) or an http(s) address. */
export function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^\/finance\/documents\/[0-9a-f-]{36}$/i.test(value)) return `/web-api${value}`;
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

export const EXPENSE_CATEGORY_LABELS: Record<string, string> = {
  SALARIES: 'Salaries',
  TUTOR_PAYMENTS: 'Tutor payments',
  MARKETING: 'Marketing',
  SOFTWARE: 'Software and subscriptions',
  OFFICE: 'Office',
  OPERATIONAL: 'Operations',
  REFUNDS: 'Refunds',
  OTHER: 'Other',
};

export const EXPENSE_DEPARTMENT_LABELS: Record<string, string> = {
  MARKETING: 'Marketing',
  SALES: 'Sales',
  ACADEMICS: 'Academics',
  HR: 'HR',
  ADMINISTRATION: 'Administration',
};

export const EXPENSE_SOURCE_LABELS: Record<string, string> = {
  FINANCE: 'Entered in Finance',
  HR: 'From HR',
  ACADEMICS: 'From Academics',
  MARKETING: 'From Marketing',
  ADMINISTRATION: 'From Administration',
};

/** Where an expense came from, for people: "From HR · TPR-0001". The stored reference is an internal key, so the number is read from the description. */
export const expenseSourceText = (e: { sourceModule: string; sourceReference: string | null; description: string }) => {
  const number = e.sourceReference ? e.description.match(/\b[A-Z]{2,4}-\d+\b/)?.[0] : null;
  return [EXPENSE_SOURCE_LABELS[e.sourceModule], number].filter(Boolean).join(' · ');
};

/** Client document Module 7: a class with no rate yet is Under Review (Tutor HR fixes it); the others are Not eligible. */
export const lineEligibilityLabel = (issue: string) => (issue === 'NONE' ? 'Eligible' : issue === 'NO_RATE' ? 'Under review' : 'Not eligible');

export const LINE_ISSUE_LABELS: Record<string, string> = {
  NONE: 'Eligible',
  NO_RATE: 'No rate on record',
  LATE_UPDATE: 'Not updated within 12 hours',
  CANCELLED_SESSION: 'Session was cancelled',
};

/** "2026-11" as "November 2026". */
export function formatPeriod(period: string): string {
  return new Date(`${period}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
