/** What the Payment tab shows, arranged from the numbers the API worked out. No money rule lives here: the API (student-payment.ts) owns them. */
import { dateText, minutesText } from './student-hub-view';

export type PaymentState = 'UNKNOWN' | 'OK' | 'LOW' | 'EXHAUSTED' | 'OVERDRAWN';

export type RunOut =
  | { kind: 'UNKNOWN' }
  | { kind: 'OVERDRAWN'; minutesOver: number }
  | { kind: 'EXHAUSTED' }
  | { kind: 'ENDS'; date: string; daysLeft: number; classesCovered: number; partial: boolean }
  | { kind: 'BEYOND'; coveredUntil: string; classesCovered: number; estimatedEnd: string | null };

export interface PaymentData {
  currency: string;
  billed: number;
  paid: number;
  refunded: number;
  outstanding: number;
  registrationFee: number;
  tuitionPaid: number;
  hourlyRate: number | null;
  rateSource: 'OFFER' | 'NORMAL' | null;
  paidMinutes: number | null;
  consumedMinutes: number;
  waitingMinutes: number;
  remainingMinutes: number | null;
  runOut: RunOut;
  state: PaymentState;
  nextInstallment: { sequence: number; amount: number; dueDate: string; overdue: boolean } | null;
  overdueAmount: number;
  payments: Array<{ id: string; businessId: string; amount: number; status: string; receivedAt: string; refundedAmount: number }>;
  /** The latest quotation sent to Finance (or, for older students, the latest one): monthly tuition with offers, no registration fee. */
  quotation?: QuotationPrice | null;
  /** The student behind this activation, for the quotation and bill buttons. */
  studentId?: string;
  asOf: string;
  horizonEnd: string;
}

export interface QuotationPrice {
  quotationNumber: string;
  sentToFinanceAt: string | null;
  currency: string;
  normalMonthly: number;
  offerMonthly: number | null;
  lines: Array<{ subjectName: string; monthlyHours: number; normalRate: number; offerRate: number | null; normalMonthly: number; offerMonthly: number | null }>;
}

export const money = (amount: number, currency: string): string => `${currency} ${amount.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`;

export const STATE_WORDS: Record<PaymentState, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  OK: { label: 'Paid time is healthy', tone: 'success' },
  LOW: { label: 'Paid time is running low', tone: 'warning' },
  EXHAUSTED: { label: 'Paid time is used up', tone: 'warning' },
  OVERDRAWN: { label: 'More classes taken than paid for', tone: 'danger' },
  UNKNOWN: { label: 'Class time cannot be worked out yet', tone: 'neutral' },
};

/** The one sentence at the top: when the paid time finishes, or why that cannot be said. */
export function headline(d: PaymentData): string {
  const r = d.runOut;
  switch (r.kind) {
    case 'ENDS':
      return `The paid time finishes on ${dateText(r.date)}${r.partial ? ', partway through that class' : ', with that class'}. That is ${r.daysLeft === 0 ? 'today' : r.daysLeft === 1 ? 'tomorrow' : `in ${r.daysLeft} days`}, after ${r.classesCovered} more ${r.classesCovered === 1 ? 'class' : 'classes'}.`;
    case 'BEYOND':
      return r.estimatedEnd
        ? `The paid time covers every class scheduled until ${dateText(r.coveredUntil)}. At the current pace it lasts until about ${dateText(r.estimatedEnd)}.`
        : `The paid time covers every class scheduled until ${dateText(r.coveredUntil)}.`;
    case 'EXHAUSTED':
      return 'All the paid class time has been used. The next class needs a new payment.';
    case 'OVERDRAWN':
      return `${minutesText(r.minutesOver)} more have been taken than were paid for. A payment is needed to cover them.`;
    default:
      return d.paid <= 0 ? 'No payment is recorded for this student yet.' : 'There is no price per hour on record, so the paid money cannot be turned into class time.';
  }
}

export interface Segment { key: 'used' | 'waiting' | 'left'; label: string; minutes: number; percent: number }

/** The bar: used, waiting for verification, and left, as shares of the class time bought. When more was used than bought, used fills the bar. */
export function segmentsOf(d: PaymentData): Segment[] {
  if (d.paidMinutes === null || d.paidMinutes <= 0) return [];
  const total = Math.max(d.paidMinutes, d.consumedMinutes + d.waitingMinutes);
  const used = d.consumedMinutes;
  const waiting = Math.min(d.waitingMinutes, Math.max(0, d.paidMinutes - used));
  const left = Math.max(0, d.paidMinutes - used - waiting);
  const share = (m: number) => Math.round((m / total) * 1000) / 10;
  return [
    { key: 'used', label: 'Used', minutes: used, percent: share(used) },
    { key: 'waiting', label: 'Waiting for verification', minutes: waiting, percent: share(waiting) },
    { key: 'left', label: 'Left', minutes: left, percent: share(left) },
  ].filter((s) => s.minutes > 0) as Segment[];
}

export const RATE_WORDS = { OFFER: 'the offer price', NORMAL: 'the normal price' } as const;
