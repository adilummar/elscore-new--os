import { Prisma } from '@prisma/client';

import { bankReferenceKey, looksLikeSamePayment } from './duplicate.util';

const D = (v: string) => new Prisma.Decimal(v);
const payment = (over = {}) => ({ amountReceived: D('400'), extraReceived: null, transactionReference: null, evidenceUrl: null, ...over });

describe('duplicate checks', () => {
  it('compares bank references without spaces, dashes and capitals', () => {
    expect(bankReferenceKey(' TX-12 34 ')).toBe('tx1234');
    expect(bankReferenceKey('tx1234')).toBe('tx1234');
  });

  it('does not treat words without a number as a bank reference', () => {
    expect(bankReferenceKey('Cash')).toBeNull();
    expect(bankReferenceKey('')).toBeNull();
    expect(bankReferenceKey(undefined)).toBeNull();
  });

  it('matches payments by amount including the extra, by reference, or by proof', () => {
    expect(looksLikeSamePayment(payment(), payment({ amountReceived: D('350'), extraReceived: D('50') }))).toBe(true);
    expect(looksLikeSamePayment(payment({ transactionReference: 'A-1' }), payment({ amountReceived: D('1'), transactionReference: 'a1' }))).toBe(true);
    expect(looksLikeSamePayment(payment({ evidenceUrl: 'u' }), payment({ amountReceived: D('1'), evidenceUrl: 'u' }))).toBe(true);
    expect(looksLikeSamePayment(payment(), payment({ amountReceived: D('1') }))).toBe(false);
    expect(looksLikeSamePayment(payment({ transactionReference: 'cash' }), payment({ amountReceived: D('1'), transactionReference: 'cash' }))).toBe(false);
  });
});
