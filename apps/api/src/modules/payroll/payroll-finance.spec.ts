import { Prisma, VerificationStatus } from '@prisma/client';

import { employeePayrollExpenseReference, financeExpenseStatus, monthBounds, monthsCovered, payableExpenseReference } from './payroll-finance';

const base = {
  id: 'e1',
  businessId: 'EXP-0009',
  verification: VerificationStatus.VERIFIED as VerificationStatus,
  amount: new Prisma.Decimal('300'),
  amountPaid: new Prisma.Decimal('0'),
  currency: 'AED' as const,
  cancelledAt: null as Date | null,
};

describe('financeExpenseStatus', () => {
  it.each([
    [{ verification: VerificationStatus.PENDING_VERIFICATION }, 'WAITING_FOR_FINANCE', 'UNPAID'],
    [{ verification: VerificationStatus.RETURNED }, 'SENT_BACK', 'UNPAID'],
    [{ verification: VerificationStatus.REJECTED }, 'REJECTED', 'UNPAID'],
    [{ cancelledAt: new Date() }, 'CANCELLED', 'UNPAID'],
    [{}, 'TO_PAY', 'UNPAID'],
    [{ amountPaid: new Prisma.Decimal('100') }, 'PARTIALLY_PAID', 'PARTIALLY_PAID'],
    [{ amountPaid: new Prisma.Decimal('300') }, 'PAID', 'PAID'],
  ])('%o -> %s', (patch, stage, paymentStatus) => {
    const r = financeExpenseStatus({ ...base, ...patch });
    expect(r.stage).toBe(stage);
    expect(r.paymentStatus).toBe(paymentStatus);
    expect(r.expenseNumber).toBe('EXP-0009');
  });

  it('builds a stable reference per run, tutor and currency', () => {
    expect(payableExpenseReference('r1', 't1', 'INR')).toBe('TUTORPAYABLE-r1-t1-INR');
  });
});

describe('months', () => {
  it('lists every month a run touches', () => {
    expect(monthsCovered('2026-11-01', '2026-11-30')).toEqual(['2026-11']);
    expect(monthsCovered('2026-11-15', '2027-01-10')).toEqual(['2026-11', '2026-12', '2027-01']);
  });
  it('gives the first and last day of a month', () => {
    expect(monthBounds('2028-02')).toEqual({ first: '2028-02-01', last: '2028-02-29' });
    expect(monthBounds('2026-12')).toEqual({ first: '2026-12-01', last: '2026-12-31' });
  });
  it('builds a stable reference per employee payroll run and employee', () => {
    expect(employeePayrollExpenseReference('r1', 'e1')).toBe('EMPPAYROLL-r1-e1');
  });
});
