import { Prisma } from '@prisma/client';

import { billHours, isOwnStudent } from './receivable-scope';

const d = (n: number) => new Prisma.Decimal(n);
const bill = (hours: number | null, total: number, paid: number) => ({ hoursPurchased: hours === null ? null : d(hours), total: d(total), amountPaid: d(paid) });

describe('hours on a bill', () => {
  it('billed 30, paid 10, pending 20', () => {
    expect(billHours(bill(30, 1500, 500), d(0))).toEqual({ billed: '30.00', paid: '10.00', pending: '20.00' });
  });
  it('takes the registration fee first, and gives part hours', () => {
    expect(billHours(bill(10, 600, 100), d(100))).toEqual({ billed: '10.00', paid: '0.00', pending: '10.00' });
    expect(billHours(bill(10, 600, 175), d(100))).toEqual({ billed: '10.00', paid: '1.50', pending: '8.50' });
  });
  it('makes up no hours when the bill has none', () => {
    expect(billHours(bill(null, 600, 100), d(0))).toBeNull();
    expect(billHours(bill(0, 600, 100), d(0))).toBeNull();
    expect(billHours(bill(5, 100, 0), d(100))).toBeNull();
  });
});

describe('own students', () => {
  const s = (owner: string | null, mentor: string | null, status = 'ACTIVATED') => ({ lead: { assignedToUserId: owner }, mentoringActivation: mentor ? { currentMentorUserId: mentor, status } : null });
  it('belong to the Sales person and the current Mentor', () => {
    expect(isOwnStudent('a', s('a', null))).toBe(true);
    expect(isOwnStudent('a', s('b', 'a'))).toBe(true);
    expect(isOwnStudent('a', s('b', 'a', 'CANCELLED'))).toBe(false);
    expect(isOwnStudent('a', s('b', null))).toBe(false);
  });
});
