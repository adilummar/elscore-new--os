import type { Currency } from './types';

export type MoneyByCurrency = Record<string, string>;

export interface ReportMonth {
  month: string;
  billed: MoneyByCurrency;
  moneyIn: MoneyByCurrency;
  expenses: MoneyByCurrency;
  cashPaid: MoneyByCurrency;
  salaries: MoneyByCurrency;
  tutors: MoneyByCurrency;
  advanceRecovered: MoneyByCurrency;
}

export interface AccountPosition {
  id: string;
  businessId: string;
  name: string;
  type: 'BANK' | 'CASH';
  institution: string | null;
  country: string | null;
  currency: Currency;
  status: 'ACTIVE' | 'INACTIVE';
  balance: string;
}

/** Money borrowed or lent: kept out of income, expenses and the result. */
export interface BorrowingReportSide {
  received: MoneyByCurrency;
  paidOut: MoneyByCurrency;
  openingBalances: MoneyByCurrency;
  repaid: MoneyByCurrency;
  owedNow: MoneyByCurrency;
  openCount: number;
}

export interface ReportOverview {
  range: { from: string; to: string };
  department: string | null;
  months: ReportMonth[];
  totals: {
    /** Bills issued in the period, paid or not. */
    billed: MoneyByCurrency;
    /** Verified collections. */
    moneyIn: MoneyByCurrency;
    /** Verified expenses, by expense date. */
    expenses: MoneyByCurrency;
    /** Payments that left an account. */
    cashPaid: MoneyByCurrency;
    /** Collected less expenses. */
    result: MoneyByCurrency;
    /** Billed less expenses. */
    billedResult: MoneyByCurrency;
    /** Part of this period's expenses not paid yet. */
    expensesUnpaid: MoneyByCurrency;
  };
  pending: { collections: MoneyByCurrency; collectionCount: number; expenses: MoneyByCurrency; expenseCount: number };
  expenseByCategory: Array<{ category: string; amounts: MoneyByCurrency }>;
  expenseBySource: Array<{ source: string; amounts: MoneyByCurrency }>;
  departments: Array<{ department: string; expenses: MoneyByCurrency; income: MoneyByCurrency }>;
  receivables: {
    outstanding: MoneyByCurrency;
    overdue: MoneyByCurrency;
    unpaid: MoneyByCurrency;
    partiallyPaid: MoneyByCurrency;
    bills: number;
    unpaidBills: number;
    partiallyPaidBills: number;
    overdueBills: number;
    byDepartment: Array<{ department: string; outstanding: MoneyByCurrency; overdue: MoneyByCurrency }>;
  };
  peopleCost: { salaries: MoneyByCurrency; tutors: MoneyByCurrency; advanceRecovered: MoneyByCurrency; salaryCostBeforeRecovery: MoneyByCurrency };
  refunds: { waiting: MoneyByCurrency; waitingCount: number; approved: MoneyByCurrency; approvedCount: number; rejectedCount: number; paidOut: MoneyByCurrency; netMoneyIn: MoneyByCurrency };
  adjustments: {
    reversals: Array<{ source: string; moneyIn: MoneyByCurrency; moneyOut: MoneyByCurrency; count: number }>;
    reversalCount: number;
    adjustmentsIn: MoneyByCurrency;
    adjustmentsOut: MoneyByCurrency;
    adjustmentCount: number;
  };
  /** Null when a department filter is set: borrowing belongs to the company, not a department. */
  borrowing: {
    borrowed: BorrowingReportSide;
    lent: BorrowingReportSide;
  } | null;
  /** Realised exchange gains/losses on cross-currency transfers, in the currency received. Not income or expense. Null with a department filter. */
  exchange: { gain: MoneyByCurrency; loss: MoneyByCurrency; net: MoneyByCurrency; measured: number; unmeasured: number } | null;
  cash: {
    asOf: string;
    totals: Array<{ currency: Currency; total: string }>;
    consolidated: { reportingCurrency: Currency; total: string; conversions: Array<{ currency: Currency; rate: string; rateDate: string }>; missingRates: Currency[] } | null;
    accounts?: AccountPosition[];
  };
  consolidated: {
    reportingCurrency: Currency;
    billed: string;
    moneyIn: string;
    expenses: string;
    cashPaid: string;
    result: string;
    billedResult: string;
    conversions: Array<{ currency: string; rate: string; rateDate: string }>;
    missingRates: string[];
  } | null;
}

export interface ReportRecord {
  id: string;
  reference: string;
  date: string;
  title: string;
  detail: string;
  department: string | null;
  /** Exceptions such as a missing rate have no amount. */
  amount: string | null;
  currency: Currency | null;
  status?: string;
  href: string;
}

export type RecordKind =
  | 'income'
  | 'expenses'
  | 'cash-out'
  | 'billed'
  | 'receivables'
  | 'refunds'
  | 'adjustments'
  | 'pending-expenses'
  | 'pending-collections'
  | 'exception';

export type ExceptionCheck =
  | 'missing-rate'
  | 'stale-submissions'
  | 'unreconciled-accounts'
  | 'reconciliation-differences'
  | 'bills-without-department'
  | 'overpaid-bills'
  | 'expenses-without-evidence'
  | 'payments-without-reference'
  | 'old-unpaid-expenses';

export interface ExceptionsReport {
  range: { from: string; to: string };
  checks: Array<{ check: ExceptionCheck; label: string; help: string; count: number; more: boolean }>;
}

export interface ExchangeRate {
  id: string;
  fromCurrency: Currency;
  toCurrency: Currency;
  rate: string;
  rateDate: string;
  createdAt: string;
}

export interface DashboardMonth {
  month: string;
  moneyIn: MoneyByCurrency;
  expenses: MoneyByCurrency;
  cashPaid: MoneyByCurrency;
  revenue: MoneyByCurrency;
  netCash: MoneyByCurrency;
}

/** Finance Home: period totals follow the filters, position figures and pending work are as of now. */
export interface FinanceDashboard {
  range: { from: string; to: string };
  department: string | null;
  account: { id: string; name: string; currency: Currency } | null;
  months: DashboardMonth[];
  totals: {
    revenue: MoneyByCurrency;
    moneyIn: MoneyByCurrency;
    expenses: MoneyByCurrency;
    cashPaid: MoneyByCurrency;
    result: MoneyByCurrency;
    operatingResult: MoneyByCurrency;
  };
  receivables: ReportOverview['receivables'];
  refunds: ReportOverview['refunds'];
  obligations: { total: MoneyByCurrency; payroll: MoneyByCurrency; tutors: MoneyByCurrency; refunds: MoneyByCurrency; expenses: MoneyByCurrency; count: number };
  pending: {
    payments: number;
    expensesToVerify: number;
    expensesToApprove: number;
    expensesToPay: number;
    tutors: number;
    payroll: number;
    refunds: number;
    reconciliations: number;
    transfers: number;
    overdueBills: number;
    total: number;
  };
  cash: ReportOverview['cash'];
}

export const TRANSACTION_TYPES = [
  { value: 'revenue', label: 'Revenue' },
  { value: 'collections', label: 'Collections' },
  { value: 'expenses', label: 'Expenses' },
  { value: 'refunds', label: 'Refunds' },
  { value: 'tutor-payments', label: 'Tutor payments' },
  { value: 'payroll', label: 'Employee payroll' },
  { value: 'other-payments', label: 'Other payments' },
] as const;

/** The statuses people can filter by. Returned and Not paid yet appear in the list but are not filters. */
export const TRANSACTION_STATUS_FILTERS = [
  { value: 'PENDING_VERIFICATION', label: 'Pending verification' },
  { value: 'PENDING_APPROVAL', label: 'Pending approval' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'PAID', label: 'Paid / received' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'OVERDUE', label: 'Overdue' },
] as const;

export type TransactionType = (typeof TRANSACTION_TYPES)[number]['value'];
export type TransactionStatus = 'PENDING_VERIFICATION' | 'PENDING_APPROVAL' | 'APPROVED' | 'PAID' | 'REJECTED' | 'RETURNED' | 'CANCELLED' | 'OVERDUE' | 'OPEN';

export interface TransactionRow {
  id: string;
  type: TransactionType;
  reference: string;
  date: string;
  title: string;
  detail: string;
  department: string | null;
  amount: string;
  currency: Currency;
  status: TransactionStatus;
  href: string;
  /** Where the money went or came from: account names, "Bank, not confirmed yet" before Finance picks one, or null when no money has moved. */
  account: string | null;
}
