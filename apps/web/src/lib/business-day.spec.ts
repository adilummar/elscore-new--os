import { formatDate } from './finance/format';
import { businessToday, businessTodayIso } from './time';

/** Staging 12 Dec 01:21 IST (11 Dec 19:51 UTC): Finance said 11 Dec everywhere. */
describe('business day in Finance', () => {
  const now = new Date('2026-12-11T19:51:00Z');

  it('today is the business-timezone day, not the UTC day', () => {
    expect(businessTodayIso(now)).toBe('2026-12-12');
    expect(businessToday(now).toISOString()).toBe('2026-12-12T00:00:00.000Z');
  });

  it('shows a moment as its business day but keeps calendar days as they are', () => {
    expect(formatDate('2026-12-11T19:51:00.000Z')).toBe('12 Dec 2026');
    expect(formatDate('2026-12-01T00:00:00.000Z')).toBe('1 Dec 2026');
    expect(formatDate('2026-12-01')).toBe('1 Dec 2026');
  });
});
