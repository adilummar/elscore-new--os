import { Prisma } from '@prisma/client';

import { expenseApprovalLimit, expensePaymentStatus, needsApproval } from './expense.util';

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

describe('approval limit', () => {
  const OLD = { ...process.env };
  afterEach(() => {
    process.env = { ...OLD };
  });

  it('has a sensible default per currency and can be overridden per currency', () => {
    expect(expenseApprovalLimit('AED').toString()).toBe('10000');
    expect(expenseApprovalLimit('INR').toString()).toBe('200000');
    process.env.EXPENSE_APPROVAL_LIMIT_AED = '500';
    expect(expenseApprovalLimit('AED').toString()).toBe('500');
    expect(expenseApprovalLimit('INR').toString()).toBe('200000');
  });

  it('asks for approval at or above the limit until someone approves', () => {
    expect(needsApproval({ amount: d('9999.99'), currency: 'AED', approvedBy: null })).toBe(false);
    expect(needsApproval({ amount: d('10000'), currency: 'AED', approvedBy: null })).toBe(true);
    expect(needsApproval({ amount: d('10000'), currency: 'AED', approvedBy: 'someone' })).toBe(false);
    expect(needsApproval({ amount: d('60000'), currency: 'INR', approvedBy: null })).toBe(false);
  });
});
