import {
  BUSINESS_TIMEZONE, businessLocalInputToIso, businessOffset, fmtDateTime, fmtDateTimeMedium, fmtIndiaTime,
  fmtShortDateTime, fmtTime, fmtTimeRange, toBusinessLocalInput,
} from './time';

describe('UAE time with India time beside it', () => {
  // 06:30Z = 10:30 UAE = 12:00 IST
  const at = '2026-12-12T06:30:00Z';

  it('uses the UAE as the business timezone', () => {
    expect(BUSINESS_TIMEZONE).toBe('Asia/Dubai');
    expect(businessOffset(new Date(at))).toBe('+04:00');
  });

  it('shows UAE first and the matching IST in brackets', () => {
    expect(fmtTime(at)).toBe('10:30 AM UAE (12:00 PM IST)');
    expect(fmtDateTime(at)).toBe('12/12/2026, 10:30 AM UAE (12:00 PM IST)');
    expect(fmtDateTimeMedium(at)).toBe('12 Dec 2026, 10:30 AM UAE (12:00 PM IST)');
    expect(fmtShortDateTime(at)).toBe('Sat, 12 Dec, 10:30 AM UAE (12:00 PM IST)');
  });

  it('names the India day when India has already passed midnight', () => {
    expect(fmtTime('2026-12-12T19:00:00Z')).toBe('11:00 PM UAE (12:30 AM IST, Sun, 13 Dec)');
    expect(fmtIndiaTime('2026-12-12T19:00:00Z')).toBe('12:30 AM IST, Sun, 13 Dec');
  });

  it('shows a range once per timezone', () => {
    expect(fmtTimeRange(at, '2026-12-12T07:30:00Z')).toBe('10:30 AM – 11:30 AM UAE (12:00 PM – 1:00 PM IST)');
  });

  it('shows a dash for missing or broken values', () => {
    expect(fmtTime(null)).toBe('-');
    expect(fmtDateTime('nope')).toBe('-');
  });

  it('reads a datetime-local entry as UAE time, whatever the device timezone', () => {
    expect(businessLocalInputToIso('2026-12-12T10:30')).toBe('2026-12-12T10:30:00+04:00');
    expect(new Date(businessLocalInputToIso('2026-12-12T10:30')).toISOString()).toBe('2026-12-12T06:30:00.000Z');
    expect(toBusinessLocalInput(at)).toBe('2026-12-12T10:30');
  });
});
