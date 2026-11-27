import { fetchApi } from '@/lib/api/client';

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
  accountStatements: (accountId: string) => fetchApi<StatementListRow[]>(`/finance/accounts/${accountId}/statements`),
  statement: (id: string) => fetchApi<Statement>(`/finance/statements/${id}`),
  suggestions: (id: string) => fetchApi<Suggestion[]>(`/finance/statements/${id}/suggestions`),
  statements: (status?: string) =>
    fetchApi<StatementSummaryRow[]>(`/finance/statements${status ? `?status=${status}` : ''}`),
};
