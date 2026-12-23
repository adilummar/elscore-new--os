import { Prisma } from '@prisma/client';

import { asSentence, restReminderNumber } from './payment-alerts.service';
import { billLinesFromQuotation, splitExtra } from './quotation-flow.util';

const d = (v: string) => new Prisma.Decimal(v);
const line = (subjectName: string, normal: string, offer: string | null) => ({ subjectName, monthlyHours: d('8'), normalMonthlyAmount: d(normal), offerMonthlyAmount: offer === null ? null : d(offer) });

describe('billLinesFromQuotation', () => {
  it('uses the offer where there is one, puts the registration fee on its own line, and matches the quotation total', () => {
    const lines = billLinesFromQuotation({ totalAmountDue: d('960.00'), registrationFee: d('200.00'), lineItems: [line('Maths', '400.00', '360.00'), line('Arabic', '400.00', null)] });
    expect(lines.map((l) => [l.type, l.totalAmount.toFixed(2)])).toEqual([['TUITION', '360.00'], ['TUITION', '400.00'], ['REGISTRATION_FEE', '200.00']]);
  });

  it('keeps a rounding cent on the last tuition line so the bill equals the quotation', () => {
    const lines = billLinesFromQuotation({ totalAmountDue: d('200.01'), registrationFee: d('0'), lineItems: [line('Maths', '100.00', null), line('Arabic', '100.00', null)] });
    expect(lines.map((l) => l.totalAmount.toFixed(2))).toEqual(['100.00', '100.01']);
  });
});

describe('splitExtra', () => {
  it('bills what is owed and notes the rest', () => {
    expect(splitExtra(d('600'), d('560'))).toEqual({ amount: d('560'), extra: d('40') });
    expect(splitExtra(d('300'), d('560'))).toEqual({ amount: d('300'), extra: null });
  });
});

describe('asSentence', () => {
  it('ends a typed reason with one full stop', () => {
    expect(['Wrong reference', ' Wrong reference. ', 'Which child?'].map(asSentence)).toEqual(['Wrong reference.', 'Wrong reference.', 'Which child?']);
  });
});

describe('restReminderNumber', () => {
  it('reminds on the due date and every 3 days after', () => {
    expect([-1, 0, 2, 3, 5, 6].map(restReminderNumber)).toEqual([null, 0, 0, 1, 1, 2]);
  });
});
