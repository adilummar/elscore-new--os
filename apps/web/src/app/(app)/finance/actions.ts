'use server';

import { revalidatePath } from 'next/cache';

import { fetchApi } from '@/lib/api/client';
import { plainError } from '@/lib/errors/plain-error';
import type { EnrolmentOutcome, BillDetail, PaymentAccount, StudentOption, Submission } from '@/lib/finance/money-in';
import type { QuotationPrice } from '@/app/(app)/mentoring/payment-view';
import type { Expense, ExpenseDetail } from '@/lib/finance/expenses';
import type { AdvanceRow, PayrollRunDetail } from '@/lib/finance/payroll';
import type { BorrowingRow } from '@/lib/finance/borrowing';
import type { RefundRow } from '@/lib/finance/refunds';
import type { PrepareResult, PreviewRow, TutorStatementDetail } from '@/lib/finance/tutor-payments';
import type { Assignee, ContactOutcome, OpenUnbilled, ReceivableDetail } from '@/lib/finance/receivables';
import type { FinanceAccount, LedgerEntry, Paginated, ParsedCsv, Result, Statement, Transfer } from '@/lib/finance/types';
import { statementQuery, type StatementRange, type StatementSummary } from '@/lib/finance/class-statement';
import type { TeamMember, TeamPermissionState } from '@/lib/finance/team';

/**
 * Server actions return a result instead of throwing: in production Next.js hides the
 * message of an error thrown from a server action, and people need to see why something failed.
 */
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    return { ok: false, error: plainError(e), code: (e as { code?: string } | null)?.code };
  }
}

const post = <T>(path: string, body?: unknown) =>
  fetchApi<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

function refresh(accountId?: string) {
  revalidatePath('/finance');
  revalidatePath('/finance/accounts');
  if (accountId) revalidatePath(`/finance/accounts/${accountId}`);
}

export async function createAccountAction(input: {
  name: string;
  type: 'BANK' | 'CASH';
  currency: 'AED' | 'INR';
  institution?: string;
  country?: string;
  openingBalance: string;
  openingBalanceDate: string;
}) {
  const result = await run(() => post<FinanceAccount>('/finance/accounts', input));
  if (result.ok) refresh();
  return result;
}

export async function recordEntryAction(
  accountId: string,
  input: {
    direction: 'MONEY_IN' | 'MONEY_OUT';
    amount: string;
    entryDate: string;
    description: string;
    category: string;
    bankReference?: string;
    idempotencyKey: string;
  },
) {
  const result = await run(() => post<LedgerEntry>(`/finance/accounts/${accountId}/entries`, input));
  if (result.ok) refresh(accountId);
  return result;
}

export async function loadMoreEntriesAction(accountId: string, cursor: string, filters: Record<string, string> = {}) {
  const q = new URLSearchParams({ limit: '25', cursor });
  for (const k of ['from', 'to', 'direction', 'sourceModule', 'reconciliation']) if (filters[k]) q.set(k, filters[k]);
  return run(() => fetchApi<Paginated<LedgerEntry>>(`/finance/accounts/${accountId}/entries?${q.toString()}`));
}

export async function createTransferAction(input: {
  sourceAccountId: string;
  destinationAccountId: string;
  amountSent: string;
  amountReceived: string;
  exchangeRate?: string;
  chargesAmount?: string;
  transferDate: string;
  reference?: string;
}) {
  const result = await run(() => post<Transfer & { requiresApproval: boolean }>('/finance/transfers', input));
  if (result.ok) refresh(input.sourceAccountId);
  return result;
}

export async function confirmTransferAction(id: string) {
  const result = await run(() => post<Transfer>(`/finance/transfers/${id}/confirm`));
  if (result.ok) refresh();
  return result;
}

export async function approveTransferAction(id: string) {
  const result = await run(() => post<Transfer>(`/finance/transfers/${id}/approve`));
  if (result.ok) refresh();
  return result;
}

export async function cancelTransferAction(id: string) {
  const result = await run(() => post<Transfer>(`/finance/transfers/${id}/cancel`));
  if (result.ok) refresh();
  return result;
}

/** A rate is never overwritten: a correction for the same date is a new row, and the newest wins. */
export async function setExchangeRateAction(input: { fromCurrency: 'AED' | 'INR'; toCurrency: 'AED' | 'INR'; rate: string; rateDate: string }) {
  const result = await run(() => post<{ id: string }>('/finance/exchange-rates', input));
  if (result.ok) {
    revalidatePath('/finance/reports');
    refresh();
  }
  return result;
}

// ── Money in ─────────────────────────────────────────────────────────────────

function refreshMoneyIn(billId?: string) {
  revalidatePath('/finance');
  revalidatePath('/finance/money-in');
  revalidatePath('/finance/money-in/verify');
  revalidatePath('/finance/accounts');
  if (billId) revalidatePath(`/finance/money-in/bills/${billId}`);
}

/** The student's monthly price per the latest quotation sent to Finance (offers included, no registration fee). */
export async function quotationPriceAction(studentId: string) {
  return run(() => fetchApi<QuotationPrice | null>(`/finance/students/${encodeURIComponent(studentId)}/quotation-price`));
}

export type FinanceQuotationState = "waiting" | "returned" | "accepted" | "all";

/** Quotations Sales or a Mentor sent to Finance. Finance never sees the others. */
export async function financeQuotationsAction(state: FinanceQuotationState) {
  return run(() => fetchApi<{ rows: any[]; waiting: number }>(`/quotations/finance?state=${state}`));
}

export async function searchStudentsAction(q: string) {
  return run(() => fetchApi<StudentOption[]>(`/finance/students/search?q=${encodeURIComponent(q)}`));
}

/** Amounts recorded for the student that no bill covers yet. */
export async function openUnbilledAction(studentId: string) {
  return run(() => fetchApi<OpenUnbilled[]>(`/finance/students/${encodeURIComponent(studentId)}/open-unbilled`));
}

export async function createBillAction(input: {
  studentId: string;
  department: 'SALES' | 'ACADEMICS';
  billType: 'NEW_SALE' | 'RECURRING_TUITION' | 'ADDITIONAL_HOURS';
  billingMonth?: string;
  productName: string;
  hoursPurchased?: string;
  currency: 'AED' | 'INR';
  dueDate: string;
  discountAmount?: string;
  notes?: string;
  lineItems: Array<{ type: string; description: string; quantity: number; unitAmount: string }>;
  coversUnbilledIds?: string[];
  confirmDuplicate?: boolean;
}) {
  const result = await run(() => post<BillDetail>('/finance/bills', input));
  if (result.ok) {
    refreshMoneyIn();
    if (input.coversUnbilledIds?.length) refreshReceivables();
  }
  return result;
}

export async function updateBillAction(
  id: string,
  input: { reason: string; dueDate?: string; discountAmount?: string; productName?: string; hoursPurchased?: string; billingMonth?: string; notes?: string; lineItems?: Array<{ type: string; description: string; quantity: number; unitAmount: string }> },
) {
  const result = await run(() => fetchApi<BillDetail>(`/finance/bills/${id}`, { method: 'PATCH', body: JSON.stringify(input) }));
  if (result.ok) refreshMoneyIn(id);
  return result;
}

/** One bill with its payments, for the payment form on the lead. */
export async function getBillAction(id: string) {
  return run(() => fetchApi<BillDetail>(`/finance/bills/${id}`));
}

/** The day the parent pays the rest, or the day to call again. */
export async function setNextPaymentAction(id: string, input: { outcome: 'PROMISED_TO_PAY' | 'NO_ANSWER'; date: string; notes?: string }) {
  const result = await run(() => post<{ ok: boolean }>(`/finance/bills/${id}/next-payment`, input));
  if (result.ok) refreshMoneyIn(id);
  return result;
}

export async function cancelBillAction(id: string, reason: string) {
  const result = await run(() => post<BillDetail>(`/finance/bills/${id}/cancel`, { reason }));
  if (result.ok) refreshMoneyIn(id);
  return result;
}

/** The open accounts in one currency, by name, for the payment form. */
export async function getPaymentAccountsAction(currency: string) {
  return run(() => fetchApi<PaymentAccount[]>(`/finance/payment-accounts?currency=${encodeURIComponent(currency)}`));
}

export async function submitPaymentAction(
  billId: string,
  input: { amountReceived: string; paymentDate: string; paymentMethod: string; receivedInto: 'BANK' | 'CASH'; accountId?: string; transactionReference?: string; evidenceUrl?: string; restDueDate?: string; idempotencyKey: string; confirmDuplicate?: boolean },
) {
  const result = await run(() => post<Submission>(`/finance/bills/${billId}/submissions`, input));
  if (result.ok) refreshMoneyIn(billId);
  return result;
}

/** The submitter fixes a payment Finance sent back, and sends it to Finance again. */
export async function resubmitPaymentAction(
  billId: string,
  submissionId: string,
  input: { amountReceived: string; paymentDate: string; paymentMethod: string; receivedInto: 'BANK' | 'CASH'; accountId?: string; transactionReference?: string; evidenceUrl?: string; confirmDuplicate?: boolean },
) {
  const result = await run(() => post<Submission>(`/finance/submissions/${submissionId}/resubmit`, input));
  if (result.ok) refreshMoneyIn(billId);
  return result;
}

export async function verifyPaymentAction(id: string, input: { accountId: string; confirmBillChange?: boolean; note?: string }) {
  const result = await run(() => post<{ collection: { id: string; businessId: string }; receipt: { businessId: string }; enrolment: EnrolmentOutcome }>(`/finance/submissions/${id}/verify`, input));
  if (result.ok) refreshMoneyIn();
  return result;
}

export async function reviewSubmissionAction(id: string, action: 'reject' | 'return', note: string) {
  const result = await run(() => post<Submission>(`/finance/submissions/${id}/${action}`, { note }));
  if (result.ok) refreshMoneyIn();
  return result;
}

export async function reverseCollectionAction(billId: string, collectionId: string, reason: string) {
  const result = await run(() => post<{ id: string }>(`/finance/collections/${collectionId}/reverse`, { reason }));
  if (result.ok) refreshMoneyIn(billId);
  return result;
}

// ── Money out (expenses) ─────────────────────────────────────────────────────

function refreshExpenses(id?: string) {
  revalidatePath('/finance');
  revalidatePath('/finance/money-out');
  revalidatePath('/finance/accounts');
  if (id) revalidatePath(`/finance/money-out/${id}`);
}

export async function createExpenseAction(input: {
  expenseDate: string;
  department: string;
  category: string;
  description: string;
  payeeName?: string;
  amount: string;
  currency: 'AED' | 'INR';
  evidenceUrl?: string;
  confirmDuplicate?: boolean;
}) {
  const result = await run(() => post<Expense>('/finance/expenses', input));
  if (result.ok) refreshExpenses();
  return result;
}

export async function updateExpenseAction(
  id: string,
  input: { description?: string; payeeName?: string; amount?: string; evidenceUrl?: string; category?: string },
) {
  const result = await run(() => fetchApi<Expense>(`/finance/expenses/${id}`, { method: 'PATCH', body: JSON.stringify(input) }));
  if (result.ok) refreshExpenses(id);
  return result;
}

export async function reviewExpenseAction(id: string, action: 'verify' | 'return' | 'reject', note?: string) {
  const result = await run(() => post<Expense>(`/finance/expenses/${id}/${action}`, action === 'verify' ? { note } : { note }));
  if (result.ok) refreshExpenses(id);
  return result;
}

export async function approveExpenseAction(id: string) {
  const result = await run(() => post<Expense>(`/finance/expenses/${id}/approve`));
  if (result.ok) refreshExpenses(id);
  return result;
}

export async function cancelExpenseAction(id: string, reason: string) {
  const result = await run(() => post<Expense>(`/finance/expenses/${id}/cancel`, { reason }));
  if (result.ok) refreshExpenses(id);
  return result;
}

export async function payExpenseAction(
  id: string,
  input: { accountId: string; amount: string; paidAt: string; method: string; reference?: string; idempotencyKey: string },
) {
  const result = await run(() => post<{ id: string }>(`/finance/expenses/${id}/payments`, input));
  if (result.ok) refreshExpenses(id);
  return result;
}

export async function reverseExpensePaymentAction(expenseId: string, paymentId: string, reason: string) {
  const result = await run(() => post<{ id: string }>(`/finance/expenses/payments/${paymentId}/reverse`, { reason }));
  if (result.ok) refreshExpenses(expenseId);
  return result;
}

export type { ExpenseDetail };

// ── Payroll ──────────────────────────────────────────────────────────────────

function refreshPayroll(runId?: string) {
  revalidatePath('/finance');
  revalidatePath('/finance/money-out');
  revalidatePath('/finance/money-out/payroll');
  revalidatePath('/finance/money-out/payroll/terms');
  revalidatePath('/finance/money-out/payroll/advances');
  if (runId) revalidatePath(`/finance/money-out/payroll/${runId}`);
}

export async function setSalaryTermsAction(
  employeeId: string,
  input: { currency: 'AED' | 'INR'; baseSalary: string; allowances?: string; recurringDeductions?: string; effectiveFrom: string; note?: string },
) {
  const result = await run(() => post<{ id: string }>(`/finance/payroll/employees/${employeeId}/terms`, input));
  if (result.ok) refreshPayroll();
  return result;
}

export async function requestAdvanceAction(input: { employeeId: string; amount: string; currency: 'AED' | 'INR'; reason: string }) {
  const result = await run(() => post<AdvanceRow>('/finance/payroll/advances', input));
  if (result.ok) refreshPayroll();
  return result;
}

export async function decideAdvanceAction(id: string, approve: boolean, note?: string) {
  const result = await run(() => post<AdvanceRow>(`/finance/payroll/advances/${id}/decision`, { approve, note }));
  if (result.ok) refreshPayroll();
  return result;
}

export async function payAdvanceAction(id: string, input: { accountId: string; paidAt: string; method?: string; reference?: string; idempotencyKey: string }) {
  const result = await run(() => post<AdvanceRow>(`/finance/payroll/advances/${id}/pay`, input));
  if (result.ok) refreshPayroll();
  return result;
}

export async function preparePayrollAction(period: string) {
  const result = await run(() => post<PayrollRunDetail>('/finance/payroll/runs', { period }));
  if (result.ok) refreshPayroll();
  return result;
}

export async function payrollRunAction(id: string, action: 'finalize' | 'submit') {
  const result = await run(() => post<PayrollRunDetail>(`/finance/payroll/runs/${id}/${action}`));
  if (result.ok) refreshPayroll(id);
  return result;
}

export async function payrollRunNoteAction(id: string, action: 'return' | 'cancel', note: string) {
  const result = await run(() => post<PayrollRunDetail>(`/finance/payroll/runs/${id}/${action}`, { note }));
  if (result.ok) refreshPayroll(id);
  return result;
}

export async function addPayrollItemAction(runId: string, entryId: string, input: { kind: 'ADDITION' | 'DEDUCTION'; label: string; amount: string }) {
  const result = await run(() => post<{ id: string }>(`/finance/payroll/entries/${entryId}/items`, input));
  if (result.ok) refreshPayroll(runId);
  return result;
}

export async function removePayrollItemAction(runId: string, itemId: string) {
  const result = await run(() => post<{ id: string }>(`/finance/payroll/items/${itemId}/remove`));
  if (result.ok) refreshPayroll(runId);
  return result;
}

export async function setRecoveryAction(runId: string, entryId: string, amount: string) {
  const result = await run(() => post<{ id: string }>(`/finance/payroll/entries/${entryId}/recovery`, { amount }));
  if (result.ok) refreshPayroll(runId);
  return result;
}

// ── Tutor payments ───────────────────────────────────────────────────────────

function refreshTutorPayments(id?: string) {
  revalidatePath('/finance');
  revalidatePath('/finance/money-out');
  revalidatePath('/finance/money-out/tutors');
  if (id) revalidatePath(`/finance/money-out/tutors/${id}`);
}

export async function previewTutorPaymentsAction(period: string) {
  return run(() => fetchApi<PreviewRow[]>(`/finance/tutor-payments/preview?period=${encodeURIComponent(period)}`));
}

export async function prepareTutorPaymentsAction(period: string) {
  const result = await run(() => post<PrepareResult>('/finance/tutor-payments/prepare', { period }));
  if (result.ok) refreshTutorPayments();
  return result;
}

export async function tutorStatementAction(id: string, action: 'refresh' | 'finalize') {
  const result = await run(() => post<TutorStatementDetail>(`/finance/tutor-payments/${id}/${action}`));
  if (result.ok) refreshTutorPayments(id);
  return result;
}

export async function adjustTutorStatementAction(id: string, amount: string, note: string) {
  const result = await run(() => post<TutorStatementDetail>(`/finance/tutor-payments/${id}/adjustment`, { amount, note }));
  if (result.ok) refreshTutorPayments(id);
  return result;
}

export async function noteTutorStatementAction(id: string, action: 'return' | 'cancel', note: string) {
  const result = await run(() => post<TutorStatementDetail>(`/finance/tutor-payments/${id}/${action}`, { note }));
  if (result.ok) refreshTutorPayments(id);
  return result;
}

// ── Receivables and student accounts ─────────────────────────────────────────

function refreshReceivables(kind?: string, id?: string) {
  revalidatePath('/finance');
  revalidatePath('/finance/receivables');
  revalidatePath('/finance/students');
  if (kind && id) revalidatePath(`/finance/receivables/${kind}/${id}`);
}

export async function searchUnbilledStudentsAction(q: string) {
  return run(() => fetchApi<StudentOption[]>(`/finance/receivables/students/search?q=${encodeURIComponent(q)}`));
}

export async function searchAssigneesAction(q: string) {
  return run(() => fetchApi<Assignee[]>(`/finance/assignees?q=${encodeURIComponent(q)}`));
}

export async function createUnbilledAction(input: {
  studentId: string;
  amount: string;
  currency: 'AED' | 'INR';
  reason: string;
  responsibleDepartment: 'SALES' | 'ACADEMICS';
  assignedUserId?: string;
}) {
  const result = await run(() => post<{ id: string; businessId: string }>('/finance/receivables/unbilled', input));
  if (result.ok) refreshReceivables();
  return result;
}

export async function closeUnbilledAction(id: string, reason: string, billId?: string) {
  const result = await run(() => post<{ id: string }>(`/finance/receivables/unbilled/${id}/close`, { reason, billId }));
  if (result.ok) refreshReceivables('UNBILLED', id);
  return result;
}

/** The classes held so far will not be charged (owner decision 2026-12-23). */
export async function noBillNeededAction(studentId: string, reason: string) {
  const result = await run(() => post<{ hours: string }>(`/finance/classes-without-bill/${studentId}/no-bill-needed`, { reason }));
  if (result.ok) refreshReceivables();
  return result;
}

export async function assignReceivableAction(
  kind: 'BILLED' | 'UNBILLED',
  id: string,
  input: { userId?: string; department?: 'SALES' | 'ACADEMICS'; note?: string },
) {
  const result = await run(() => post<ReceivableDetail>(`/finance/receivables/${kind}/${id}/assign`, input));
  if (result.ok) refreshReceivables(kind, id);
  return result;
}

export async function recordContactAction(
  kind: 'BILLED' | 'UNBILLED',
  id: string,
  input: { outcome: ContactOutcome; notes?: string; nextFollowUpDate?: string },
) {
  const result = await run(() => post<ReceivableDetail>(`/finance/receivables/${kind}/${id}/contact`, input));
  if (result.ok) refreshReceivables(kind, id);
  return result;
}

export async function createHourExceptionAction(studentId: string, input: { hours: string; reason: string }) {
  const result = await run(() => post<{ id: string }>(`/finance/student-accounts/${studentId}/exceptions`, input));
  if (result.ok) {
    refreshReceivables();
    revalidatePath(`/finance/students/${studentId}`);
  }
  return result;
}

export async function runHourAlertsAction() {
  const result = await run(() => post<{ checked: number; alertsSent: number }>('/finance/student-accounts/alerts/run'));
  if (result.ok) refreshReceivables();
  return result;
}

// ── Reconciliation ───────────────────────────────────────────────────────────

function refreshStatement(id: string, accountId?: string) {
  revalidatePath('/finance');
  revalidatePath(`/finance/statements/${id}`);
  if (accountId) revalidatePath(`/finance/accounts/${accountId}`);
}

export async function parseCsvAction(csv: string) {
  return run(() => post<ParsedCsv>('/finance/statements/parse-csv', { csv }));
}

export async function importStatementAction(
  accountId: string,
  input: {
    periodStart: string;
    periodEnd: string;
    openingBalance: string;
    closingBalance: string;
    lines: Array<{ lineDate: string; description: string; reference?: string; direction: 'MONEY_IN' | 'MONEY_OUT'; amount: string }>;
  },
) {
  const result = await run(() => post<Statement>(`/finance/accounts/${accountId}/statements`, input));
  if (result.ok) refresh(accountId);
  return result;
}

export async function confirmMatchesAction(statementId: string, matches: Array<{ lineId: string; entryId: string }>) {
  const result = await run(() => post<Statement>(`/finance/statements/${statementId}/matches`, { matches }));
  if (result.ok) refreshStatement(statementId, result.data.accountId);
  return result;
}

export async function lineActionAction(
  statementId: string,
  lineId: string,
  action: 'unmatch' | 'flag' | 'record-missing' | 'adjust',
  body?: Record<string, string>,
) {
  const result = await run(() => post<Statement>(`/finance/statement-lines/${lineId}/${action}`, body));
  if (result.ok) refreshStatement(statementId, result.data.accountId);
  return result;
}

export async function statementWorkflowAction(statementId: string, action: 'submit' | 'approve' | 'return', note?: string) {
  const result = await run(() => post<Statement>(`/finance/statements/${statementId}/${action}`, action === 'return' ? { note } : undefined));
  if (result.ok) refreshStatement(statementId, result.data.accountId);
  return result;
}

function refreshRefunds() {
  revalidatePath('/finance');
  revalidatePath('/finance/money-out');
  revalidatePath('/finance/money-out/refunds');
  revalidatePath('/finance/money-in');
}

export async function requestRefundAction(input: { collectionId: string; amount: string; reason: string }) {
  const result = await run(() => post<RefundRow>('/finance/refunds', input));
  if (result.ok) refreshRefunds();
  return result;
}

export async function decideRefundAction(id: string, approve: boolean, note?: string) {
  const result = await run(() => post<RefundRow>(`/finance/refunds/${id}/decision`, { approve, note }));
  if (result.ok) refreshRefunds();
  return result;
}

export async function cancelRefundAction(id: string) {
  const result = await run(() => post<RefundRow>(`/finance/refunds/${id}/cancel`));
  if (result.ok) refreshRefunds();
  return result;
}

// ── Borrowing & lending ──────────────────────────────────────────────────────

function refreshBorrowing(id?: string, accountIds: Array<string | null | undefined> = []) {
  revalidatePath('/finance/borrowing');
  if (id) revalidatePath(`/finance/borrowing/${id}`);
  for (const a of accountIds) if (a) refresh(a);
  revalidatePath('/finance');
  revalidatePath('/finance/reports');
}

export async function createBorrowingAction(input: {
  direction: 'BORROWED' | 'LENT';
  partyName: string;
  partyContact?: string;
  amount: string;
  currency: 'AED' | 'INR';
  startDate: string;
  expectedReturnDate?: string;
  openingBalance: boolean;
  accountId?: string;
  paymentMethod?: string;
  reference?: string;
  notes?: string;
  idempotencyKey: string;
}) {
  const result = await run(() => post<BorrowingRow>('/finance/borrowings', input));
  if (result.ok) refreshBorrowing(result.data.id, [input.accountId]);
  return result;
}

export async function recordBorrowingRepaymentAction(
  id: string,
  input: { amount: string; date: string; accountId: string; paymentMethod?: string; reference?: string; note?: string; idempotencyKey: string },
) {
  const result = await run(() => post<BorrowingRow>(`/finance/borrowings/${id}/repayments`, input));
  if (result.ok) refreshBorrowing(id, [input.accountId]);
  return result;
}

export async function reverseBorrowingMovementAction(id: string, movementId: string, reason: string, accountId?: string | null) {
  const result = await run(() => post<BorrowingRow>(`/finance/borrowings/${id}/movements/${movementId}/reverse`, { reason }));
  if (result.ok) refreshBorrowing(id, [accountId]);
  return result;
}

export async function updateBorrowingAction(id: string, input: { expectedReturnDate?: string | null; partyContact?: string; notes?: string }) {
  const result = await run(() => fetchApi<BorrowingRow>(`/finance/borrowings/${id}`, { method: 'PATCH', body: JSON.stringify(input) }));
  if (result.ok) refreshBorrowing(id);
  return result;
}

/** Finance Head: give, take away, or put back to the role one Finance permission for one team member. */
export async function setTeamPermissionAction(userId: string, input: { code: string; state: TeamPermissionState; reason?: string }) {
  const result = await run(() => fetchApi<TeamMember | null>(`/finance/team/${userId}/permissions`, { method: 'PUT', body: JSON.stringify(input) }));
  if (result.ok) revalidatePath('/finance/team');
  return result;
}

/** Department Head: approve variable pay, or turn it down with a reason (it comes off the pay). */
export async function decideVariablePayAction(itemId: string, approve: boolean, reason?: string) {
  const result = await run(() => post<{ id: string }>(`/finance/payroll/items/${itemId}/decide`, { approve, ...(reason ? { reason } : {}) }));
  if (result.ok) {
    revalidatePath('/finance/approvals');
    revalidatePath('/finance/money-out/payroll', 'layout');
  }
  return result;
}

/** How many verified classes a class statement would list for these dates. */
export async function classStatementAction(studentId: string, range: StatementRange) {
  return run(() => fetchApi<StatementSummary>(`/finance/student-accounts/${encodeURIComponent(studentId)}/class-statement?${statementQuery(range)}`));
}
