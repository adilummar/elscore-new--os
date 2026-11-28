import { fetchApi } from '@/lib/api/client';

import type { Bill, BillDetail, QueueItem } from './money-in';
import type { ReceivableDetail, ReceivablesPage, StudentAccountDetail, StudentAccountsPage } from './receivables';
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
  accounts: (params: { status?: string } = {}) => {
    const q = new URLSearchParams();
    if (params.status) q.set('status', params.status);
    return fetchApi<FinanceAccount[]>(`/finance/accounts${q.toString() ? `?${q.toString()}` : ''}`);
  },
  account: (id: string) => fetchApi<FinanceAccount>(`/finance/accounts/${id}`),
  entries: (id: string, cursor?: string, limit = 25) => {
    const q = new URLSearchParams({ limit: String(limit) });
    if (cursor) q.set('cursor', cursor);
    return fetchApi<Paginated<LedgerEntry>>(`/finance/accounts/${id}/entries?${q.toString()}`);
  },
  summary: (reportingCurrency?: string) =>
    fetchApi<FinanceSummary>(`/finance/accounts/summary${reportingCurrency ? `?reportingCurrency=${reportingCurrency}` : ''}`),
  transfers: (status?: string) =>
    fetchApi<Paginated<Transfer>>(`/finance/transfers${status ? `?status=${status}` : ''}`),
  bills: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<Paginated<Bill>>(`/finance/bills${q.toString() ? `?${q.toString()}` : ''}`);
  },
  bill: (id: string) => fetchApi<BillDetail>(`/finance/bills/${id}`),
  queue: (status = 'PENDING_VERIFICATION') => fetchApi<Paginated<QueueItem>>(`/finance/submissions?status=${status}&limit=50`),
  receivables: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<ReceivablesPage>(`/finance/receivables${q.toString() ? `?${q.toString()}` : ''}`);
  },
  receivable: (kind: string, id: string) => fetchApi<ReceivableDetail>(`/finance/receivables/${kind}/${id}`),
  studentAccounts: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return fetchApi<StudentAccountsPage>(`/finance/student-accounts${q.toString() ? `?${q.toString()}` : ''}`);
  },
  studentAccount: (id: string) => fetchApi<StudentAccountDetail>(`/finance/student-accounts/${id}`),
  accountStatements: (accountId: string) => fetchApi<StatementListRow[]>(`/finance/accounts/${accountId}/statements`),
  statement: (id: string) => fetchApi<Statement>(`/finance/statements/${id}`),
  suggestions: (id: string) => fetchApi<Suggestion[]>(`/finance/statements/${id}/suggestions`),
  statements: (status?: string) =>
    fetchApi<StatementSummaryRow[]>(`/finance/statements${status ? `?status=${status}` : ''}`),
};
