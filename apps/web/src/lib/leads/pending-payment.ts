import { indiaTodayIso } from '@/lib/time';

/** The live bill of a quotation, as the quotations list sends it. */
export interface QuotationBill {
  outstanding: string | number;
  dueDate: string | null;
  paymentSubmissions?: Array<{ verification: string; amountReceived: string | number }>;
  collectionFollowUps?: Array<{ outcome: string | null; nextFollowUpDate: string | null; notes: string | null; createdAt: string }>;
}

export interface PendingPayment {
  /** Still to come from the parent: what is owed, less the money already with Finance. */
  left: number;
  withFinance: number;
  /** Finance sent a payment back: correcting it comes first. */
  returned: boolean;
  step: 'PAY' | 'CALL';
  /** The day the parent pays, or the day to call again. */
  date: string | null;
  when: 'late' | 'today' | 'later' | null;
  note: string | null;
}

const cents = (v: string | number) => Math.round(Number(v) * 100);

/** What is left to collect on a quotation and what to do next. Null when nothing is left. Same rule as the API (pending-payment.ts). */
export function pendingPayment(bill: QuotationBill | null | undefined, today = indiaTodayIso()): PendingPayment | null {
  if (!bill) return null;
  const sent = bill.paymentSubmissions ?? [];
  const withFinance = sent.filter((s) => s.verification === 'PENDING_VERIFICATION').reduce((n, s) => n + cents(s.amountReceived), 0);
  const left = cents(bill.outstanding) - withFinance;
  if (left <= 0) return null;
  const last = bill.collectionFollowUps?.[0];
  const call = last?.outcome === 'NO_ANSWER' && !!last.nextFollowUpDate;
  const date = (call ? last!.nextFollowUpDate : bill.dueDate)?.slice(0, 10) ?? null;
  return {
    left: left / 100,
    withFinance: withFinance / 100,
    returned: sent.some((s) => s.verification === 'RETURNED'),
    step: call ? 'CALL' : 'PAY',
    date,
    when: date === null ? null : date < today ? 'late' : date === today ? 'today' : 'later',
    note: last?.notes ?? null,
  };
}
