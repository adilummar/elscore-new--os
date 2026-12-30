export type Currency = 'AED' | 'INR';
export const CURRENCY_OPTIONS: Array<{ value: Currency; label: string }> = [{ value: 'AED', label: 'AED' }, { value: 'INR', label: 'INR' }];

export interface FinanceAccount {
  id: string;
  businessId: string;
  name: string;
  type: 'BANK' | 'CASH';
  institution: string | null;
  country: string | null;
  currency: Currency;
  status: 'ACTIVE' | 'INACTIVE';
  openingBalance: string;
  openingBalanceDate: string;
  closingBalance: string | null;
  /** Calculated by the API from the opening balance and ledger entries. */
  balance: string;
}

export interface LedgerEntry {
  id: string;
  businessId: string;
  direction: 'MONEY_IN' | 'MONEY_OUT';
  amount: string;
  currency: Currency;
  entryDate: string;
  description: string;
  sourceModule: string;
  category: string | null;
  bankReference: string | null;
  status: 'POSTED' | 'REVERSED';
  reversesEntryId: string | null;
  reconciliation: 'UNMATCHED' | 'MATCHED' | 'DIFFERENCE' | 'RECONCILED';
}

export interface Paginated<T> {
  data: T[];
  pagination: { nextCursor: string | null; hasNextPage: boolean; limit: number };
}

export interface FinanceSummary {
  asOf: string;
  totals: Array<{ currency: Currency; total: string }>;
  consolidated: null | {
    reportingCurrency: Currency;
    total: string;
    conversions: Array<{ currency: Currency; rate: string; rateDate: string }>;
    missingRates: Currency[];
  };
}

export interface Transfer {
  id: string;
  businessId: string;
  sourceAccountId: string;
  destinationAccountId: string;
  amountSent: string;
  amountReceived: string;
  exchangeRate: string | null;
  chargesAmount: string;
  status: 'PENDING_CONFIRMATION' | 'COMPLETED' | 'CANCELLED';
  transferDate: string;
  approvedBy: string | null;
  createdBy: string;
  reference: string | null;
  createdAt: string;
  completedAt: string | null;
  source?: { name: string; currency: Currency };
  destination?: { name: string; currency: Currency };
}

export interface StatementSummaryRow {
  id: string;
  businessId: string;
  periodStart: string;
  periodEnd: string;
  status: 'IN_PROGRESS' | 'PENDING_REVIEW' | 'CLOSED';
  account: { id: string; name: string; currency: Currency };
}

/** `code` is set when the API names the problem, e.g. POSSIBLE_DUPLICATE. */
export type Result<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

// ── Reconciliation ───────────────────────────────────────────────────────────

export type StatementStatus = 'IN_PROGRESS' | 'PENDING_REVIEW' | 'CLOSED';
export type LineMatch = 'UNMATCHED' | 'MATCHED' | 'DIFFERENCE';

export interface StatementLine {
  id: string;
  rowNumber: number;
  lineDate: string;
  description: string;
  reference: string | null;
  direction: 'MONEY_IN' | 'MONEY_OUT';
  amount: string;
  matchStatus: LineMatch;
  matchedEntryId: string | null;
  note: string | null;
  matchedEntry?: { id: string; businessId: string; description: string; entryDate: string; sourceModule: string } | null;
}

export interface ReconciliationSummary {
  statementClosing: string;
  systemBalance: string;
  expectedBankBalance: string;
  difference: string;
  totalLines: number;
  matchedLines: number;
  unresolvedLines: number;
  outstandingSystemEntries: number;
  outstandingSystemNet: string;
  readyToSubmit: boolean;
}

export interface Statement {
  id: string;
  businessId: string;
  accountId: string;
  periodStart: string;
  periodEnd: string;
  openingBalance: string;
  closingBalance: string;
  status: StatementStatus;
  preparedBy: string | null;
  reviewNote: string | null;
  lines: StatementLine[];
  summary: ReconciliationSummary;
}

export interface StatementListRow {
  id: string;
  businessId: string;
  periodStart: string;
  periodEnd: string;
  openingBalance: string;
  closingBalance: string;
  status: StatementStatus;
}

export interface Suggestion {
  lineId: string;
  rowNumber: number;
  suggestedEntryId: string | null;
  candidates: Array<{ entryId: string; businessId: string; description: string; entryDate: string; score: number }>;
}

export interface ParsedCsvLine {
  rowNumber: number;
  lineDate: string;
  description: string;
  reference?: string;
  direction: 'MONEY_IN' | 'MONEY_OUT';
  amount: string;
}

export interface ParsedCsv {
  lines: ParsedCsvLine[];
  errors: Array<{ row: number; message: string }>;
}
