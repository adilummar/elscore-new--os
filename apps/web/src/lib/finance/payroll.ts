import type { Currency } from './types';

export type RunState = 'PREPARING' | 'PENDING_REVIEW' | 'RETURNED' | 'FINALIZED' | 'CANCELLED';
export type PayrollPaymentState = 'NOT_FINAL' | 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'NOTHING_TO_PAY' | 'CANCELLED';

/** How much of a finalized run is paid; null until it is finalized. */
export interface RunPayment {
  status: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
  byCurrency: Array<{ currency: Currency; paid: string; remaining: string }>;
}
export type AdvanceState = 'REQUESTED' | 'APPROVED' | 'PAID' | 'REJECTED';

export interface PayrollEmployee {
  id: string;
  businessId: string;
  name: string;
  department: string;
  current: { currency: Currency; baseSalary: string; allowances: string; recurringDeductions: string; effectiveFrom: string } | null;
  upcoming: { currency: Currency; baseSalary: string; allowances: string; recurringDeductions: string; effectiveFrom: string } | null;
}

export interface PayrollRunRow {
  id: string;
  businessId: string;
  period: string;
  status: RunState;
  reviewNote: string | null;
  cancelReason: string | null;
  preparedBy: string;
  finalizedAt: string | null;
  employees: number;
  totals: Array<{ currency: Currency; netPay: string }>;
  payment: RunPayment | null;
}

export interface PayrollAttendance {
  workingDays: number;
  presentDays: number;
  lateDays: number;
  leaveDays: number;
  unpaidLeaveDays: number;
  absentDays: number;
  unmarkedDays: number;
}

/** Variable pay waiting for the Department Head (GET /finance/payroll/approvals). */
export interface VariablePayApproval {
  id: string;
  label: string;
  amount: string;
  currency: Currency;
  addedAt: string;
  run: { id: string; businessId: string; period: string };
  employee: { name: string; number: string; department: string };
}

export interface PayrollEntryRow {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  currency: Currency;
  baseSalary: string;
  allowances: string;
  recurringDeductions: string;
  additions: string;
  deductions: string;
  advanceRecovery: string;
  netPay: string;
  advanceOpen: string;
  /** Attendance for the month, shown only: it changes no amount (owner decision 2026-12-22). */
  attendance: PayrollAttendance | null;
  /** approval: variable pay waits for the employee's Department Head; null for deductions. */
  items: Array<{ id: string; kind: 'ADDITION' | 'DEDUCTION'; label: string; amount: string; approval: 'WAITING' | 'APPROVED' | null }>;
  expense: { id: string; businessId: string; paymentStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED'; remaining: string; requiresApproval: boolean } | null;
}

export interface PayrollRunDetail extends PayrollRunRow {
  entries: PayrollEntryRow[];
}

export interface AdvanceRow {
  id: string;
  businessId: string;
  employeeId: string;
  employeeName: string;
  amount: string;
  currency: Currency;
  reason: string;
  status: AdvanceState;
  recovered: string;
  outstanding: string;
  requestedBy: string;
  decisionNote: string | null;
  createdAt: string;
  paidAt: string | null;
  paymentMethod: string | null;
  paymentReference: string | null;
}

export interface Payslip {
  id: string;
  runNumber: string;
  period: string;
  status: RunState;
  employee: { name: string; number: string; department: string };
  currency: Currency;
  earnings: Array<{ label: string; amount: string }>;
  deductions: Array<{ label: string; amount: string }>;
  netPay: string;
  advanceBalanceAfter: string;
  paymentStatus: string;
}

/** One employee's pay for one month. */
export interface PayrollRecord {
  id: string;
  period: string;
  runId: string;
  runNumber: string;
  runStatus: RunState;
  employeeId: string;
  employeeNumber: string;
  employeeName: string;
  department: string;
  currency: Currency;
  gross: string;
  deductions: string;
  advanceRecovery: string;
  netPay: string;
  paid: string;
  remaining: string;
  paymentStatus: PayrollPaymentState;
  expenseId: string | null;
}

export interface PayrollRecordsPage {
  data: PayrollRecord[];
  totals: Array<{ currency: Currency; netPay: string; paid: string; outstanding: string }>;
  pagination: { page: number; pageSize: number; total: number; hasNextPage: boolean };
}

export interface SalaryHistory {
  id: string;
  businessId: string;
  name: string;
  department: string;
  employmentStatus: string;
  terms: Array<{ id: string; currency: Currency; baseSalary: string; allowances: string; recurringDeductions: string; effectiveFrom: string; note: string | null }>;
  payroll: Array<{
    entryId: string;
    period: string;
    runId: string;
    runNumber: string;
    runStatus: RunState;
    currency: Currency;
    gross: string;
    deductions: string;
    advanceRecovery: string;
    netPay: string;
    paid: string;
    paymentStatus: PayrollPaymentState;
    payments: Array<{ paidAt: string; amount: string; method: string; reference: string | null }>;
  }>;
  advances: Array<{
    id: string;
    businessId: string;
    amount: string;
    currency: Currency;
    status: AdvanceState;
    reason: string;
    paidAt: string | null;
    paymentMethod: string | null;
    paymentReference: string | null;
    recovered: string;
    outstanding: string;
    recoveries: Array<{ period: string; amount: string }>;
  }>;
}
