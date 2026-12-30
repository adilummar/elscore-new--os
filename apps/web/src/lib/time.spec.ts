import { fmtIndiaTime, BUSINESS_TIMEZONE, businessLocalInputToIso, businessOffset, fmtDateTime, fmtDateTimeMedium, fmtIstDateTime, fmtIstTimeRange, fmtShortDateTime, fmtTime, fmtTimeRange, toBusinessLocalInput, fmtIstTime, fmtIstShortDateTime, indiaTodayIso, indiaLocalInputToIso, toIndiaLocalInput, indiaSlot, hourLater } from './time';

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

describe('India time only, for Sales, demos and alerts', () => {
  const at = '2026-12-28T06:10:00Z';
  it('shows India time without the UAE time', () => {
    expect(fmtIstTime(at)).toBe('11:40 AM IST');
    expect(fmtIstDateTime(at)).toBe('28 Dec 2026, 11:40 AM IST');
    expect(fmtIstDateTime(at, false)).toBe('28 Dec, 11:40 AM IST');
    expect(fmtIstShortDateTime(at)).toBe('Mon, 28 Dec, 11:40 AM IST');
    expect(fmtIstTimeRange(at, '2026-12-28T06:50:00Z')).toBe('11:40 AM – 12:20 PM IST');
    expect(fmtIstDateTime(null)).toBe('-');
  });

  it('uses the India day, also while the UAE is still on the day before', () => {
    expect(fmtIstDateTime('2026-12-12T19:00:00Z')).toBe('13 Dec 2026, 12:30 AM IST');
    expect(indiaTodayIso(new Date('2026-12-12T19:00:00Z'))).toBe('2026-12-13');
  });

  it('reads a typed time as India time and fills it back the same', () => {
    expect(new Date(indiaLocalInputToIso('2026-12-28T11:40')).toISOString()).toBe('2026-12-28T06:10:00.000Z');
    expect(toIndiaLocalInput(at)).toBe('2026-12-28T11:40');
  });

  it('reads a demo slot, also one that runs past midnight in India', () => {
    expect(indiaSlot('2026-12-28', '11:40', '12:20')).toEqual({ start: new Date(at), end: new Date('2026-12-28T06:50:00Z'), minutes: 40 });
    expect(indiaSlot('2026-12-28', '23:30', '00:30')).toEqual({ start: new Date('2026-12-28T18:00:00Z'), end: new Date('2026-12-28T19:00:00Z'), minutes: 60 });
    expect(indiaSlot('2026-12-28', '14:00', '10:00')?.minutes).toBe(-240);
    expect(indiaSlot('2026-12-28', '14:00', '')).toBeNull();
    expect([hourLater('10:30'), hourLater('23:30')]).toEqual(['11:30', '00:30']);
  });
});
