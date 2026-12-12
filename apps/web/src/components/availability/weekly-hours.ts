/**
 * Helpers for the weekly hours picker. Work happens in minutes of the day (0-1440). Times are stored as HH:MM with
 * 23:59 the last minute, so "until midnight" is stored as 23:59 and read back as 1440.
 */
import { AvailabilityWindow, DAY_ORDER, DayNumber, MinuteWindow, clockToMinutes, minutesToClock } from '@/app/(app)/mentoring/tutor-availability';

export const END_OF_DAY = 24 * 60;
export const HOURS = Array.from({ length: 24 }, (_, h) => h);

const readEnd = (clock: string) => (clock === '23:59' ? END_OF_DAY : clockToMinutes(clock));
const writeClock = (minutes: number) => (minutes >= END_OF_DAY ? '23:59' : minutesToClock(minutes));

/** Sorts and joins ranges that overlap or touch. */
export function normalize(ranges: readonly MinuteWindow[]): MinuteWindow[] {
  const sorted = ranges.filter((r) => r.end > r.start).map((r) => ({ ...r })).sort((a, b) => a.start - b.start);
  const out: MinuteWindow[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else out.push(r);
  }
  return out;
}

export function addInterval(ranges: readonly MinuteWindow[], start: number, end: number): MinuteWindow[] {
  return normalize([...ranges, { start, end }]);
}

export function removeInterval(ranges: readonly MinuteWindow[], start: number, end: number): MinuteWindow[] {
  const out: MinuteWindow[] = [];
  for (const r of normalize(ranges)) {
    if (r.end <= start || r.start >= end) out.push(r);
    else {
      if (r.start < start) out.push({ start: r.start, end: start });
      if (r.end > end) out.push({ start: end, end: r.end });
    }
  }
  return out;
}

/** One day's hours as joined minute ranges. */
export function dayRanges(windows: readonly AvailabilityWindow[], day: DayNumber): MinuteWindow[] {
  return normalize(windows.filter((w) => w.day === day).map((w) => ({ start: clockToMinutes(w.start), end: readEnd(w.end) })));
}

/** Replaces one day's hours, keeping every other day as it is, Monday first. */
export function setDayRanges(windows: readonly AvailabilityWindow[], day: DayNumber, ranges: readonly MinuteWindow[]): AvailabilityWindow[] {
  return setDaysRanges(windows, [day], ranges);
}

/** Gives several days the same hours ("apply to all days"). */
export function setDaysRanges(windows: readonly AvailabilityWindow[], days: readonly DayNumber[], ranges: readonly MinuteWindow[]): AvailabilityWindow[] {
  const replaced = new Set(days);
  const kept = windows.filter((w) => !replaced.has(w.day));
  const added = days.flatMap((day) => normalize(ranges).map((r) => ({ day, start: writeClock(r.start), end: writeClock(r.end) })));
  return [...kept, ...added].sort((a, b) => DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day) || clockToMinutes(a.start) - clockToMinutes(b.start));
}

/** Whether the hour starting at `hour` is fully, partly or not at all inside the ranges. */
export function hourState(ranges: readonly MinuteWindow[], hour: number): 'full' | 'partial' | 'none' {
  const s = hour * 60;
  const e = s + 60;
  let covered = 0;
  for (const r of ranges) covered += Math.max(0, Math.min(e, r.end) - Math.max(s, r.start));
  return covered >= 60 ? 'full' : covered > 0 ? 'partial' : 'none';
}

/** "7 AM", "7:30 PM", "12 PM" for noon, "12 AM" for midnight at either end of the day. */
export function formatMinute(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h >= 12 ? 'PM' : 'AM'}`;
}

export const formatInterval = (r: MinuteWindow) => (r.start === 0 && r.end === END_OF_DAY ? 'All day (24 hours)' : `${formatMinute(r.start)} to ${formatMinute(r.end)}`);

export const formatRanges = (ranges: readonly MinuteWindow[]) => ranges.map(formatInterval).join(', ');

/** Two ranges are the same hours. */
export const sameRanges = (a: readonly MinuteWindow[], b: readonly MinuteWindow[]) => JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
