import { matchesSearch, notBilledTotals, receivableTab } from './receivables';

describe('receivables', () => {
  it('has two lists, and old links still open the right one', () => {
    expect([undefined, 'BILLED', 'PART_PAID', 'anything'].map(receivableTab)).toEqual(['BILLED', 'BILLED', 'BILLED', 'BILLED']);
    expect(['NOT_BILLED', 'UNBILLED', 'NO_BILL'].map(receivableTab)).toEqual(['NOT_BILLED', 'NOT_BILLED', 'NOT_BILLED']);
  });

  it('finds a student by any words', () => {
    const row = { student: { id: '1', businessId: 'STU-1', name: 'Sara Nair' }, parentName: 'Anil Nair', salesOwner: 'Ravi', mentor: null };
    expect([undefined, '', 'sara anil', 'stu-1', 'ravi'].every((q) => matchesSearch(row, q))).toBe(true);
    expect(matchesSearch(row, 'sara ravi omar')).toBe(false);
  });

  it('adds up hours, and keeps currencies apart', () => {
    const est = (amount: string, currency: 'AED' | 'INR') => ({ amount, currency, source: 'BILL' as const });
    expect(notBilledTotals([{ hours: '1.33', estimate: est('10.50', 'AED') }, { hours: '2.00', estimate: est('5.00', 'AED') }, { hours: '1.00', estimate: est('700.00', 'INR') }, { hours: '1.00', estimate: null }])).toEqual({
      hours: 5.33,
      estimates: [{ currency: 'AED', amount: 15.5 }, { currency: 'INR', amount: 700 }],
    });
  });
});
