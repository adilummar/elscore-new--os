import { formatDualDateTime, formatDualTime } from './business-time';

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

  it('shows one time only when the main zone is India', () => {
    expect(formatDualTime('2026-12-12T06:30:00Z', 'Asia/Kolkata')).toBe('12:00 PM IST');
  });
});
