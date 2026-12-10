import type { Currency } from './types';

export type BorrowingDirection = 'BORROWED' | 'LENT';
export type BorrowingState = 'OPEN' | 'SETTLED' | 'CANCELLED';

export interface BorrowingMovement {
  id: string;
  kind: 'START' | 'REPAYMENT';
  amount: string;
  date: string;
  /** Null for an opening balance, where no money moved. */
  direction: 'MONEY_IN' | 'MONEY_OUT' | null;
  account: { id: string; name: string; businessId: string } | null;
  ledgerEntry: { id: string; businessId: string; entryDate: string } | null;
  paymentMethod: string | null;
  reference: string | null;
  note: string | null;
  status: 'POSTED' | 'REVERSED';
  reversedBy: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  createdBy: string;
  createdAt: string;
}

export interface BorrowingRow {
  id: string;
  businessId: string;
  direction: BorrowingDirection;
  partyName: string;
  partyContact: string | null;
  amount: string;
  currency: Currency;
  startDate: string;
  expectedReturnDate: string | null;
  isOpeningBalance: boolean;
  notes: string | null;
  evidenceRef: string | null;
  status: BorrowingState;
  repaid: string;
  outstanding: string;
  overdue: boolean;
  createdBy: string;
  createdAt: string;
  movements: BorrowingMovement[];
}

type Money = Partial<Record<Currency, string>>;

export interface BorrowingSummarySide {
  outstanding: Money;
  overdue: Money;
  openCount: number;
  overdueCount: number;
}

export interface BorrowingSummary {
  weOwe: BorrowingSummarySide;
  owedToUs: BorrowingSummarySide;
}

/** The plain words used everywhere for each direction. */
export const BORROWING_WORDS: Record<BorrowingDirection, { list: string; party: string; start: string; repay: string; repayButton: string; owed: string }> = {
  BORROWED: { list: 'We owe', party: 'Borrowed from', start: 'Money received', repay: 'Paid back', repayButton: 'Record a payment back', owed: 'We still owe' },
  LENT: { list: 'Owed to us', party: 'Lent to', start: 'Money given', repay: 'Received back', repayButton: 'Record money received back', owed: 'Still owed to us' },
};
