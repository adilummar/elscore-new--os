/**
 * What a student has paid, how much class time that buys, how much is used, and when it runs out. Pure rules over what the finance and
 * mentoring records already hold, with no database access, so every rule is tested directly.
 *
 * How the numbers are worked out (the page says the same in plain words):
 *  - Paid is every successful payment on the student's issued invoices, less refunds that were carried out. A reversed payment counts for nothing.
 *  - The registration fee is paid first, so it is taken off before paid money is turned into class time.
 *  - Class time bought = tuition paid divided by the hourly rate. The rate is the student's quotation: the offer (or normal) monthly price
 *    divided by the monthly hours it covers. With no quotation there is no rate, and the page says so instead of guessing.
 *  - Class time used = classes the Mentor has verified. A class that has been held but not verified yet is shown apart, as waiting.
 *  - The payment "finishes" on the class that uses the last of the bought time, counting the waiting classes first and then the scheduled ones.
 */

export const LOW_DAYS = 14;
export const LOW_CLASSES = 4;

export type PaymentState = 'UNKNOWN' | 'OK' | 'LOW' | 'EXHAUSTED' | 'OVERDRAWN';

export interface PaymentFacts {
  /** YYYY-MM-DD, the school day it is today. */
  today: string;
  currency: string;
  invoices: Array<{
    id: string;
    businessId: string;
    status: string;
    total: number;
    /** The registration fee on this invoice. */
    registrationFee: number;
    payments: Array<{ id: string; businessId: string; amount: number; status: string; receivedAt: string; refundedAmount: number }>;
    installments: Array<{ sequence: number; amount: number; amountPaid: number; dueDate: string; status: string }>;
  }>;
  hourlyRate: number | null;
  rateSource: 'OFFER' | 'NORMAL' | null;
  /** Minutes of classes the Mentor verified. */
  consumedMinutes: number;
  /** Classes expected to use paid time, in date order: held but not yet verified, then scheduled. */
  expected: Array<{ date: string; minutes: number; kind: 'WAITING' | 'SCHEDULED' }>;
  /** The last day the scheduled classes were looked at. */
  horizonEnd: string;
}

export type RunOut =
  | { kind: 'UNKNOWN' }
  | { kind: 'OVERDRAWN'; minutesOver: number }
  | { kind: 'EXHAUSTED' }
  | { kind: 'ENDS'; date: string; daysLeft: number; classesCovered: number; partial: boolean }
  | { kind: 'BEYOND'; coveredUntil: string; classesCovered: number; estimatedEnd: string | null };

export interface PaymentSummary {
  currency: string;
  /** What the student is billed on issued invoices. */
  billed: number;
  paid: number;
  refunded: number;
  outstanding: number;
  registrationFee: number;
  tuitionPaid: number;
  hourlyRate: number | null;
  rateSource: 'OFFER' | 'NORMAL' | null;
  /** Class time bought, in minutes. Null while there is no rate. */
  paidMinutes: number | null;
  consumedMinutes: number;
  /** Held but not verified yet, so not counted as used. */
  waitingMinutes: number;
  /** Bought time not yet used by a verified class. Negative when more has been used than was paid for. */
  remainingMinutes: number | null;
  runOut: RunOut;
  state: PaymentState;
  nextInstallment: { sequence: number; amount: number; dueDate: string; overdue: boolean } | null;
  overdueAmount: number;
  payments: Array<{ id: string; businessId: string; amount: number; status: string; receivedAt: string; refundedAmount: number }>;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);

const dayNumber = (iso: string) => Math.round(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000);
const addDaysIso = (iso: string, n: number) => new Date((dayNumber(iso) + n) * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);

/** The hourly rate in a quotation: its monthly price (the offer when there is one) over the monthly hours it lists. */
export function rateFromQuotation(q: { normalMonthlyTotal: unknown; offerMonthlyTotal?: unknown; lineItems: Array<{ monthlyHours: unknown }> } | null | undefined): { rate: number; source: 'OFFER' | 'NORMAL' } | null {
  if (!q) return null;
  const hours = q.lineItems.reduce((sum, l) => sum + num(l.monthlyHours), 0);
  const offer = q.offerMonthlyTotal === null || q.offerMonthlyTotal === undefined ? 0 : num(q.offerMonthlyTotal);
  const amount = offer > 0 ? offer : num(q.normalMonthlyTotal);
  if (hours <= 0 || amount <= 0) return null;
  return { rate: round2(amount / hours), source: offer > 0 ? 'OFFER' : 'NORMAL' };
}

/** Where the bought class time runs out, walking the classes in date order. */
export function runOutOf(remainingAfterWaiting: number, expected: PaymentFacts['expected'], today: string, horizonEnd: string): RunOut {
  const scheduled = expected.filter((e) => e.kind === 'SCHEDULED').sort((a, b) => a.date.localeCompare(b.date));
  let left = remainingAfterWaiting;
  if (left < 0) return { kind: 'OVERDRAWN', minutesOver: -left };
  if (left === 0) return { kind: 'EXHAUSTED' };
  let covered = 0;
  for (const c of scheduled) {
    if (left - c.minutes <= 0) return { kind: 'ENDS', date: c.date, daysLeft: Math.max(0, daysBetween(today, c.date)), classesCovered: covered + 1, partial: left - c.minutes < 0 };
    left -= c.minutes;
    covered += 1;
  }
  // Paid time outlasts every class that is scheduled. Estimate the end from the weekly pace, and say it is an estimate.
  const horizonDays = Math.max(7, daysBetween(today, horizonEnd));
  const scheduledMinutes = scheduled.reduce((sum, c) => sum + c.minutes, 0);
  const perDay = scheduledMinutes / horizonDays;
  const estimatedEnd = perDay > 0 ? addDaysIso(horizonEnd, Math.ceil(left / perDay)) : null;
  return { kind: 'BEYOND', coveredUntil: horizonEnd, classesCovered: covered, estimatedEnd };
}

/**
 * A payment verified in the Finance module (a collection) in the same shape as a payment, so the card counts it.
 * A reversed collection counts for nothing. A refund counts once Finance has actually paid it out (its expense
 * has been paid), and never for more than was approved.
 */
export function collectionAsPayment(c: {
  id: string;
  businessId: string;
  amount: unknown;
  status: string;
  collectedAt: Date;
  refunds: Array<{ status: string; amount: unknown; expense: { amountPaid: unknown } | null }>;
}): PaymentFacts['invoices'][number]['payments'][number] {
  return {
    id: c.id,
    businessId: c.businessId,
    amount: num(c.amount),
    status: c.status === 'POSTED' ? 'SUCCESS' : 'REVERSED',
    receivedAt: c.collectedAt.toISOString().slice(0, 10),
    refundedAmount: c.refunds
      // A refund whose expense is not paid yet has not given any money back.
      .filter((r) => r.status === 'APPROVED' && r.expense)
      .reduce((sum, r) => sum + Math.min(num(r.amount), num(r.expense?.amountPaid)), 0),
  };
}

export function summarizePayment(f: PaymentFacts): PaymentSummary {
  const live = f.invoices.filter((i) => ['ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERPAID'].includes(i.status));
  const payments = live.flatMap((i) => i.payments);
  const received = payments.filter((p) => p.status === 'SUCCESS');
  const gross = received.reduce((sum, p) => sum + num(p.amount), 0);
  const refunded = received.reduce((sum, p) => sum + num(p.refundedAmount), 0);
  const paid = round2(Math.max(0, gross - refunded));
  const billed = round2(live.reduce((sum, i) => sum + num(i.total), 0));
  const registrationFee = round2(live.reduce((sum, i) => sum + num(i.registrationFee), 0));
  const tuitionPaid = round2(Math.max(0, paid - registrationFee));

  const hasRate = f.hourlyRate !== null && f.hourlyRate > 0;
  const paidMinutes = hasRate ? Math.round((tuitionPaid / (f.hourlyRate as number)) * 60) : null;
  const waitingMinutes = f.expected.filter((e) => e.kind === 'WAITING').reduce((sum, e) => sum + e.minutes, 0);
  const remainingMinutes = paidMinutes === null ? null : paidMinutes - f.consumedMinutes;
  const runOut: RunOut = remainingMinutes === null || paid <= 0 ? { kind: 'UNKNOWN' } : runOutOf(remainingMinutes - waitingMinutes, f.expected, f.today, f.horizonEnd);

  const averageClass = (() => {
    const s = f.expected.filter((e) => e.kind === 'SCHEDULED');
    return s.length ? s.reduce((sum, e) => sum + e.minutes, 0) / s.length : 60;
  })();
  let state: PaymentState = 'OK';
  if (runOut.kind === 'UNKNOWN') state = 'UNKNOWN';
  else if (runOut.kind === 'OVERDRAWN') state = 'OVERDRAWN';
  else if (runOut.kind === 'EXHAUSTED') state = 'EXHAUSTED';
  else if (runOut.kind === 'ENDS' && (runOut.daysLeft <= LOW_DAYS || (remainingMinutes ?? 0) - waitingMinutes <= averageClass * LOW_CLASSES)) state = 'LOW';

  const owing = live.flatMap((i) => i.installments).filter((x) => x.status !== 'PAID' && num(x.amount) - num(x.amountPaid) > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const next = owing[0];
  const overdueAmount = round2(owing.filter((x) => x.dueDate < f.today).reduce((sum, x) => sum + (num(x.amount) - num(x.amountPaid)), 0));

  return {
    currency: f.currency,
    billed,
    paid,
    refunded: round2(refunded),
    outstanding: round2(Math.max(0, billed - paid)),
    registrationFee,
    tuitionPaid,
    hourlyRate: hasRate ? (f.hourlyRate as number) : null,
    rateSource: hasRate ? f.rateSource : null,
    paidMinutes,
    consumedMinutes: f.consumedMinutes,
    waitingMinutes,
    remainingMinutes,
    runOut,
    state,
    nextInstallment: next ? { sequence: next.sequence, amount: round2(num(next.amount) - num(next.amountPaid)), dueDate: next.dueDate, overdue: next.dueDate < f.today } : null,
    overdueAmount,
    payments: payments.map((p) => ({ id: p.id, businessId: p.businessId, amount: num(p.amount), status: p.status, receivedAt: p.receivedAt, refundedAmount: num(p.refundedAmount) })).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).slice(0, 12),
  };
}

/** The monthly tuition a quotation sets, as Mentors bill it from the second payment on. No registration fee: Sales collects that once. */
export interface QuotationPrice {
  quotationNumber: string;
  sentToFinanceAt: string | null;
  currency: string;
  normalMonthly: number;
  /** The monthly price after offers, or null when the quotation has none. */
  offerMonthly: number | null;
  lines: Array<{ subjectName: string; monthlyHours: number; normalRate: number; offerRate: number | null; normalMonthly: number; offerMonthly: number | null }>;
}

type NumberLike = unknown;
export function quotationPrice(q: {
  quotationNumber: string;
  sentToFinanceAt?: Date | null;
  currency: string;
  normalMonthlyTotal: NumberLike;
  offerMonthlyTotal?: NumberLike;
  lineItems: Array<{ subjectName: string; monthlyHours: NumberLike; originalHourlyRate: NumberLike; appliedOfferHourlyRate?: NumberLike; normalMonthlyAmount: NumberLike; offerMonthlyAmount?: NumberLike }>;
} | null | undefined): QuotationPrice | null {
  if (!q) return null;
  const opt = (v: NumberLike) => (v === null || v === undefined ? null : round2(num(v)));
  return {
    quotationNumber: q.quotationNumber,
    sentToFinanceAt: q.sentToFinanceAt ? q.sentToFinanceAt.toISOString() : null,
    currency: q.currency,
    normalMonthly: round2(num(q.normalMonthlyTotal)),
    offerMonthly: opt(q.offerMonthlyTotal),
    lines: q.lineItems.map((l) => ({
      subjectName: l.subjectName,
      monthlyHours: round2(num(l.monthlyHours)),
      normalRate: round2(num(l.originalHourlyRate)),
      offerRate: opt(l.appliedOfferHourlyRate),
      normalMonthly: round2(num(l.normalMonthlyAmount)),
      offerMonthly: opt(l.offerMonthlyAmount),
    })),
  };
}
