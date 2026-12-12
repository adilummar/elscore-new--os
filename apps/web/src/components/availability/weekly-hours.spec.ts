import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AvailabilityWindow, DayNumber, validateAvailability } from '@/app/(app)/mentoring/tutor-availability';
import { WeeklyHoursPicker } from './WeeklyHoursPicker';
import { addInterval, dayRanges, formatMinute, formatRanges, hourState, removeInterval, setDayRanges, setDaysRanges } from './weekly-hours';

const w = (day: DayNumber, start: string, end: string): AvailabilityWindow => ({ day, start, end });
const H = (h: number) => h * 60;

describe('weekly hours helpers', () => {
  it('joins touching hours and splits a range when an hour is taken out', () => {
    let r = addInterval([], H(7), H(8));
    r = addInterval(r, H(8), H(9));
    r = addInterval(r, H(19), H(21));
    expect(r).toEqual([{ start: H(7), end: H(9) }, { start: H(19), end: H(21) }]);
    expect(removeInterval([{ start: H(7), end: H(10) }], H(8), H(9))).toEqual([{ start: H(7), end: H(8) }, { start: H(9), end: H(10) }]);
  });

  it('applies the usual hours to all days, morning and evening, and leaves other days alone', () => {
    const usual = [{ start: H(7), end: H(10) }, { start: H(19), end: H(21) }];
    const week = setDaysRanges([w(0, '09:00', '12:00')], [1, 2, 3, 4, 5], usual);
    expect(week).toHaveLength(11);
    expect(dayRanges(week, 3)).toEqual(usual);
    expect(dayRanges(week, 0)).toEqual([{ start: H(9), end: H(12) }]);
    expect(validateAvailability(week).ok).toBe(true);
  });

  it('changes one day only: Wednesday becomes 7-9 PM while the rest stay 7-10 AM', () => {
    const week = setDaysRanges([], [1, 2, 3, 4, 5, 6, 0], [{ start: H(7), end: H(10) }]);
    const edited = setDayRanges(week, 3, [{ start: H(19), end: H(21) }]);
    expect(formatRanges(dayRanges(edited, 3))).toBe('7 PM to 9 PM');
    expect(formatRanges(dayRanges(edited, 2))).toBe('7 AM to 10 AM');
  });

  it('stores until midnight as 23:59, so the server accepts a full 24-hour day, and reads it back as midnight', () => {
    const week = setDayRanges([], 1, [{ start: 0, end: H(24) }]);
    expect(week).toEqual([w(1, '00:00', '23:59')]);
    expect(validateAvailability(week).ok).toBe(true);
    expect(formatRanges(dayRanges(week, 1))).toBe('All day (24 hours)');
    expect(formatRanges(dayRanges([w(1, '22:00', '23:59')], 1))).toBe('10 PM to 12 AM');
  });

  it('keeps minutes and shows a partly covered hour as partial', () => {
    const r = dayRanges([w(1, '07:30', '09:00')], 1);
    expect(hourState(r, 7)).toBe('partial');
    expect(hourState(r, 8)).toBe('full');
    expect(hourState(r, 9)).toBe('none');
    expect(formatMinute(H(7) + 30)).toBe('7:30 AM');
    expect(formatMinute(H(12))).toBe('12 PM');
    expect(formatMinute(0)).toBe('12 AM');
  });
});

describe('the weekly hours picker', () => {
  const text = (m: string) => m.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  it('offers all 24 hours, the apply-to-days step and every day of the week', () => {
    const m = renderToStaticMarkup(React.createElement(WeeklyHoursPicker, { value: [w(1, '07:00', '10:00'), w(1, '19:00', '21:00')], onChange: () => undefined }));
    expect(m.match(/data-hour="/g)).toHaveLength(24);
    const t = text(m);
    expect(t).toContain('1. Pick the usual hours');
    expect(t).toContain('Apply to all days');
    expect(t).toContain('Mon to Fri');
    expect(t).toContain('7 AM to 10 AM, 7 PM to 9 PM');
    for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']) expect(t).toContain(day);
    expect(m.match(/Not working/g)).toHaveLength(6);
  });

  it('opens one day with its own 24-hour grid and day actions', () => {
    const m = renderToStaticMarkup(React.createElement(WeeklyHoursPicker, { value: [w(3, '07:00', '10:00')], onChange: () => undefined, initialOpenDay: 3 }));
    expect(m.match(/data-hour="/g)).toHaveLength(48);
    expect(m).toContain('aria-label="Wednesday: 7 AM to 8 AM"');
    expect(m).toMatch(/aria-label="Wednesday: 7 AM to 8 AM"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*aria-label="Wednesday: 7 AM to 8 AM"/);
    const t = text(m);
    expect(t).toContain('Day off');
    expect(t).toContain('Copy Wed to all days');
    expect(t).toContain('Set exact times');
  });
});
