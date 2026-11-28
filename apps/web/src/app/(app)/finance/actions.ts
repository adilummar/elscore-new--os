'use server';

import { revalidatePath } from 'next/cache';

import { fetchApi } from '@/lib/api/client';
import type { BillDetail, StudentOption, Submission } from '@/lib/finance/money-in';
import type { Assignee, ContactOutcome, ReceivableDetail } from '@/lib/finance/receivables';
import type { FinanceAccount, LedgerEntry, Paginated, ParsedCsv, Result, Statement, Transfer } from '@/lib/finance/types';

/**
 * Server actions return a result instead of throwing: in production Next.js hides the
 * message of an error thrown from a server action, and people need to see why something failed.
 */
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    const message = e instanceof Error && e.message && e.message !== 'UNAUTHORIZED' ? e.message : 'Something went wrong. Try again.';
    return { ok: false, error: message };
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

export async function loadMoreEntriesAction(accountId: string, cursor: string) {
  return run(() => fetchApi<Paginated<LedgerEntry>>(`/finance/accounts/${accountId}/entries?limit=25&cursor=${encodeURIComponent(cursor)}`));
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

// ── Money in ─────────────────────────────────────────────────────────────────

function refreshMoneyIn(billId?: string) {
  revalidatePath('/finance');
  revalidatePath('/finance/money-in');
  revalidatePath('/finance/money-in/verify');
  revalidatePath('/finance/accounts');
  if (billId) revalidatePath(`/finance/money-in/bills/${billId}`);
}

export async function searchStudentsAction(q: string) {
  return run(() => fetchApi<StudentOption[]>(`/finance/students/search?q=${encodeURIComponent(q)}`));
}

export async function createBillAction(input: {
  studentId: string;
  department: 'SALES' | 'ACADEMICS';
  billType: 'NEW_SALE' | 'RECURRING_TUITION';
  billingMonth?: string;
  productName: string;
  hoursPurchased?: string;
  currency: 'AED' | 'INR';
  dueDate: string;
  discountAmount?: string;
  lineItems: Array<{ type: string; description: string; quantity: number; unitAmount: string }>;
}) {
  const result = await run(() => post<BillDetail>('/finance/bills', input));
  if (result.ok) refreshMoneyIn();
  return result;
}

export async function updateBillAction(
  id: string,
  input: { reason: string; dueDate?: string; discountAmount?: string; productName?: string; hoursPurchased?: string; billingMonth?: string },
) {
  const result = await run(() => fetchApi<BillDetail>(`/finance/bills/${id}`, { method: 'PATCH', body: JSON.stringify(input) }));
  if (result.ok) refreshMoneyIn(id);
  return result;
}

export async function cancelBillAction(id: string, reason: string) {
  const result = await run(() => post<BillDetail>(`/finance/bills/${id}/cancel`, { reason }));
  if (result.ok) refreshMoneyIn(id);
  return result;
}

export async function submitPaymentAction(
  billId: string,
  input: { amountReceived: string; paymentDate: string; paymentMethod: string; transactionReference?: string; evidenceUrl?: string; idempotencyKey: string },
) {
  const result = await run(() => post<Submission>(`/finance/bills/${billId}/submissions`, input));
  if (result.ok) refreshMoneyIn(billId);
  return result;
}

export async function verifyPaymentAction(id: string, input: { accountId: string; confirmBillChange?: boolean; note?: string }) {
  const result = await run(() => post<{ collection: { id: string; businessId: string }; receipt: { businessId: string } }>(`/finance/submissions/${id}/verify`, input));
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
