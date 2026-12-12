import { formatDate } from './finance/format';
import { businessToday, businessTodayIso } from './time';

/** The business day is the UAE day (UTC+4), not the UTC day and not the India day. */
describe('business day in Finance', () => {
  it('today is the UAE day once UTC is still on the previous day (00:30 UAE)', () => {
    const now = new Date('2026-12-11T20:30:00Z');
    expect(businessTodayIso(now)).toBe('2026-12-12');
    expect(businessToday(now).toISOString()).toBe('2026-12-12T00:00:00.000Z');
  });

  it('stays on the UAE day while India has already moved on (23:51 UAE = 01:21 IST)', () => {
    expect(businessTodayIso(new Date('2026-12-11T19:51:00Z'))).toBe('2026-12-11');
  });

  it('shows a moment as its UAE day but keeps calendar days as they are', () => {
    expect(formatDate('2026-12-11T20:30:00.000Z')).toBe('12 Dec 2026');
    expect(formatDate('2026-12-11T19:51:00.000Z')).toBe('11 Dec 2026');
    expect(formatDate('2026-12-01T00:00:00.000Z')).toBe('1 Dec 2026');
    expect(formatDate('2026-12-01')).toBe('1 Dec 2026');
  });
});
