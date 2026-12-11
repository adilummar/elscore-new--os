import { businessToday, businessTodayIso } from './business-day';

describe('business day', () => {
  it('is already the next day in India while UTC is still on the previous day (staging 12 Dec 01:21 IST)', () => {
    const now = new Date('2026-12-11T19:51:00Z');
    expect(businessTodayIso(now, 'Asia/Kolkata')).toBe('2026-12-12');
    expect(businessToday(now, 'Asia/Kolkata').toISOString()).toBe('2026-12-12T00:00:00.000Z');
    expect(businessTodayIso(now, 'Asia/Dubai')).toBe('2026-12-11');
  });

  it('matches the UTC day in the afternoon', () => {
    expect(businessTodayIso(new Date('2026-12-12T08:00:00Z'), 'Asia/Kolkata')).toBe('2026-12-12');
  });
});
