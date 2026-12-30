/** The paid class balance in words. The API (paid-balance.ts) owns the rules; this only says what it found. */
import { dateText } from './student-hub-view';
import type { ChipTone } from './mentoring-ui';
import { unpaidStartText, type UnpaidStart } from '@/lib/leads/unpaid-start';

export interface PaidBalance {
  /** Set while a student enrolled before any payment still has none: 3 hours of classes instead of a class balance. */
  unpaidStart?: UnpaidStart | null;
  state: 'UNKNOWN' | 'OK' | 'LOW' | 'PENDING' | 'STOPPED';
  unknownReason: 'NO_PAYMENT' | 'NO_PRICE' | null;
  paidClasses: number;
  usedClasses: number;
  leftClasses: number;
  waitingClasses: number;
  extraClasses: number;
  extraAllowed: number;
  fewLeft: boolean;
  monthShort: boolean;
  /** Since when classes are stopped, or null while they are not. */
  stoppedSince: string | null;
  /** Whether classes really stop after the extra ones. The Mentoring Head switches this on the Payments page. */
  stopEnabled: boolean;
}

export interface BalanceRow extends PaidBalance { activationId: string; studentName: string; studentCode: string | null; mentorName: string | null }
export interface BalanceList { rows: BalanceRow[]; stopEnabled: boolean; canConfigure: boolean; checked: number }

const classes = (n: number) => `${n} ${n === 1 ? 'class' : 'classes'}`;

export function balanceStatus(b: PaidBalance): { label: string; tone: ChipTone } {
  if (b.unpaidStart) return { label: b.stoppedSince ? 'Classes paused' : 'Payment pending', tone: b.state === 'STOPPED' ? 'danger' : 'warning' };
  if (b.stoppedSince) return { label: 'Classes stopped', tone: 'danger' };
  switch (b.state) {
    case 'STOPPED':
    case 'PENDING': return { label: 'Payment pending', tone: 'danger' };
    case 'LOW': return { label: 'Payment low', tone: 'warning' };
    case 'OK': return { label: 'Paid', tone: 'success' };
    default: return { label: 'No balance yet', tone: 'neutral' };
  }
}

/** "9 of 12 paid classes used, 3 left", or why there is no balance. */
export function balanceHeadline(b: PaidBalance): string {
  if (b.unpaidStart) return b.stoppedSince ? 'Payment pending' : 'Enrolled before payment'; // the chip beside it says "Classes paused"
  if (b.unknownReason === 'NO_PAYMENT') return 'No class payment recorded';
  if (b.unknownReason === 'NO_PRICE') return 'No quotation, so classes cannot be counted';
  if (b.leftClasses > 0) return `${b.usedClasses} of ${b.paidClasses} paid classes used, ${b.leftClasses} left`;
  if (b.extraClasses === 0) return `All ${b.paidClasses} paid classes used`;
  return `All ${b.paidClasses} paid classes used, and ${b.extraClasses} more ${b.extraClasses === 1 ? 'class' : 'classes'} without payment`;
}

/** What it means and what to do next. Null when there is nothing to do. */
export function balanceAdvice(b: PaidBalance): string | null {
  if (b.unpaidStart) return unpaidStartText(b.unpaidStart).detail.replace('Enrolled before payment. ', '');
  if (b.stoppedSince) return `Classes are stopped since ${dateText(b.stoppedSince.slice(0, 10))}. They start again within a few minutes of Finance confirming the payment.`;
  if (b.state === 'STOPPED') return `The ${b.extraAllowed} extra classes are used up. Ask the parent to pay before the next class.`;
  if (b.state === 'PENDING' && !b.stopEnabled) return b.extraClasses === 0 ? `${b.extraAllowed} extra classes are allowed. Ask the parent to pay now.` : `Extra class ${b.extraClasses} of ${b.extraAllowed} is used. Ask the parent to pay now.`;
  if (b.state === 'PENDING') return b.extraClasses === 0 ? `${b.extraAllowed} extra classes are allowed, then classes stop until the parent pays.` : `Extra class ${b.extraClasses} of ${b.extraAllowed} is used. Classes stop after ${b.extraAllowed}, until the parent pays.`;
  if (b.state === 'LOW') return b.monthShort ? 'Not enough for this month. Ask the parent for the next payment.' : 'Ask the parent for the next payment.';
  return null;
}

/** "2 more held classes are waiting to be verified", or null. */
export const waitingText = (b: PaidBalance): string | null => (b.waitingClasses > 0 ? `${b.waitingClasses} more held ${b.waitingClasses === 1 ? 'class is' : 'classes are'} waiting to be verified` : null);

/** One mark for each class: used, left, or held without payment. Above this many the marks are too small to count, so a bar is shown. */
export const MAX_MARKS = 40;
export function balanceMarks(b: PaidBalance): Array<'used' | 'left' | 'extra'> {
  const of = (n: number, kind: 'used' | 'left' | 'extra') => Array.from({ length: n }, () => kind);
  return [...of(b.usedClasses, 'used'), ...of(b.leftClasses, 'left'), ...of(b.extraClasses, 'extra')];
}
