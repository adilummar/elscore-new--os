import { compareRate, ratesFrom } from './agreed-rates';

const q = (n: number, over: Record<string, unknown> = {}, line: Record<string, unknown> = {}): any => ({
  studentId: 's1', studentName: 'Adam', quotationNumber: `QUO-${n}`, quotationDate: new Date(2026, 0, n), sentToFinanceAt: new Date(2026, 0, n), headCheck: null, rateChanged: false, offerReason: 'Siblings',
  lineItems: [{ subjectId: 'm', subjectName: 'Maths', gradeName: 'Grade 9', originalHourlyRate: 14, appliedOfferHourlyRate: 12, offerDuration: 'EVERY_MONTH', ...line }], ...over,
});
const normal = { appliedOfferHourlyRate: null, offerDuration: null };

describe('the rates a family knows', () => {
  it('a one-time offer does not replace the agreed rate', () => {
    const { subjects } = ratesFrom([q(2, {}, { appliedOfferHourlyRate: 10, offerDuration: 'ONCE' }), q(1)], 's1');
    expect(subjects.m).toMatchObject({ agreed: { rate: 12, quotationNumber: 'QUO-1' }, last: { rate: 10, duration: 'ONCE' } });
  });

  it('a quotation the parent did not pay on is the last rate, not the agreed one', () => {
    expect(ratesFrom([q(1, { sentToFinanceAt: null, headCheck: 'APPROVED' })], 's1').subjects.m).toMatchObject({ agreed: null, last: { rate: 12 } });
  });

  it('an approved change counts at once, also back to the normal rate', () => {
    const change = { sentToFinanceAt: null, headCheck: 'APPROVED', rateChanged: true };
    expect(ratesFrom([q(2, change, { appliedOfferHourlyRate: 11 }), q(1)], 's1').subjects.m!.agreed!.rate).toBe(11);
    expect(ratesFrom([q(2, change, normal), q(1)], 's1').subjects.m!.agreed).toBeNull();
  });

  it('an offer from before the rule is shown, never applied by itself', () => {
    expect(ratesFrom([q(1, {}, { offerDuration: null })], 's1').subjects.m).toMatchObject({ agreed: null, last: { rate: 12, offered: true, duration: null } });
  });

  it('lists the newest offer of each brother or sister, and none once they pay the normal rate', () => {
    const sister = { studentId: 's2', studentName: 'Sara' };
    expect(ratesFrom([q(3, sister), q(2, sister, { appliedOfferHourlyRate: 9 })], 's1')).toMatchObject({ subjects: {}, family: [{ studentName: 'Sara', rate: 12 }] });
    expect(ratesFrom([q(3, sister, normal), q(2, sister)], 's1').family).toEqual([]);
  });

  it('does not hold the family to an agreed rate that is not cheaper any more', () => {
    const known = ratesFrom([q(1)], 's1').subjects.m;
    expect(compareRate(known, { normalRate: 11, offer: null }, true)).toMatchObject({ agreed: null, changed: false });
    expect(compareRate(known, { normalRate: 14, offer: null }, false)).toMatchObject({ changed: true, newOffer: false });
  });
});
