import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { PaidBalance } from './paid-balance-view';
import { PaymentData, headline, money, segmentsOf } from './payment-view';
import { PaymentTab } from './students/[id]/PaymentTab';

const balance: PaidBalance = { state: 'OK', unknownReason: null, paidClasses: 25, usedClasses: 10, leftClasses: 15, waitingClasses: 2, extraClasses: 0, extraAllowed: 3, fewLeft: false, monthShort: false, stoppedSince: null, stopEnabled: true };
const base: PaymentData = {
  currency: 'AED', billed: 3500, paid: 3000, refunded: 0, outstanding: 500, registrationFee: 500, tuitionPaid: 2500, hourlyRate: 100, rateSource: 'OFFER',
  paidMinutes: 1500, consumedMinutes: 600, waitingMinutes: 120, remainingMinutes: 900,
  runOut: { kind: 'ENDS', date: '2027-03-02', daysLeft: 85, classesCovered: 13, partial: false }, balance,
  nextInstallment: { sequence: 2, amount: 500, dueDate: '2026-12-15', overdue: false }, overdueAmount: 0,
  payments: [{ id: 'p2', businessId: 'PAY-2', amount: 1000, status: 'SUCCESS', receivedAt: '2026-12-01', refundedAmount: 0 }, { id: 'p3', businessId: 'PAY-3', amount: 700, status: 'REVERSED', receivedAt: '2026-12-02', refundedAmount: 0 }],
  asOf: '2026-12-07', horizonEnd: '2027-06-05',
};
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').trim();
const render = (d: PaymentData) => renderToStaticMarkup(React.createElement(PaymentTab, { data: d }));

describe('the words at the top say when the paid time finishes', () => {
  it('names the date, how far away it is and how many classes it covers', () => {
    expect(headline(base)).toBe('The paid time finishes on 2 Mar 2027, with that class. That is in 85 days, after 13 more classes.');
  });
  it('says partway through when the last class is only partly covered', () => {
    expect(headline({ ...base, runOut: { kind: 'ENDS', date: '2027-03-02', daysLeft: 1, classesCovered: 1, partial: true } })).toContain('partway through that class');
    expect(headline({ ...base, runOut: { kind: 'ENDS', date: '2027-03-02', daysLeft: 1, classesCovered: 1, partial: true } })).toContain('tomorrow');
  });
  it('gives an estimate, not a promise, when the paid time outlasts the timetable', () => {
    expect(headline({ ...base, runOut: { kind: 'BEYOND', coveredUntil: '2027-06-05', classesCovered: 30, estimatedEnd: '2027-08-01' } })).toContain('about 1 Aug 2027');
  });
  it('says used up, over, or unknown in plain words', () => {
    expect(headline({ ...base, runOut: { kind: 'EXHAUSTED' } })).toContain('All the paid class time has been used');
    expect(headline({ ...base, runOut: { kind: 'OVERDRAWN', minutesOver: 90 } })).toContain('1 h 30 min more have been taken than were paid for');
    expect(headline({ ...base, paid: 0, runOut: { kind: 'UNKNOWN' } })).toBe('No payment is recorded for this student yet.');
    expect(headline({ ...base, runOut: { kind: 'UNKNOWN' } })).toContain('no price per hour on record');
  });
});

describe('the figures and the bar', () => {
  it('formats money with its currency, whole when whole', () => {
    expect(money(3000, 'AED')).toBe('AED 3,000');
    expect(money(1234.5, 'AED')).toBe('AED 1,234.50');
  });
  it('splits the paid time into used, waiting and left, which add up to the whole', () => {
    const s = segmentsOf(base);
    expect(s.map((x) => [x.key, x.minutes])).toEqual([['used', 600], ['waiting', 120], ['left', 780]]);
    expect(Math.round(s.reduce((n, x) => n + x.percent, 0))).toBe(100);
  });
  it('fills the bar with used time when more was used than was paid for', () => {
    const s = segmentsOf({ ...base, paidMinutes: 600, consumedMinutes: 750, waitingMinutes: 0, remainingMinutes: -150 });
    expect(s.map((x) => x.key)).toEqual(['used']);
    expect(s[0].percent).toBe(100);
  });
  it('shows no bar while there is no rate', () => {
    expect(segmentsOf({ ...base, paidMinutes: null })).toEqual([]);
  });
});

describe('the Payment tab', () => {
  const t = text(render(base));
  it('shows paid, class time paid for, used and left, with the price per hour', () => {
    for (const w of ['Paid', 'AED 3,000', 'of AED 3,500 billed', 'AED 500 still to pay', 'Class time paid for', '25 h', 'AED 100 an hour', 'after AED 500 registration fee', 'Class time used', '10 h', '2 h more waiting for verification', 'Class time left', '15 h']) expect(t).toContain(w);
  });
  it('says what is due next, and marks a reversed payment as not counted', () => {
    expect(t).toContain('Next payment: AED 500 due 15 Dec 2026.');
    expect(t).toContain('Reversed, not counted');
  });
  it('explains the rules, and says nothing here changes a payment', () => {
    expect(t).toContain('How this is worked out');
    expect(t).toContain('Nothing here changes a payment.');
  });
  it('marks an overdrawn student in words as well as colour', () => {
    const out = text(render({ ...base, balance: { ...balance, state: 'PENDING', usedClasses: 25, leftClasses: 0, extraClasses: 1 }, remainingMinutes: -90, runOut: { kind: 'OVERDRAWN', minutesOver: 90 } }));
    expect(out).toContain('Payment pending');
    expect(out).toContain('1 h 30 min over');
  });
  it('asks for a quotation when there is money but no price per hour', () => {
    const out = text(render({ ...base, hourlyRate: null, rateSource: null, paidMinutes: null, remainingMinutes: null, runOut: { kind: 'UNKNOWN' }, balance: { ...balance, state: 'UNKNOWN', unknownReason: 'NO_PRICE' } }));
    expect(out).toContain('Generate the student');
    expect(out).toContain('n/a');
  });
});
