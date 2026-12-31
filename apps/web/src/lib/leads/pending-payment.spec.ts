import { pendingPayment } from './pending-payment';

const bill = (over = {}) => ({ outstanding: '170.00', dueDate: '2027-01-10T00:00:00.000Z', paymentSubmissions: [], collectionFollowUps: [], ...over });
const contact = (outcome: string, day: string) => [{ outcome, nextFollowUpDate: `${day}T00:00:00.000Z`, notes: 'After salary', createdAt: '2027-01-02T08:00:00Z' }];

describe('the pending part of a quotation payment', () => {
  it('is the amount owed less the money already with Finance', () => {
    expect(pendingPayment(bill(), '2027-01-02')).toMatchObject({ left: 170, withFinance: 0, step: 'PAY', date: '2027-01-10', when: 'later' });
    expect(pendingPayment(bill({ paymentSubmissions: [{ verification: 'PENDING_VERIFICATION', amountReceived: '70.10' }] }), '2027-01-02')).toMatchObject({ left: 99.9, withFinance: 70.1 });
    expect(pendingPayment(bill({ paymentSubmissions: [{ verification: 'PENDING_VERIFICATION', amountReceived: '170' }] }))).toBeNull();
    expect(pendingPayment(bill({ outstanding: 0 }))).toBeNull();
    expect(pendingPayment(undefined)).toBeNull();
  });

  it('says whether the day is today or passed', () => {
    expect(pendingPayment(bill(), '2027-01-10')!.when).toBe('today');
    expect(pendingPayment(bill(), '2027-01-11')!.when).toBe('late');
  });

  it('follows the day to call again only after a call nobody answered', () => {
    expect(pendingPayment(bill({ collectionFollowUps: contact('NO_ANSWER', '2027-01-12') }), '2027-01-11')).toMatchObject({ step: 'CALL', date: '2027-01-12', when: 'later', note: 'After salary' });
    expect(pendingPayment(bill({ collectionFollowUps: contact('PROMISED_TO_PAY', '2027-01-12') }), '2027-01-11')).toMatchObject({ step: 'PAY', date: '2027-01-10' });
  });
});
