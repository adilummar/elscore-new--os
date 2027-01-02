/** One weekly range. An end at or past midnight is after the day it starts on. */
export type WeeklyHours = { day: number; start: string; end: string };

const clock = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/**
 * Weekly hours are saved in the company's timezone; the demo screens show India time. Late hours can start on the next day there.
 * Hours until midnight are saved as 23:59.
 */
export function shiftWeeklyHours(slots: Array<{ dayOfWeek: number; startTime: Date; endTime: Date }>, offsetMinutes: number): WeeklyHours[] {
  const minutes = (t: Date) => t.getUTCHours() * 60 + t.getUTCMinutes();
  return slots
    .map((s) => {
      const end = minutes(s.endTime);
      const start = minutes(s.startTime) + offsetMinutes;
      return { day: (s.dayOfWeek + Math.floor(start / 1440) + 7) % 7, start: (start + 1440) % 1440, end: ((end === 1439 ? 1440 : end) + offsetMinutes + 1440) % 1440 };
    })
    .sort((a, b) => a.day - b.day || a.start - b.start)
    .map((s) => ({ day: s.day, start: clock(s.start), end: clock(s.end) }));
}
