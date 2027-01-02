import type { BillType, Department, PaymentStatus, StudentOption } from './money-in';
import type { Currency } from './types';

export type ReceivableKind = 'BILLED' | 'UNBILLED';
export type ReceivableStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'OVERDUE' | 'UNBILLED';
export type ContactOutcome = 'PROMISED_TO_PAY' | 'PAY_LATER' | 'NO_ANSWER' | 'DISPUTED' | 'PAID' | 'OTHER';
export type HoursState = 'POSITIVE' | 'ZERO' | 'NEGATIVE';
export type AdditionalBill = 'NOT_REQUIRED' | 'BILL_MISSING' | 'BILL_CREATED' | 'EXCEPTION_APPROVED';

export interface ReceivableItem {
  kind: ReceivableKind;
  id: string;
  reference: string;
  student: { id: string; businessId: string; name: string };
  parentName: string | null;
  currency: Currency;
  amountOwed: string;
  totalAmount: string | null;
  status: ReceivableStatus;
  department: Department | null;
  date: string | null;
  daysOverdue: number;
  reason: string | null;
  /** Bills only. */
  billDate: string | null;
  billingMonth: string | null;
  /** Verified collections so far (bills only). */
  collected: string | null;
  /** Sent to Finance, not verified yet. */
  waiting: string | null;
  /** Some of the bill is paid and a balance is left, late or not. */
  partPaid: boolean;
  /** Bills only; null when the bill has no hours. */
  hours: { billed: string; paid: string; pending: string } | null;
  quotationNumber: string | null;
  assignedTo: { userId: string | null; name: string | null; department: Department | null } | null;
  lastContact: { at: string; outcome: ContactOutcome | null; notes: string | null } | null;
  followUpStatus: ContactOutcome | 'NOT_CONTACTED';
  nextFollowUpDate: string | null;
}

/** Follow-up status in words: the last contact's outcome, or that nobody has been in touch yet. */
export function followUpLabel(status: ReceivableItem['followUpStatus'], labels: Record<string, string>): string {
  return status === 'NOT_CONTACTED' ? 'Not contacted yet' : (labels[status] ?? 'Other');
}

export interface ReceivablesPage {
  data: ReceivableItem[];
  pagination: { page: number; pageSize: number; total: number; hasNextPage: boolean };
  totals: Array<{ currency: Currency; billedOutstanding: string; overdue: string; unbilled: string; pendingHours: string }>;
}

export type ReceivableTab = 'BILLED' | 'NOT_BILLED';

/** The two lists. Links made for the older, longer set of tabs still open the right one. */
export function receivableTab(kind: string | undefined): ReceivableTab {
  return ['NOT_BILLED', 'UNBILLED', 'NO_BILL'].includes(kind ?? '') ? 'NOT_BILLED' : 'BILLED';
}

/** Whether every word typed is found in the student, number, parent, Sales person or Mentor. */
export function matchesSearch(row: Pick<ClassWithoutBill, 'student' | 'parentName' | 'salesOwner' | 'mentor'>, search: string | undefined): boolean {
  const text = [row.student.name, row.student.businessId, row.parentName, row.salesOwner, row.mentor].filter(Boolean).join(' ').toLowerCase();
  return (search ?? '').toLowerCase().split(/\s+/).every((w) => text.includes(w));
}

/** Hours and estimated money over the rows, each currency apart. */
export function notBilledTotals(rows: ReadonlyArray<Pick<ClassWithoutBill, 'hours' | 'estimate'>>): { hours: number; estimates: Array<{ currency: Currency; amount: number }> } {
  const money = new Map<Currency, number>();
  for (const r of rows) if (r.estimate) money.set(r.estimate.currency, (money.get(r.estimate.currency) ?? 0) + Number(r.estimate.amount));
  return { hours: Math.round(rows.reduce((sum, r) => sum + Number(r.hours), 0) * 100) / 100, estimates: [...money].map(([currency, amount]) => ({ currency, amount })) };
}

/** A student taught without a bill, or for more hours than their bills cover. */
export interface ClassWithoutBill {
  why: 'NO_BILL' | 'OVER_BILL';
  /** OVER_BILL only. */
  billedHours: string | null;
  takenHours: string | null;
  leadId: string;
  canClear: boolean;
  student: { id: string; businessId: string; name: string };
  parentName: string | null;
  firstClass: string;
  lastClass: string;
  classes: number;
  verifiedClasses: number;
  hours: string;
  responsible: Department;
  salesOwner: string | null;
  mentor: string | null;
  quotation: { number: string; sentToFinance: boolean } | null;
  /** A guide only, never part of what is owed. */
  estimate: { amount: string; currency: Currency; source: 'BILL' | 'QUOTATION' | 'PRICE_LIST' } | null;
  recorded: { id: string; businessId: string } | null;
}

/** An amount recorded for a student that no bill covers yet. */
export interface OpenUnbilled {
  id: string;
  businessId: string;
  amount: string;
  currency: Currency;
  reason: string;
}

export interface LogEntry {
  id: string;
  type: 'ASSIGNMENT' | 'CONTACT';
  outcome: ContactOutcome | null;
  notes: string | null;
  nextFollowUpDate: string | null;
  assignedTo: string | null;
  assignedDepartment: Department | null;
  by: string | null;
  at: string;
}

export interface ReceivableDetail {
  item: ReceivableItem;
  log: LogEntry[];
  /** Unbilled amounts only: the student's live bills in the same currency. */
  bills: Array<{ id: string; businessId: string; productName: string | null; total: string }>;
}

export interface Assignee {
  id: string;
  name: string;
  email: string;
}

export type EnrollmentState = 'PENDING' | 'ENROLLED' | 'NOT_ENROLLING';

export const ENROLLMENT_LABELS: Record<EnrollmentState, string> = {
  PENDING: 'Enrolment pending',
  ENROLLED: 'Enrolled',
  NOT_ENROLLING: 'Not enrolling',
};

export const ADDITIONAL_BILL_LABELS: Record<AdditionalBill, string> = {
  NOT_REQUIRED: 'Not required',
  BILL_MISSING: 'Bill missing',
  BILL_CREATED: 'Bill created',
  EXCEPTION_APPROVED: 'Exception approved',
};

export const HOURS_LABELS: Record<HoursState, string> = { POSITIVE: 'Positive', ZERO: 'Zero', NEGATIVE: 'Negative' };

export interface StudentAccountRow {
  id: string;
  businessId: string;
  name: string;
  parentName: string | null;
  enrollmentState: EnrollmentState;
  totals: Array<{ currency: Currency; billed: string; collected: string; outstanding: string }>;
  overdue: boolean;
  hours: { purchased: string; consumed: string; remaining: string; uncovered: string; state: HoursState; additionalBill: AdditionalBill };
}

export interface StudentAccountsPage {
  data: StudentAccountRow[];
  pagination: { page: number; pageSize: number; total: number; hasNextPage: boolean };
}

export interface StudentAccountDetail {
  student: { id: string; businessId: string; name: string; grade: string | null; enrollmentState: EnrollmentState; parentName: string | null };
  totals: Array<{ currency: Currency; billed: string; paid: string; outstanding: string }>;
  hours: {
    purchased: string;
    consumed: string;
    remaining: string;
    state: HoursState;
    exceptionHours: string;
    uncovered: string;
    additionalBill: AdditionalBill;
  };
  bills: Array<{
    id: string;
    businessId: string;
    billType: BillType | null;
    billDate: string;
    productName: string | null;
    billingMonth: string | null;
    hoursPurchased: string | null;
    currency: Currency;
    total: string;
    amountPaid: string;
    outstanding: string;
    dueDate: string | null;
    paymentStatus: PaymentStatus;
    payments: Array<{ id: string; businessId: string; amount: string; collectedAt: string; status: 'POSTED' | 'REVERSED'; receiptId: string | null; receiptNumber: string | null }>;
  }>;
  unbilled: Array<{ id: string; businessId: string; amount: string; currency: Currency; reason: string }>;
  exceptions: Array<{ id: string; hours: string; reason: string; by: string | null; at: string }>;
}

export type { StudentOption };
