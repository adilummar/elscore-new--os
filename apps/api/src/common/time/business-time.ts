/**
 * Business time for EL SCORE OS.
 *
 * The main (business) timezone is the UAE: "today", reports, overdue, daily jobs and month boundaries follow the UAE
 * day. Set SYSTEM_TIMEZONE to change it; unset means Asia/Dubai. India time is shown next to every time for the team
 * and families in India: "10:30 AM UAE (12:00 PM IST)".
 */
export const BUSINESS_TIMEZONE = process.env.SYSTEM_TIMEZONE ?? 'Asia/Dubai';
export const BUSINESS_TIMEZONE_LABEL = labelFor(BUSINESS_TIMEZONE);

/** The second timezone shown beside every time. */
export const INDIA_TIMEZONE = 'Asia/Kolkata';
export const INDIA_TIMEZONE_LABEL = 'IST';

function labelFor(timeZone: string): string {
  if (timeZone === 'Asia/Dubai') return 'UAE';
  if (timeZone === 'Asia/Kolkata') return 'IST';
  return timeZone;
}

function dayKey(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** "10:30 AM" in the given timezone. */
export function clockTime(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(at);
}

/** "Sun, 13 Dec" in the given timezone. */
export function shortDay(at: Date, timeZone: string): string {
  // Built from parts: ICU versions disagree on the comma in "Mon, 14 Dec".
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).formatToParts(at);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('weekday')}, ${part('day')} ${part('month')}`;
}

/**
 * "10:30 AM UAE (12:00 PM IST)". When India is already on another day (late UAE evening), the India part names it:
 * "11:00 PM UAE (12:30 AM IST, Sun, 13 Dec)".
 */
export function formatDualTime(
  value: Date | string,
  mainZone: string = BUSINESS_TIMEZONE,
  otherZone: string = INDIA_TIMEZONE,
): string {
  const at = new Date(value);
  const main = `${clockTime(at, mainZone)} ${labelFor(mainZone)}`;
  if (mainZone === otherZone) return main;
  const otherDay = dayKey(at, otherZone) !== dayKey(at, mainZone) ? `, ${shortDay(at, otherZone)}` : '';
  return `${main} (${clockTime(at, otherZone)} ${labelFor(otherZone)}${otherDay})`;
}

/** "Sat, 12 Dec, 10:30 AM UAE (12:00 PM IST)". */
export function formatDualDateTime(value: Date | string, mainZone: string = BUSINESS_TIMEZONE): string {
  const at = new Date(value);
  return `${shortDay(at, mainZone)}, ${formatDualTime(at, mainZone)}`;
}
