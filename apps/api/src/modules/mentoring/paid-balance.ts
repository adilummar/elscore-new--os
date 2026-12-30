/**
 * The paid class balance: how many classes the parent has paid for, how many are used, how many are left, and what happens when they run
 * out. Pure rules over the same minutes the Payment tab shows (student-payment.ts), with no database access.
 *
 * The rules, as the owner set them:
 *  - Payment is a prepaid balance. Every class the Mentor verified takes its time off it, oldest class first.
 *  - The balance is low when 3 or fewer paid classes are left, and from the 16th when what is left will not cover the rest of the month.
 *  - When the paid classes are used up, 3 extra classes may still be held. After those, classes stop until the parent pays.
 *  - Extra classes already held come off the next payment first. That follows from taking every class off one running total.
 *
 * A payment buys time, not a number of classes, so a class counts as paid when at least half of it is covered. Without that, a rounding
 * difference of a minute would turn into a whole extra class.
 */

import { UNPAID_START_MINUTES, UnpaidStart, hoursText } from './unpaid-start';

export const LOW_CLASSES = 3;
export const EXTRA_CLASSES = 3;
/** From this day of the month the rest of the month is checked against what is left. */
export const MONTH_CHECK_DAY = 16;
const DEFAULT_CLASS_MINUTES = 60;

export type BalanceState = 'UNKNOWN' | 'OK' | 'LOW' | 'PENDING' | 'STOPPED';

export interface PaidBalance {
  /** Set only while a student enrolled before any payment still has none: a limit in hours replaces the class balance. */
  unpaidStart: UnpaidStart | null;
  /** STOPPED means the extra classes are used up. Whether classes really are stopped also depends on the setting (see `stoppedSince`). */
  state: BalanceState;
  /** Why there is no balance: no tuition payment on record, or no quotation to take a price per hour from. */
  unknownReason: 'NO_PAYMENT' | 'NO_PRICE' | null;
  /** used + left. */
  paidClasses: number;
  /** Verified classes covered by the payment. */
  usedClasses: number;
  leftClasses: number;
  /** Classes held but not verified yet. They are not used until the Mentor verifies them. */
  waitingClasses: number;
  /** Verified classes held after the paid ones ran out. */
  extraClasses: number;
  extraAllowed: number;
  /** Why the balance is low. Both can be true. */
  fewLeft: boolean;
  monthShort: boolean;
}

export interface BalanceFacts {
  /** Class time held so far, for a student enrolled before payment whose payment is still missing. Absent for everyone else. */
  unpaidStartMinutes?: number;
  /** YYYY-MM-DD, the school day it is today. */
  today: string;
  tuitionPaid: number;
  /** Class time bought, in minutes. Null while there is no price per hour. */
  paidMinutes: number | null;
  /** Classes the Mentor verified. */
  verified: ReadonlyArray<{ date: string; minutes: number }>;
  expected: ReadonlyArray<{ date: string; minutes: number; kind: 'WAITING' | 'SCHEDULED' }>;
}

const sum = (list: ReadonlyArray<{ minutes: number }>) => list.reduce((n, c) => n + c.minutes, 0);

export function paidBalance(f: BalanceFacts): PaidBalance {
  const waiting = f.expected.filter((e) => e.kind === 'WAITING');
  const scheduled = f.expected.filter((e) => e.kind === 'SCHEDULED');
  const empty = { unpaidStart: null, paidClasses: 0, usedClasses: 0, leftClasses: 0, waitingClasses: waiting.length, extraClasses: 0, extraAllowed: EXTRA_CLASSES, fewLeft: false, monthShort: false };
  // Enrolled before payment: PENDING while the 3 hours last, STOPPED once they are used. The class that crosses them may finish.
  if (f.unpaidStartMinutes !== undefined) {
    const unpaidStart = { usedMinutes: f.unpaidStartMinutes, limitMinutes: UNPAID_START_MINUTES };
    return { state: unpaidStart.usedMinutes >= UNPAID_START_MINUTES ? 'STOPPED' : 'PENDING', unknownReason: null, ...empty, unpaidStart };
  }
  // No balance is guessed: without a payment or a price there is nothing to count, so nothing is ever stopped on it either.
  if (f.tuitionPaid <= 0) return { state: 'UNKNOWN', unknownReason: 'NO_PAYMENT', ...empty };
  if (f.paidMinutes === null) return { state: 'UNKNOWN', unknownReason: 'NO_PRICE', ...empty };

  const taken = f.verified.filter((c) => c.minutes > 0).sort((a, b) => a.date.localeCompare(b.date));
  const typical = scheduled.length > 0 ? scheduled : taken;
  const classMinutes = (typical.length > 0 && sum(typical) / typical.length) || DEFAULT_CLASS_MINUTES;

  let left = f.paidMinutes;
  let usedClasses = 0;
  let extraClasses = 0;
  for (const c of taken) {
    if (extraClasses === 0 && left >= c.minutes / 2) usedClasses += 1;
    else extraClasses += 1;
    left -= c.minutes;
  }
  const leftClasses = extraClasses > 0 ? 0 : Math.max(0, Math.floor(left / classMinutes + 0.5));

  // Classes that were held and only wait for the Mentor will come off the balance, so the warning counts them already.
  const afterWaiting = left - sum(waiting);
  const monthEnd = `${f.today.slice(0, 8)}31`;
  const restOfMonth = sum(scheduled.filter((c) => c.date >= f.today && c.date <= monthEnd));
  const fewLeft = Math.floor(afterWaiting / classMinutes + 0.5) <= LOW_CLASSES;
  const monthShort = Number(f.today.slice(8, 10)) >= MONTH_CHECK_DAY && restOfMonth - afterWaiting >= classMinutes / 2;

  const state: BalanceState = extraClasses >= EXTRA_CLASSES ? 'STOPPED' : leftClasses === 0 ? 'PENDING' : fewLeft || monthShort ? 'LOW' : 'OK';
  return { state, unpaidStart: null, unknownReason: null, paidClasses: usedClasses + leftClasses, usedClasses, leftClasses, waitingClasses: waiting.length, extraClasses, extraAllowed: EXTRA_CLASSES, fewLeft, monthShort };
}

const classes = (n: number) => `${n} ${n === 1 ? 'class' : 'classes'}`;

/**
 * The messages a Mentor is sent about a balance, with what makes each one new. A message is sent once for one amount of paid time, so
 * it comes again only after another payment; the mid-month one is sent once a month.
 */
export function balanceAlerts(b: PaidBalance, studentName: string, paidMinutes: number | null, today: string, stops: boolean): Array<{ type: 'MENTORING_PAYMENT_LOW' | 'MENTORING_PAYMENT_PENDING'; key: string; message: string }> {
  const payment = paidMinutes ?? 0;
  if (b.unpaidStart) {
    return b.state === 'STOPPED'
      ? [{ type: 'MENTORING_PAYMENT_PENDING', key: 'unpaid-start:stopped', message: `Classes for ${studentName} are paused: payment pending. The ${hoursText(b.unpaidStart.limitMinutes)} of classes before the first payment are used. They start again when Finance verifies a payment.` }]
      : [{ type: 'MENTORING_PAYMENT_PENDING', key: 'unpaid-start:open', message: `${studentName} is enrolled before payment. ${hoursText(b.unpaidStart.limitMinutes)} of classes are allowed, then classes pause until Finance verifies a payment.` }];
  }
  if (b.state === 'STOPPED') return [{ type: 'MENTORING_PAYMENT_PENDING', key: `stopped:${payment}`, message: `Payment pending for ${studentName}. All paid classes and the ${EXTRA_CLASSES} extra classes are used. Ask the parent to pay before the next class.` }];
  if (b.state === 'PENDING') return [{ type: 'MENTORING_PAYMENT_PENDING', key: `pending:${payment}`, message: `Payment pending for ${studentName}. All ${b.paidClasses} paid classes are used. ${EXTRA_CLASSES} extra classes are allowed${stops ? ', then classes stop until the parent pays' : '. Ask the parent to pay now'}.` }];
  if (b.state !== 'LOW') return [];
  const out: ReturnType<typeof balanceAlerts> = [];
  if (b.fewLeft) out.push({ type: 'MENTORING_PAYMENT_LOW', key: `low:${payment}`, message: `Payment low for ${studentName}. ${classes(b.leftClasses)} left of ${b.paidClasses} paid${b.waitingClasses > 0 ? `, and ${b.waitingClasses} more to verify` : ''}. Ask the parent for the next payment.` });
  if (b.monthShort) out.push({ type: 'MENTORING_PAYMENT_LOW', key: `month:${today.slice(0, 7)}`, message: `Payment low for ${studentName}. The ${classes(b.leftClasses)} left will not cover the rest of this month. Ask the parent for the next payment.` });
  return out;
}
