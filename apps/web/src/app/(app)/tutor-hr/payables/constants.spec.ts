import { FINANCE_STAGE, fmtHours, fmtMoney, RUN_STATUS_VARIANT } from './constants';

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
  });
  it('labels every Finance stage the API can send', () => {
    expect(Object.keys(FINANCE_STAGE).sort()).toEqual(['CANCELLED', 'PAID', 'PARTIALLY_PAID', 'REJECTED', 'SENT_BACK', 'TO_PAY', 'WAITING_FOR_FINANCE']);
  });
});
