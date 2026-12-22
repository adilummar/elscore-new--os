import { Prisma, SessionCancellationReason, TutorLineIssue } from '@prisma/client';

/** A tutor has this long after the class ends to update it; later than that the class is not payable. */
export const UPDATE_WINDOW_HOURS = 12;

/** Month boundaries follow the academy's business calendar (India, UTC+5:30), as in the pay-slab decisions. */
const BUSINESS_OFFSET_MINUTES = 330;

/** [start, end) of a "yyyy-mm" month on the business calendar, as UTC instants. */
export function monthRange(period: string): { start: Date; end: Date } {
  const [y, m] = period.split('-').map(Number);
  const offset = BUSINESS_OFFSET_MINUTES * 60_000;
  return {
    start: new Date(Date.UTC(y, m - 1, 1) - offset),
    end: new Date(Date.UTC(y, m, 1) - offset),
  };
}

export interface ClassFacts {
  scheduledStart: Date;
  scheduledEnd: Date;
  actualStart: Date | null;
  actualEnd: Date | null;
  workedMinutes: number | null;
  submittedAt: Date | null;
  cancellation: SessionCancellationReason;
  appliedRate: Prisma.Decimal | null;
}

/** Hours taught: worked minutes if recorded, else the real start and end, else the schedule. */
export function classHours(c: Pick<ClassFacts, 'scheduledStart' | 'scheduledEnd' | 'actualStart' | 'actualEnd' | 'workedMinutes'>): Prisma.Decimal {
  const minutes =
    c.workedMinutes ??
    (c.actualStart && c.actualEnd ? (c.actualEnd.getTime() - c.actualStart.getTime()) / 60_000 : (c.scheduledEnd.getTime() - c.scheduledStart.getTime()) / 60_000);
  return new Prisma.Decimal(Math.max(0, minutes) / 60).toDecimalPlaces(2);
}

/**
 * Whether a class earns the tutor money, and if not, why (docs, Tutor Payments, eligibility rule):
 *  - cancelled sessions are not payable here (flagged, not silently dropped)
 *  - a class the tutor did not update within 12 hours of it ending is not eligible, even though the
 *    student's hours were still deducted
 *  - a class with no rate on record needs Tutor HR to fix the rate before it can be paid
 */
export function lineIssue(c: ClassFacts): TutorLineIssue {
  if (c.cancellation !== SessionCancellationReason.NOT_CANCELLED) return TutorLineIssue.CANCELLED_SESSION;
  if (!c.submittedAt || c.submittedAt.getTime() > c.scheduledEnd.getTime() + UPDATE_WINDOW_HOURS * 3_600_000) return TutorLineIssue.LATE_UPDATE;
  if (!c.appliedRate || c.appliedRate.lte(0)) return TutorLineIssue.NO_RATE;
  return TutorLineIssue.NONE;
}

export function lineAmount(hours: Prisma.Decimal, rate: Prisma.Decimal | null, issue: TutorLineIssue): Prisma.Decimal {
  if (issue !== TutorLineIssue.NONE || !rate) return new Prisma.Decimal(0);
  return hours.mul(rate).toDecimalPlaces(2);
}

/**
 * The three eligibility states in the client document (Module 7): Eligible; Under Review, when only a fixable
 * exception holds the class (Tutor HR still has to set the rate); Not Eligible, when the rule rules it out for good
 * (late update, cancelled session).
 */
export const UNDER_REVIEW_ISSUES: TutorLineIssue[] = [TutorLineIssue.NO_RATE];
export const NOT_ELIGIBLE_ISSUES: TutorLineIssue[] = [TutorLineIssue.LATE_UPDATE, TutorLineIssue.CANCELLED_SESSION];
export function eligibilityOf(issue: TutorLineIssue): 'ELIGIBLE' | 'UNDER_REVIEW' | 'NOT_ELIGIBLE' {
  if (issue === TutorLineIssue.NONE) return 'ELIGIBLE';
  return UNDER_REVIEW_ISSUES.includes(issue) ? 'UNDER_REVIEW' : 'NOT_ELIGIBLE';
}

export const ISSUE_LABELS: Record<TutorLineIssue, string> = {
  NONE: 'Eligible',
  NO_RATE: 'No rate on record',
  LATE_UPDATE: 'Not updated within 12 hours',
  CANCELLED_SESSION: 'Session was cancelled',
};
