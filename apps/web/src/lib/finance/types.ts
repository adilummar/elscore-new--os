export type Currency = 'AED' | 'INR';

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

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };
