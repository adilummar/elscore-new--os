import { fetchApi } from '@/lib/api/client';

import type { ExpenseDetail, ExpenseSummaryRow, Expense } from './expenses';
import type { AdvanceRow, PayrollEmployee, PayrollRecordsPage, PayrollRunDetail, PayrollRunRow, Payslip, SalaryHistory, VariablePayApproval } from './payroll';
import type { BorrowingRow, BorrowingSummary } from './borrowing';
import type { RefundRow } from './refunds';
import type { TeamHistoryRow, TeamView } from './team';
import type { ExceptionsReport, ExchangeRate, FinanceDashboard, RecordKind, ReportOverview, ReportRecord, TransactionRow } from './reports';
import type { TutorPayFilterOptions, TutorPaySummaryRow, TutorStatementDetail, TutorStatementsPage } from './tutor-payments';
import type { Bill, BillDetail, BillFilterOptions, QueueItem, ReceiptView } from './money-in';
import type { ClassWithoutBill, ReceivableDetail, ReceivablesPage, StudentAccountDetail, StudentAccountsPage, StudentOption } from './receivables';
import type {
  FinanceAccount,
  FinanceSummary,
  LedgerEntry,
  Paginated,
  Statement,
  StatementListRow,
  StatementSummaryRow,
  Suggestion,
  Transfer,
} from './types';

/** Server-side reads (fetchApi reads the session cookie, so this only works in server code) for the Finance pages. Mutations live in app/(app)/finance/actions.ts. */
export const financeApi = {
  accounts: (params: { status?: string; type?: string; currency?: string; country?: string } = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<FinanceAccount[]>(`/finance/accounts${q.toString() ? `?${q.toString()}` : ''}`);
  },
  account: (id: string) => fetchApi<FinanceAccount>(`/finance/accounts/${id}`),
  /** filters: from, to, direction, sourceModule, reconciliation. */
  entries: (id: string, cursor?: string, limit = 25, filters: Record<string, string | undefined> = {}) => {
    const q = new URLSearchParams({ limit: String(limit) });
    if (cursor) q.set('cursor', cursor);
    for (const [k, v] of Object.entries(filters)) if (v) q.set(k, v);
    return fetchApi<Paginated<LedgerEntry>>(`/finance/accounts/${id}/entries?${q.toString()}`);
  },
  summary: (reportingCurrency?: string) =>
    fetchApi<FinanceSummary>(`/finance/accounts/summary${reportingCurrency ? `?reportingCurrency=${reportingCurrency}` : ''}`),
  /** A status on its own, or filters: status, accountId, from, to, search, cursor, limit. */
  transfers: (params: string | Record<string, string | undefined> = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(typeof params === 'string' ? { status: params } : params)) if (v) q.set(k, v);
    return fetchApi<Paginated<Transfer>>(`/finance/transfers${q.toString() ? `?${q.toString()}` : ''}`);
  },
  bills: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<Paginated<Bill>>(`/finance/bills${q.toString() ? `?${q.toString()}` : ''}`);
  },
  bill: (id: string) => fetchApi<BillDetail>(`/finance/bills/${id}`),
  /** The verification queue: pending payments, oldest first. */
  queue: () => fetchApi<Paginated<QueueItem>>('/finance/submissions?limit=50'),
  /** The payments list: any status (ALL by default), newest first. */
  payments: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams({ status: 'ALL' });
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<Paginated<QueueItem>>(`/finance/submissions?${q.toString()}`);
  },
  receipts: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<Paginated<ReceiptView>>(`/finance/receipts${q.toString() ? `?${q.toString()}` : ''}`);
  },
  receipt: (id: string) => fetchApi<ReceiptView>(`/finance/receipts/${id}`),
  billFilterOptions: () => fetchApi<BillFilterOptions>('/finance/bills/filter-options'),
  receivables: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<ReceivablesPage>(`/finance/receivables${q.toString() ? `?${q.toString()}` : ''}`);
  },
  classesWithoutBill: () => fetchApi<{ rows: ClassWithoutBill[]; canClear: boolean }>('/finance/classes-without-bill'),
  receivable: (kind: string, id: string) => fetchApi<ReceivableDetail>(`/finance/receivables/${kind}/${id}`),
  studentAccounts: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<StudentAccountsPage>(`/finance/student-accounts${q.toString() ? `?${q.toString()}` : ''}`);
  },
  studentAccount: (id: string) => fetchApi<StudentAccountDetail>(`/finance/student-accounts/${id}`),
  /** Students this person may bill (the bill form's picker). */
  billableStudent: (id: string) => fetchApi<StudentOption>(`/finance/students/${encodeURIComponent(id)}/billable`),
  billableStudents: (q: string) => fetchApi<StudentOption[]>(`/finance/students/search?q=${encodeURIComponent(q)}`),
  studentAccountFilterOptions: () => fetchApi<{ courses: string[] }>('/finance/student-accounts/filter-options'),
  expenses: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<Paginated<Expense>>(`/finance/expenses${q.toString() ? `?${q.toString()}` : ''}`);
  },
  expense: (id: string) => fetchApi<ExpenseDetail>(`/finance/expenses/${id}`),
  expenseSummary: () => fetchApi<ExpenseSummaryRow[]>('/finance/expenses/summary'),
  tutorStatements: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<TutorStatementsPage>(`/finance/tutor-payments${q.toString() ? `?${q.toString()}` : ''}`);
  },
  tutorStatement: (id: string) => fetchApi<TutorStatementDetail>(`/finance/tutor-payments/${id}`),
  tutorPaySummary: (params: Record<string, string | undefined> = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<TutorPaySummaryRow[]>(`/finance/tutor-payments/summary${q.toString() ? `?${q.toString()}` : ''}`);
  },
  tutorPayFilterOptions: () => fetchApi<TutorPayFilterOptions>('/finance/tutor-payments/filter-options'),
  payrollRuns: () => fetchApi<PayrollRunRow[]>('/finance/payroll/runs'),
  payrollRun: (id: string) => fetchApi<PayrollRunDetail>(`/finance/payroll/runs/${id}`),
  variablePayApprovals: () => fetchApi<VariablePayApproval[]>('/finance/payroll/approvals'),
  payrollRecords: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<PayrollRecordsPage>(`/finance/payroll/records${q.toString() ? `?${q.toString()}` : ''}`);
  },
  payrollRecordFilterOptions: () => fetchApi<{ departments: Array<{ id: string; name: string }> }>('/finance/payroll/records/filter-options'),
  salaryHistory: (employeeId: string) => fetchApi<SalaryHistory>(`/finance/payroll/employees/${employeeId}/history`),
  payslip: (entryId: string) => fetchApi<Payslip>(`/finance/payroll/payslips/${entryId}`),
  payrollEmployees: (search?: string) => fetchApi<PayrollEmployee[]>(`/finance/payroll/employees${search ? `?search=${encodeURIComponent(search)}` : ''}`),
  advances: (status?: string) => fetchApi<AdvanceRow[]>(`/finance/payroll/advances${status ? `?status=${status}` : ''}`),
  refunds: (params: { status?: string; collectionId?: string; invoiceId?: string } = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<RefundRow[]>(`/finance/refunds${q.toString() ? `?${q.toString()}` : ''}`);
  },
  borrowings: (params: { direction?: string; status?: string; search?: string } = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<BorrowingRow[]>(`/finance/borrowings${q.toString() ? `?${q.toString()}` : ''}`);
  },
  borrowing: (id: string) => fetchApi<BorrowingRow>(`/finance/borrowings/${id}`),
  borrowingSummary: () => fetchApi<BorrowingSummary>('/finance/borrowings/summary'),
  reportOverview: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<ReportOverview>(`/finance/reports/overview${q.toString() ? `?${q.toString()}` : ''}`);
  },
  dashboard: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<FinanceDashboard>(`/finance/reports/dashboard${q.toString() ? `?${q.toString()}` : ''}`);
  },
  transactions: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<{ rows: TransactionRow[]; more: boolean }>(`/finance/reports/transactions?${q.toString()}`);
  },
  reportRecords: (params: Record<string, string | undefined> & { kind?: RecordKind }) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<{ kind: RecordKind; rows: ReportRecord[] }>(`/finance/reports/records?${q.toString()}`);
  },
  reportExceptions: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<ExceptionsReport>(`/finance/reports/exceptions${q.toString() ? `?${q.toString()}` : ''}`);
  },
  exchangeRates: () => fetchApi<ExchangeRate[]>('/finance/exchange-rates'),
  accountStatements: (accountId: string) => fetchApi<StatementListRow[]>(`/finance/accounts/${accountId}/statements`),
  statement: (id: string) => fetchApi<Statement>(`/finance/statements/${id}`),
  suggestions: (id: string) => fetchApi<Suggestion[]>(`/finance/statements/${id}/suggestions`),
  statements: (status?: string) =>
    fetchApi<StatementSummaryRow[]>(`/finance/statements${status ? `?status=${status}` : ''}`),
  /** Finance Head: the team's permissions and every change made to them. */
  team: () => fetchApi<TeamView>('/finance/team'),
  teamHistory: () => fetchApi<TeamHistoryRow[]>('/finance/team/history'),
};
