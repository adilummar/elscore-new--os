import { FINANCE_STAGE, fmtDay, fmtHours, fmtMoney, fmtPeriod, groupByTutor, RUN_STATUS_LABEL, RUN_STATUS_VARIANT } from './constants';

describe('tutor payables constants', () => {
  it('formats money with currency and two decimals', () => {
    expect(fmtMoney(1234.5, 'AED')).toBe('AED 1,234.50');
    expect(fmtMoney(null)).toBe('AED 0.00');
  });
  it('formats minutes as hours', () => {
    expect(fmtHours(90)).toBe('1.50 h');
  });
  it('maps every run status', () => {
    expect(Object.keys(RUN_STATUS_VARIANT).sort()).toEqual(['CANCELLED', 'DRAFT', 'FINALIZED']);
    expect(Object.keys(RUN_STATUS_LABEL).sort()).toEqual(['CANCELLED', 'DRAFT', 'FINALIZED']);
  });
  it('labels every Finance stage the API can send', () => {
    expect(Object.keys(FINANCE_STAGE).sort()).toEqual(['CANCELLED', 'PAID', 'PARTIALLY_PAID', 'REJECTED', 'SENT_BACK', 'TO_PAY', 'WAITING_FOR_FINANCE']);
  });
  it('writes periods the way people do, and shows an odd value as it is', () => {
    expect(fmtPeriod('2026-12-01', '2026-12-31')).toBe('1 – 31 Dec 2026');
    expect(fmtPeriod('2026-11-16', '2026-12-15')).toBe('16 Nov – 15 Dec 2026');
    expect(fmtPeriod('2026-12-16', '2027-01-15')).toBe('16 Dec 2026 – 15 Jan 2027');
    expect(fmtPeriod('2026-12-01', '2026-12-01')).toBe('1 Dec 2026');
    expect(fmtPeriod('soon', '2026-12-31')).toBe('soon to 2026-12-31');
    expect(fmtDay('2026-12-10T00:00:00.000Z')).toBe('10 Dec 2026');
  });
  it('adds up each tutor, keeping INR and AED apart', () => {
    const item = (tutorId: string, firstName: string, currency: string, amount: string) => ({ tutorId, currency, amount, workedMinutes: 90, tutor: { employee: { firstName } } });
    const groups = groupByTutor([item('t2', 'Zara', 'INR', '210.75'), item('t1', 'Meera', 'INR', '0.10'), item('t1', 'Meera', 'INR', '0.20'), item('t1', 'Meera', 'AED', '50')]);
    expect(groups.map((g) => [g.name, g.currency, g.amount, g.minutes, g.items.length])).toEqual([['Meera', 'INR', 0.3, 180, 2], ['Meera', 'AED', 50, 90, 1], ['Zara', 'INR', 210.75, 90, 1]]);
  });
});
