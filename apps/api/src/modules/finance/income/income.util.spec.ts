import { InvoiceStatus, Prisma } from '@prisma/client';

import { firstOfMonth, paymentStatusOf } from './income.util';

const d = (v: string) => new Prisma.Decimal(v);
const bill = (over: Partial<{ status: InvoiceStatus; total: string; amountPaid: string; dueDate: string | null }> = {}) => ({
  status: over.status ?? InvoiceStatus.ISSUED,
  total: d(over.total ?? '1000'),
  amountPaid: d(over.amountPaid ?? '0'),
  dueDate: over.dueDate === null ? null : new Date(over.dueDate ?? '2026-12-10'),
});
const TODAY = new Date('2026-12-01T12:00:00Z');

describe('paymentStatusOf', () => {
  it('is Unpaid, Partially Paid or Paid from verified amounts', () => {
    expect(paymentStatusOf(bill(), TODAY)).toBe('UNPAID');
    expect(paymentStatusOf(bill({ amountPaid: '400' }), TODAY)).toBe('PARTIALLY_PAID');
    expect(paymentStatusOf(bill({ amountPaid: '1000', status: InvoiceStatus.PAID }), TODAY)).toBe('PAID');
  });

  it('is Overdue once the due date has passed with money still owed, even if partly paid', () => {
    expect(paymentStatusOf(bill({ dueDate: '2026-11-30' }), TODAY)).toBe('OVERDUE');
    expect(paymentStatusOf(bill({ dueDate: '2026-11-30', amountPaid: '400' }), TODAY)).toBe('OVERDUE');
  });

  it('is not Overdue on the due date itself, or when fully paid, or without a due date', () => {
    expect(paymentStatusOf(bill({ dueDate: '2026-12-01' }), TODAY)).toBe('UNPAID');
    expect(paymentStatusOf(bill({ dueDate: '2026-11-01', amountPaid: '1000' }), TODAY)).toBe('PAID');
    expect(paymentStatusOf(bill({ dueDate: null }), TODAY)).toBe('UNPAID');
  });

  it('is Cancelled for cancelled bills whatever else is true', () => {
    expect(paymentStatusOf(bill({ status: InvoiceStatus.VOIDED, dueDate: '2026-01-01' }), TODAY)).toBe('CANCELLED');
  });
});

describe('firstOfMonth', () => {
  it('normalises a month or any date in it to the first day', () => {
    expect(firstOfMonth('2026-11').toISOString().slice(0, 10)).toBe('2026-11-01');
    expect(firstOfMonth('2026-11-27').toISOString().slice(0, 10)).toBe('2026-11-01');
  });
});
