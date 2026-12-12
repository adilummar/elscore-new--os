import { businessToday, businessTodayIso } from './business-day';
import { BUSINESS_TIMEZONE } from '../../common/time/business-time';

describe('business day', () => {
  it('defaults to the UAE', () => {
    expect(BUSINESS_TIMEZONE).toBe(process.env.SYSTEM_TIMEZONE ?? 'Asia/Dubai');
  });

  it('is already the next day in the UAE while UTC is still on the previous day (00:30 UAE)', () => {
    const now = new Date('2026-12-11T20:30:00Z');
    expect(businessTodayIso(now, 'Asia/Dubai')).toBe('2026-12-12');
    expect(businessToday(now, 'Asia/Dubai').toISOString()).toBe('2026-12-12T00:00:00.000Z');
  });

  it('follows the UAE day, not the India day, between 22:30 and midnight UAE', () => {
    // 23:51 UAE on 11 Dec = 01:21 IST on 12 Dec (the staging walk-through moment).
    const now = new Date('2026-12-11T19:51:00Z');
    expect(businessTodayIso(now, 'Asia/Dubai')).toBe('2026-12-11');
    expect(businessTodayIso(now, 'Asia/Kolkata')).toBe('2026-12-12');
  });

  it('matches the UTC day in the afternoon', () => {
    expect(businessTodayIso(new Date('2026-12-12T08:00:00Z'), 'Asia/Dubai')).toBe('2026-12-12');
  });
});
