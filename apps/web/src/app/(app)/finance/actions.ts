'use server';

import { revalidatePath } from 'next/cache';

import { fetchApi } from '@/lib/api/client';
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
