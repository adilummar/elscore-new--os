import { HoursBalanceState, Prisma } from '@prisma/client';

import { summariseHours } from './student-accounts.service';

const d = (v: string) => new Prisma.Decimal(v);

describe('summariseHours', () => {
  it('is positive while hours remain', () => {
    const h = summariseHours(d('10'), d('6.5'), d('0'));
    expect(h.state).toBe(HoursBalanceState.POSITIVE);
    expect(h.remaining.toFixed(2)).toBe('3.50');
    expect(h.additionalBill).toBe('NOT_REQUIRED');
  });

  it('is zero exactly when everything bought is used', () => {
    const h = summariseHours(d('10'), d('10'), d('0'));
    expect(h.state).toBe(HoursBalanceState.ZERO);
    expect(h.additionalBill).toBe('NOT_REQUIRED');
  });

  it('is negative with a missing bill when hours exceed what was bought', () => {
    const h = summariseHours(d('10'), d('12.5'), d('0'));
    expect(h.state).toBe(HoursBalanceState.NEGATIVE);
    expect(h.remaining.toFixed(2)).toBe('-2.50');
    expect(h.uncovered.toFixed(2)).toBe('2.50');
    expect(h.additionalBill).toBe('BILL_MISSING');
  });

  it('treats excess hours covered by approved exceptions as an exception, and partial cover as still missing', () => {
    expect(summariseHours(d('10'), d('12'), d('2')).additionalBill).toBe('EXCEPTION_APPROVED');
    const partial = summariseHours(d('10'), d('12'), d('0.5'));
    expect(partial.additionalBill).toBe('BILL_MISSING');
    expect(partial.uncovered.toFixed(2)).toBe('1.50');
  });

  it('shows a created bill once an extra-hours bill covers the excess, and missing again if they go over again', () => {
    expect(summariseHours(d('12'), d('12'), d('0'), true).additionalBill).toBe('BILL_CREATED');
    expect(summariseHours(d('12'), d('9'), d('0'), true).additionalBill).toBe('BILL_CREATED');
    expect(summariseHours(d('12'), d('13'), d('0'), true).additionalBill).toBe('BILL_MISSING');
  });

  it('does not call a student with nothing bought and nothing taught a zero-hour student', () => {
    expect(summariseHours(d('0'), d('0'), d('0')).state).toBe(HoursBalanceState.POSITIVE);
    expect(summariseHours(d('0'), d('1'), d('0')).state).toBe(HoursBalanceState.NEGATIVE);
  });
});
