import { Prisma } from '@prisma/client';

import { expensePaymentStatus, needsApproval } from './expense.util';

const d = (v: string) => new Prisma.Decimal(v);

describe('expensePaymentStatus', () => {
  const e = (amount: string, paid: string, cancelled = false) => ({ amount: d(amount), amountPaid: d(paid), cancelledAt: cancelled ? new Date() : null });

  it('follows what was actually paid', () => {
    expect(expensePaymentStatus(e('100', '0'))).toBe('UNPAID');
    expect(expensePaymentStatus(e('100', '40'))).toBe('PARTIALLY_PAID');
    expect(expensePaymentStatus(e('100', '100'))).toBe('PAID');
  });

  it('is cancelled whatever was paid', () => {
    expect(expensePaymentStatus(e('100', '0', true))).toBe('CANCELLED');
  });
});

describe('large expenses', () => {
  it('never wait for an extra approval: once verified they can be paid', () => {
    expect(needsApproval({ amount: d('10000'), currency: 'AED', approvedBy: null })).toBe(false);
    expect(needsApproval({ amount: d('5000000'), currency: 'INR', approvedBy: null })).toBe(false);
  });
});
