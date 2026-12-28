import { accountFor, paidIntoValue } from '@/app/(app)/finance/components/PaidInto';

import type { PaymentAccount } from './money-in';

const a = (id: string, type: 'BANK' | 'CASH'): PaymentAccount => ({ id, name: id, type });
const accounts = [a('hdfc', 'BANK'), a('emirates', 'BANK'), a('office', 'CASH')];

describe('where the parent paid', () => {
  it('sends the chosen account with its own kind, and nothing until one is chosen', () => {
    expect(paidIntoValue({ accounts, simple: false, accountId: 'office', kind: 'BANK' })).toEqual({ receivedInto: 'CASH', accountId: 'office' });
    expect(paidIntoValue({ accounts, simple: false, accountId: '', kind: 'BANK' })).toBeNull();
    expect(paidIntoValue({ accounts: null, simple: false, accountId: '', kind: 'BANK' })).toBeNull();
  });

  it('falls back to bank or cash when no account can be listed', () => {
    expect(paidIntoValue({ accounts: [], simple: true, accountId: '', kind: 'BANK' })).toEqual({ receivedInto: 'BANK' });
    expect(paidIntoValue({ accounts: [], simple: true, accountId: '', kind: null })).toBeNull();
  });

  it('never guesses between two banks, keeps a fitting choice, and picks the only cash account', () => {
    expect(accountFor(accounts, 'BANK', '')).toBe('');
    expect(accountFor(accounts, 'BANK', 'hdfc')).toBe('hdfc');
    expect(accountFor(accounts, 'CASH', 'hdfc')).toBe('office');
    expect(accountFor(accounts, 'BANK', 'office')).toBe('');
  });
});
