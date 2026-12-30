import {
  BUSINESS_TIMEZONE, businessLocalInputToIso, businessOffset, fmtDateTime, fmtDateTimeMedium, fmtIndiaTime,
  fmtIstDateTime, fmtIstTimeRange, fmtShortDateTime, fmtTime, fmtTimeRange, istOfUaeInput, toBusinessLocalInput,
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
    expect(fmtDateTime(at)).toBe('12 Dec 2026, 10:30 AM UAE (12:00 PM IST)');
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

describe('India time first, for the demo pages', () => {
  it('shows India time with the UAE time beside it', () => {
    expect(fmtIstDateTime('2026-12-28T06:10:00Z')).toBe('28 Dec 2026, 11:40 AM IST (10:10 AM UAE)');
    expect(fmtIstDateTime('2026-12-28T06:10:00Z', false)).toBe('28 Dec, 11:40 AM IST (10:10 AM UAE)');
    expect(fmtIstTimeRange('2026-12-28T06:10:00Z', '2026-12-28T06:50:00Z')).toBe('11:40 AM – 12:20 PM IST (10:10 AM – 10:50 AM UAE)');
    expect(fmtIstDateTime(null)).toBe('-');
  });

  it('uses the India day, and names the UAE day when it is still the day before', () => {
    expect(fmtIstDateTime('2026-12-12T19:00:00Z')).toBe('13 Dec 2026, 12:30 AM IST (11:00 PM UAE, Sat, 12 Dec)');
  });

  it('gives the India time for UAE times typed in a form', () => {
    expect(istOfUaeInput('2026-12-28', '10:10', '10:50')).toBe('11:40 AM – 12:20 PM IST');
    expect(istOfUaeInput('2026-12-28', '10:10', '')).toBe('');
  });
});
