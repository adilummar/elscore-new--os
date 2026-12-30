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
  totals: Array<{ currency: Currency; billedOutstanding: string; overdue: string; unbilled: string }>;
}

/** A student who is taught although no bill was ever made. */
export interface ClassWithoutBill {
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
  estimate: { amount: string; currency: Currency; source: 'QUOTATION' | 'PRICE_LIST' } | null;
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
