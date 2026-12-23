import { leftToSend, type Submission } from './money-in';

const sub = (amountReceived: string, verification: Submission['verification']) => ({ amountReceived, verification }) as Submission;

describe('leftToSend', () => {
  it('is what is owed when nothing is waiting', () => {
    expect(leftToSend({ outstanding: '285.00', submissions: [] })).toBe('285.00');
  });

  it('is zero once a payment for the whole bill is waiting', () => {
    expect(leftToSend({ outstanding: '285.00', submissions: [sub('285.00', 'PENDING_VERIFICATION')] })).toBe('0.00');
  });

  it('counts only waiting payments, not returned, rejected or verified ones', () => {
    const submissions = [sub('60.10', 'PENDING_VERIFICATION'), sub('50', 'RETURNED'), sub('50', 'REJECTED'), sub('50', 'VERIFIED')];
    expect(leftToSend({ outstanding: '117.00', submissions })).toBe('56.90');
  });

  it('never goes below zero', () => {
    expect(leftToSend({ outstanding: '100.00', submissions: [sub('285.00', 'PENDING_VERIFICATION')] })).toBe('0.00');
  });
});
