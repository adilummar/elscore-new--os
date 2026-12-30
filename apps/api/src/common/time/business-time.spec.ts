import { formatIndiaDateTime, formatIndiaTime, indiaDayRange, businessMonthNow, businessMonthRange, formatDualDateTime, formatDualTime } from './business-time';

describe('UAE business time with India time beside it', () => {
  it('shows UAE first and IST in brackets', () => {
    // 06:30Z = 10:30 UAE = 12:00 IST
    expect(formatDualTime('2026-12-12T06:30:00Z', 'Asia/Dubai')).toBe('10:30 AM UAE (12:00 PM IST)');
  });

  it('names the India day when India has already passed midnight', () => {
    expect(formatDualTime('2026-12-12T19:00:00Z', 'Asia/Dubai')).toBe('11:00 PM UAE (12:30 AM IST, Sun, 13 Dec)');
  });

  it('adds the UAE day in front for the date-and-time form', () => {
    expect(formatDualDateTime('2026-12-14T04:30:00Z', 'Asia/Dubai')).toBe('Mon, 14 Dec, 8:30 AM UAE (10:00 AM IST)');
  });

  it('starts and ends a month at UAE midnight', () => {
    expect(businessMonthRange(2026, 12, 'Asia/Dubai')).toEqual({ from: new Date('2026-11-30T20:00:00Z'), to: new Date('2026-12-31T20:00:00Z') });
    expect(businessMonthRange(2026, 12, 'UTC').from).toEqual(new Date('2026-12-01T00:00:00Z'));
    expect(businessMonthNow(new Date('2026-12-31T21:00:00Z'), 'Asia/Dubai')).toBe('2027-01');
  });

  it('shows one time only when the main zone is India', () => {
    expect(formatDualTime('2026-12-12T06:30:00Z', 'Asia/Kolkata')).toBe('12:00 PM IST');
  });
});

describe('India time only, for Sales, demos and alerts', () => {
  it('shows India time and the India day', () => {
    expect(formatIndiaTime('2026-12-12T06:30:00Z')).toBe('12:00 PM IST');
    expect(formatIndiaDateTime('2026-12-12T19:00:00Z')).toBe('Sun, 13 Dec, 12:30 AM IST');
  });

  it('starts and ends a day at midnight in India', () => {
    expect(indiaDayRange('2026-12-13')).toEqual({ start: new Date('2026-12-12T18:30:00.000Z'), end: new Date('2026-12-13T18:29:59.999Z') });
  });
});
