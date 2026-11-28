import type { Department, PaymentStatus, StudentOption } from './money-in';
import type { Currency } from './types';

export type ReceivableKind = 'BILLED' | 'UNBILLED';
export type ReceivableStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'OVERDUE' | 'UNBILLED';
export type ContactOutcome = 'PROMISED_TO_PAY' | 'PAY_LATER' | 'NO_ANSWER' | 'DISPUTED' | 'PAID' | 'OTHER';
export type HoursState = 'POSITIVE' | 'ZERO' | 'NEGATIVE';
export type AdditionalBill = 'NOT_REQUIRED' | 'BILL_MISSING' | 'EXCEPTION_APPROVED';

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
  assignedTo: { userId: string | null; name: string | null; department: Department | null } | null;
  lastContact: { at: string; outcome: ContactOutcome | null } | null;
  nextFollowUpDate: string | null;
}

export interface ReceivablesPage {
  data: ReceivableItem[];
  pagination: { page: number; pageSize: number; total: number; hasNextPage: boolean };
  totals: Array<{ currency: Currency; billedOutstanding: string; overdue: string; unbilled: string }>;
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
}

export interface Assignee {
  id: string;
  name: string;
  email: string;
}

export interface StudentAccountRow {
  id: string;
  businessId: string;
  name: string;
  parentName: string | null;
  outstanding: Array<{ currency: Currency; amount: string }>;
  overdue: boolean;
  hours: { purchased: string; consumed: string; remaining: string; state: HoursState; additionalBill: AdditionalBill };
}

export interface StudentAccountsPage {
  data: StudentAccountRow[];
  pagination: { page: number; pageSize: number; total: number; hasNextPage: boolean };
}

export interface StudentAccountDetail {
  student: { id: string; businessId: string; name: string; grade: string | null; parentName: string | null };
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
    productName: string | null;
    billingMonth: string | null;
    hoursPurchased: string | null;
    currency: Currency;
    total: string;
    amountPaid: string;
    outstanding: string;
    dueDate: string | null;
    paymentStatus: PaymentStatus;
    payments: Array<{ id: string; businessId: string; amount: string; collectedAt: string; status: 'POSTED' | 'REVERSED'; receiptId: string | null }>;
  }>;
  unbilled: Array<{ id: string; businessId: string; amount: string; currency: Currency; reason: string }>;
  exceptions: Array<{ id: string; hours: string; reason: string; by: string | null; at: string }>;
}

export type { StudentOption };
