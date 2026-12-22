import { Prisma, TutorLineIssue } from '@prisma/client';

import { ClassFacts, classHours, eligibilityOf, lineAmount, lineIssue, monthRange } from './tutor-payments.util';

const d = (v: string) => new Prisma.Decimal(v);
const at = (iso: string) => new Date(iso);

const base: ClassFacts = {
  scheduledStart: at('2026-11-10T10:00:00Z'),
  scheduledEnd: at('2026-11-10T11:00:00Z'),
  actualStart: null,
  actualEnd: null,
  workedMinutes: 60,
  submittedAt: at('2026-11-10T12:00:00Z'),
  cancellation: 'NOT_CANCELLED',
  appliedRate: d('50'),
};

describe('monthRange', () => {
  it('uses the academy business calendar (UTC+5:30)', () => {
    const r = monthRange('2026-11');
    expect(r.start.toISOString()).toBe('2026-10-31T18:30:00.000Z');
    expect(r.end.toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(monthRange('2026-12').end.toISOString()).toBe('2026-12-31T18:30:00.000Z');
  });
});

describe('classHours', () => {
  it('prefers worked minutes, then real times, then the schedule', () => {
    expect(classHours({ ...base, workedMinutes: 90 }).toFixed(2)).toBe('1.50');
    expect(classHours({ ...base, workedMinutes: null, actualStart: at('2026-11-10T10:00:00Z'), actualEnd: at('2026-11-10T10:45:00Z') }).toFixed(2)).toBe('0.75');
    expect(classHours({ ...base, workedMinutes: null }).toFixed(2)).toBe('1.00');
  });
});

describe('lineIssue', () => {
  it('is eligible when updated in time with a rate', () => {
    expect(lineIssue(base)).toBe('NONE');
  });

  it('allows exactly 12 hours and rejects anything later', () => {
    expect(lineIssue({ ...base, submittedAt: at('2026-11-10T23:00:00Z') })).toBe('NONE'); // 12h after 11:00
    expect(lineIssue({ ...base, submittedAt: at('2026-11-10T23:00:01Z') })).toBe('LATE_UPDATE');
    expect(lineIssue({ ...base, submittedAt: null })).toBe('LATE_UPDATE');
  });

  it('flags cancelled sessions and missing rates', () => {
    expect(lineIssue({ ...base, cancellation: 'TUTOR_NO_SHOW' })).toBe('CANCELLED_SESSION');
    expect(lineIssue({ ...base, appliedRate: null })).toBe('NO_RATE');
    expect(lineIssue({ ...base, appliedRate: d('0') })).toBe('NO_RATE');
  });
});

describe('lineAmount', () => {
  it('pays only eligible lines, rounded to 2 decimals', () => {
    expect(lineAmount(d('1.5'), d('50'), 'NONE').toFixed(2)).toBe('75.00');
    expect(lineAmount(d('0.33'), d('50'), 'NONE').toFixed(2)).toBe('16.50');
    expect(lineAmount(d('1'), d('50'), 'LATE_UPDATE').toFixed(2)).toBe('0.00');
    expect(lineAmount(d('1'), null, 'NONE').toFixed(2)).toBe('0.00');
  });
});

describe('eligibilityOf (client document Module 7: Eligible, Not Eligible, Under Review)', () => {
  it('holds a class with no rate as Under Review; late or cancelled classes are Not Eligible', () => {
    expect(eligibilityOf(TutorLineIssue.NONE)).toBe('ELIGIBLE');
    expect(eligibilityOf(TutorLineIssue.NO_RATE)).toBe('UNDER_REVIEW');
    expect(eligibilityOf(TutorLineIssue.LATE_UPDATE)).toBe('NOT_ELIGIBLE');
    expect(eligibilityOf(TutorLineIssue.CANCELLED_SESSION)).toBe('NOT_ELIGIBLE');
  });
});
