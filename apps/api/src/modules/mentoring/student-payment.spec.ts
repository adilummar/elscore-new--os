import { LOW_DAYS, PaymentFacts, collectionAsPayment, daysBetween, quotationPrice, rateFromQuotation, runOutOf, summarizePayment } from './student-payment';

const TODAY = '2026-12-07';
const cls = (date: string, minutes = 60, kind: 'WAITING' | 'SCHEDULED' = 'SCHEDULED') => ({ date, minutes, kind });
const weekly = (n: number, start = '2026-12-08') => Array.from({ length: n }, (_, i) => cls(new Date(Date.UTC(2026, 11, 8 + i * 7)).toISOString().slice(0, 10)));

const facts = (over: Partial<PaymentFacts> = {}): PaymentFacts => ({
  today: TODAY,
  currency: 'AED',
  invoices: [{
    id: 'i1', businessId: 'INV-1', status: 'PARTIALLY_PAID', total: 3500, registrationFee: 500,
    payments: [{ id: 'p1', businessId: 'PAY-1', amount: 2000, status: 'SUCCESS', receivedAt: '2026-11-01', refundedAmount: 0 }, { id: 'p2', businessId: 'PAY-2', amount: 1000, status: 'SUCCESS', receivedAt: '2026-12-01', refundedAmount: 0 }],
    installments: [{ sequence: 1, amount: 2000, amountPaid: 2000, dueDate: '2026-11-01', status: 'PAID' }, { sequence: 2, amount: 1500, amountPaid: 1000, dueDate: '2026-12-15', status: 'PARTIALLY_PAID' }],
  }],
  hourlyRate: 100,
  rateSource: 'OFFER',
  consumedMinutes: 600,
  expected: weekly(30),
  horizonEnd: '2027-06-30',
  ...over,
});

describe('the hourly rate comes from the quotation', () => {
  it('uses the offer price when there is one, and the normal price otherwise', () => {
    const lines = [{ monthlyHours: 8 }, { monthlyHours: 4 }];
    expect(rateFromQuotation({ normalMonthlyTotal: 1500, offerMonthlyTotal: 1200, lineItems: lines })).toEqual({ rate: 100, source: 'OFFER' });
    expect(rateFromQuotation({ normalMonthlyTotal: 1500, offerMonthlyTotal: null, lineItems: lines })).toEqual({ rate: 125, source: 'NORMAL' });
  });
  it('gives no rate, not a guess, when there are no hours or no price', () => {
    expect(rateFromQuotation(null)).toBeNull();
    expect(rateFromQuotation({ normalMonthlyTotal: 1500, lineItems: [] })).toBeNull();
    expect(rateFromQuotation({ normalMonthlyTotal: 0, lineItems: [{ monthlyHours: 8 }] })).toBeNull();
  });
});

describe('how much was paid and how much class time it buys', () => {
  const s = summarizePayment(facts());
  it('adds the successful payments, takes off the registration fee, and turns the rest into minutes', () => {
    expect(s.paid).toBe(3000);
    expect(s.billed).toBe(3500);
    expect(s.outstanding).toBe(500);
    expect(s.registrationFee).toBe(500);
    expect(s.tuitionPaid).toBe(2500);
    expect(s.paidMinutes).toBe(1500); // 2500 / 100 per hour = 25 hours
    expect(s.remainingMinutes).toBe(900); // less the 10 hours verified
  });

  it('ignores a reversed payment and takes off an executed refund', () => {
    const f = facts();
    f.invoices[0].payments.push({ id: 'p3', businessId: 'PAY-3', amount: 5000, status: 'REVERSED', receivedAt: '2026-12-02', refundedAmount: 0 });
    f.invoices[0].payments[0].refundedAmount = 300;
    expect(summarizePayment(f).paid).toBe(2700);
    expect(summarizePayment(f).refunded).toBe(300);
  });

  it('counts only issued invoices', () => {
    const f = facts();
    f.invoices.push({ id: 'i2', businessId: 'INV-2', status: 'DRAFT', total: 9999, registrationFee: 0, payments: [{ id: 'px', businessId: 'PAY-X', amount: 9999, status: 'SUCCESS', receivedAt: '2026-12-03', refundedAmount: 0 }], installments: [] });
    expect(summarizePayment(f).paid).toBe(3000);
  });

  it('says the hours are unknown while there is no rate, never a made-up figure', () => {
    const u = summarizePayment(facts({ hourlyRate: null, rateSource: null }));
    expect(u.paidMinutes).toBeNull();
    expect(u.remainingMinutes).toBeNull();
    expect(u.state).toBe('UNKNOWN');
    expect(u.runOut).toEqual({ kind: 'UNKNOWN' });
  });
});

describe('where the paid time runs out', () => {
  it('finishes on the class that uses the last of it, counting classes waiting for verification first', () => {
    // 900 minutes left, 120 waiting: 780 left for scheduled classes of 60 minutes, so the 13th scheduled class uses the last of it.
    const r = runOutOf(900 - 120, weekly(30), TODAY, '2027-06-30');
    expect(r).toMatchObject({ kind: 'ENDS', classesCovered: 13, partial: false });
    expect((r as { date: string }).date).toBe(weekly(13)[12].date);
  });

  it('marks the last class as partly covered when the paid time ends inside it', () => {
    const r = runOutOf(90, weekly(5), TODAY, '2027-06-30');
    expect(r).toMatchObject({ kind: 'ENDS', classesCovered: 2, partial: true, date: weekly(2)[1].date });
  });

  it('estimates the end from the weekly pace when the paid time outlasts the scheduled classes', () => {
    const r = runOutOf(60 * 50, weekly(4), TODAY, '2027-01-04');
    expect(r.kind).toBe('BEYOND');
    expect((r as { estimatedEnd: string | null }).estimatedEnd).not.toBeNull();
    expect((r as { classesCovered: number }).classesCovered).toBe(4);
  });

  it('says exhausted at zero and overdrawn below zero', () => {
    expect(runOutOf(0, weekly(3), TODAY, '2027-06-30')).toEqual({ kind: 'EXHAUSTED' });
    expect(runOutOf(-45, weekly(3), TODAY, '2027-06-30')).toEqual({ kind: 'OVERDRAWN', minutesOver: 45 });
  });
});

describe('the state shown for the payment', () => {
  it('is OK with plenty of paid time ahead', () => {
    expect(summarizePayment(facts({ consumedMinutes: 0 })).state).toBe('OK');
  });
  it('is LOW when the paid time ends within two weeks, or in the next four classes', () => {
    const near = summarizePayment(facts({ consumedMinutes: 1500 - 60 * 3 }));
    expect(near.runOut.kind).toBe('ENDS');
    expect(near.state).toBe('LOW');
    expect(LOW_DAYS).toBe(14);
  });
  it('is EXHAUSTED when everything paid for has been used, and OVERDRAWN when more has been used', () => {
    expect(summarizePayment(facts({ consumedMinutes: 1500 })).state).toBe('EXHAUSTED');
    expect(summarizePayment(facts({ consumedMinutes: 1700 })).state).toBe('OVERDRAWN');
  });
});

describe('what is still owed', () => {
  it('finds the next installment and the amount already overdue', () => {
    const s = summarizePayment(facts());
    expect(s.nextInstallment).toEqual({ sequence: 2, amount: 500, dueDate: '2026-12-15', overdue: false });
    expect(s.overdueAmount).toBe(0);
    const late = summarizePayment(facts({ today: '2026-12-20' }));
    expect(late.nextInstallment?.overdue).toBe(true);
    expect(late.overdueAmount).toBe(500);
  });
  it('measures days between school days', () => {
    expect(daysBetween('2026-12-07', '2026-12-21')).toBe(14);
  });
});

describe('money verified in the Finance module (collections) counts as paid', () => {
  const collection = (over: Partial<Parameters<typeof collectionAsPayment>[0]> = {}) => ({
    id: 'c1', businessId: 'COL-0001', amount: '2000.00', status: 'POSTED', collectedAt: new Date('2026-11-20T00:00:00Z'), refunds: [], ...over,
  });

  it('shows a posted collection as a successful payment on the day it was collected', () => {
    expect(collectionAsPayment(collection())).toEqual({ id: 'c1', businessId: 'COL-0001', amount: 2000, status: 'SUCCESS', receivedAt: '2026-11-20', refundedAmount: 0 });
  });

  it('counts a reversed collection for nothing', () => {
    expect(collectionAsPayment(collection({ status: 'REVERSED' })).status).toBe('REVERSED');
  });

  it('takes off a refund only once Finance has paid it out, and never more than was approved', () => {
    const refunds = [
      { status: 'APPROVED', amount: '300.00', expense: { amountPaid: '300.00' } }, // paid out: counts
      { status: 'APPROVED', amount: '200.00', expense: { amountPaid: '0.00' } }, // approved, not paid yet: 0
      { status: 'APPROVED', amount: '100.00', expense: { amountPaid: '150.00' } }, // capped at what was approved
      { status: 'REQUESTED', amount: '500.00', expense: null }, // only asked for: 0
    ];
    expect(collectionAsPayment(collection({ refunds })).refundedAmount).toBe(400);
  });

  it('is added to what the card shows as paid, next to older payments', () => {
    const base = facts();
    const withFinance = facts({ invoices: [{ ...base.invoices[0], payments: [...base.invoices[0].payments, collectionAsPayment(collection({ amount: '500.00' }))] }] });
    expect(summarizePayment(withFinance).paid).toBe(summarizePayment(base).paid + 500);
  });
});

describe('quotationPrice (what Mentors see)', () => {
  it('lists each subject with its offer, and the monthly fee without the registration fee', () => {
    const p = quotationPrice({
      quotationNumber: 'QUO-0007',
      sentToFinanceAt: new Date('2026-12-14T06:00:00.000Z'),
      currency: 'AED',
      normalMonthlyTotal: '960',
      offerMonthlyTotal: '880',
      lineItems: [
        { subjectName: 'Maths', monthlyHours: '8', originalHourlyRate: '60', appliedOfferHourlyRate: '50', normalMonthlyAmount: '480', offerMonthlyAmount: '400' },
        { subjectName: 'Science', monthlyHours: '8', originalHourlyRate: '60', appliedOfferHourlyRate: null, normalMonthlyAmount: '480', offerMonthlyAmount: null },
      ],
    });
    expect(p).toEqual({
      quotationNumber: 'QUO-0007',
      sentToFinanceAt: '2026-12-14T06:00:00.000Z',
      currency: 'AED',
      normalMonthly: 960,
      offerMonthly: 880,
      lines: [
        { subjectName: 'Maths', monthlyHours: 8, normalRate: 60, offerRate: 50, normalMonthly: 480, offerMonthly: 400 },
        { subjectName: 'Science', monthlyHours: 8, normalRate: 60, offerRate: null, normalMonthly: 480, offerMonthly: null },
      ],
    });
  });

  it('is null with no quotation', () => {
    expect(quotationPrice(null)).toBeNull();
  });
});
