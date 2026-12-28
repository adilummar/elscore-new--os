/**
 * Centralized timezone utility for EL SCORE OS.
 *
 * The business timezone is the UAE (Asia/Dubai, UTC+4): "today", reports, overdue and form defaults follow the UAE day.
 * Every time shown also gives the matching India time beside it: "10:30 AM UAE (12:00 PM IST)".
 * The server stores UTC in the DB — this utility converts for display only.
 * Keep BUSINESS_TIMEZONE in step with SYSTEM_TIMEZONE on the API.
 */

export const BUSINESS_TIMEZONE = 'Asia/Dubai';
export const BUSINESS_TIMEZONE_LABEL = 'UAE';
export const BUSINESS_LOCALE   = 'en-IN';

/** The second timezone shown beside every time. */
export const INDIA_TIMEZONE = 'Asia/Kolkata';
export const INDIA_TIMEZONE_LABEL = 'IST';

type TimeInput = string | number | Date | null | undefined;

function toDate(ts: TimeInput): Date | null {
  if (ts === null || ts === undefined || ts === '') return null;
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? null : d;
}

function dayKey(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** "10:30 AM" in one timezone, no label. */
function clock(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
}

function shortDay(d: Date, timeZone: string): string {
  // Built from parts: ICU versions disagree on the comma in "Mon, 14 Dec".
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).formatToParts(d);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('weekday')}, ${part('day')} ${part('month')}`;
}

/** ", Sun, 13 Dec" when India is already on another calendar day than the UAE, else "". */
function indiaDaySuffix(d: Date): string {
  return dayKey(d, INDIA_TIMEZONE) !== dayKey(d, BUSINESS_TIMEZONE) ? `, ${shortDay(d, INDIA_TIMEZONE)}` : '';
}

/** "12:00 PM IST" — the India time on its own, for a second line under a UAE time. */
export function fmtIndiaTime(ts: TimeInput): string {
  const d = toDate(ts);
  if (!d) return '-';
  return `${clock(d, INDIA_TIMEZONE)} ${INDIA_TIMEZONE_LABEL}${indiaDaySuffix(d)}`;
}

/** "10:30 AM UAE" — the business time on its own. */
export function fmtUaeTime(ts: TimeInput): string {
  const d = toDate(ts);
  if (!d) return '-';
  return `${clock(d, BUSINESS_TIMEZONE)} ${BUSINESS_TIMEZONE_LABEL}`;
}

/** "10:30 AM UAE (12:00 PM IST)". Late in the UAE evening: "11:00 PM UAE (12:30 AM IST, Sun, 13 Dec)". */
export function fmtTime(ts: TimeInput): string {
  const d = toDate(ts);
  if (!d) return '-';
  return `${fmtUaeTime(d)} (${fmtIndiaTime(d)})`;
}

/** "10:30 AM – 11:30 AM UAE (12:00 PM – 1:00 PM IST)". */
export function fmtTimeRange(start: TimeInput, end: TimeInput): string {
  const s = toDate(start);
  const e = toDate(end);
  if (!s) return '-';
  if (!e) return fmtTime(s);
  return `${clock(s, BUSINESS_TIMEZONE)} – ${clock(e, BUSINESS_TIMEZONE)} ${BUSINESS_TIMEZONE_LABEL} (${clock(s, INDIA_TIMEZONE)} – ${clock(e, INDIA_TIMEZONE)} ${INDIA_TIMEZONE_LABEL}${indiaDaySuffix(s)})`;
}

/**
 * "Monday 14 December" (UAE day). Fixed locale and timezone, so the server and the browser
 * render the same text (a default locale caused a hydration error on the Leads page).
 */
export function fmtLongDay(ts: TimeInput): string {
  const d = toDate(ts);
  if (!d) return '-';
  return d.toLocaleDateString('en-GB', { timeZone: BUSINESS_TIMEZONE, weekday: 'long', day: 'numeric', month: 'long' });
}

/** "29/09/2026" (UAE day) */
export function fmtDate(ts: TimeInput): string {
  const d = toDate(ts);
  if (!d) return '-';
  return d.toLocaleDateString(BUSINESS_LOCALE, {
    timeZone: BUSINESS_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/** "29/09/2026, 2:04 PM UAE (3:34 PM IST)" */
export function fmtDateTime(ts: TimeInput): string {
  const d = toDate(ts);
  if (!d) return '-';
  return `${fmtDate(d)}, ${fmtTime(d)}`;
}

/** "29 Sep 2026, 2:04 PM UAE (3:34 PM IST)" */
export function fmtDateTimeMedium(ts: TimeInput): string {
  const d = toDate(ts);
  if (!d) return '-';
  const day = d.toLocaleDateString('en-GB', { timeZone: BUSINESS_TIMEZONE, day: 'numeric', month: 'short', year: 'numeric' });
  return `${day}, ${fmtTime(d)}`;
}

/** "Mon, 29 Sep, 2:04 PM UAE (3:34 PM IST)" */
export function fmtShortDateTime(ts: TimeInput): string {
  const d = toDate(ts);
  if (!d) return '-';
  return `${shortDay(d, BUSINESS_TIMEZONE)}, ${fmtTime(d)}`;
}

/** "Mon, 29 Sep" */
export function fmtShortDate(ts: TimeInput): string {
  const d = toDate(ts);
  if (!d) return '-';
  return d.toLocaleDateString(BUSINESS_LOCALE, {
    timeZone: BUSINESS_TIMEZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

// ─── India time first ─────────────────────────────────────────────────────────────────────────────────────────────
// The demo pages are worked from India, so they show India time and the India day first (owner decision 2026-12-28).
// "Today", reports and the times typed into forms still follow the UAE day.

/** "11:40 AM IST (10:10 AM UAE)". When the UAE is still on the day before: "12:30 AM IST (11:00 PM UAE, Sat, 12 Dec)". */
export function fmtIstTime(ts: TimeInput): string {
  const d = toDate(ts);
  if (!d) return '-';
  const uaeDay = dayKey(d, INDIA_TIMEZONE) !== dayKey(d, BUSINESS_TIMEZONE) ? `, ${shortDay(d, BUSINESS_TIMEZONE)}` : '';
  return `${clock(d, INDIA_TIMEZONE)} ${INDIA_TIMEZONE_LABEL} (${fmtUaeTime(d)}${uaeDay})`;
}

/** "28 Dec 2026" (India day), or "28 Dec" without the year. */
export function fmtIstDate(ts: TimeInput, withYear = true): string {
  const d = toDate(ts);
  if (!d) return '-';
  return d.toLocaleDateString('en-GB', { timeZone: INDIA_TIMEZONE, day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' as const } : {}) });
}

/** "28 Dec 2026, 11:40 AM IST (10:10 AM UAE)" */
export function fmtIstDateTime(ts: TimeInput, withYear = true): string {
  const d = toDate(ts);
  return d ? `${fmtIstDate(d, withYear)}, ${fmtIstTime(d)}` : '-';
}

/** "11:40 AM – 12:20 PM IST (10:10 AM – 10:50 AM UAE)" */
export function fmtIstTimeRange(start: TimeInput, end: TimeInput): string {
  const s = toDate(start);
  const e = toDate(end);
  if (!s || !e) return fmtIstTime(s);
  return `${clock(s, INDIA_TIMEZONE)} – ${clock(e, INDIA_TIMEZONE)} ${INDIA_TIMEZONE_LABEL} (${clock(s, BUSINESS_TIMEZONE)} – ${clock(e, BUSINESS_TIMEZONE)} ${BUSINESS_TIMEZONE_LABEL})`;
}

/** The India time for a UAE date and times typed in a form: "11:40 AM – 12:20 PM IST". Empty until all three are filled. */
export function istOfUaeInput(date: string, start: string, end: string): string {
  if (!date || !start || !end) return '';
  const s = toDate(businessLocalInputToIso(`${date}T${start}`));
  const e = toDate(businessLocalInputToIso(`${date}T${end}`));
  return s && e ? `${clock(s, INDIA_TIMEZONE)} – ${fmtIndiaTime(e)}` : '';
}

/** Today's date in the business timezone, as YYYY-MM-DD (not the UTC day, which lags behind each morning). */
export function businessTodayIso(now: Date = new Date(), timeZone: string = BUSINESS_TIMEZONE): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Today in the business timezone as a calendar-day value (UTC midnight), for code that reads UTC parts. */
export function businessToday(now: Date = new Date(), timeZone: string = BUSINESS_TIMEZONE): Date {
  return new Date(`${businessTodayIso(now, timeZone)}T00:00:00Z`);
}

/** The business timezone's UTC offset at an instant, as "+04:00". */
export function businessOffset(at: Date = new Date(), timeZone: string = BUSINESS_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(at);
  const name = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const m = /GMT([+-]\d{2}):?(\d{2})?/.exec(name);
  return m ? `${m[1]}:${m[2] ?? '00'}` : '+00:00';
}

/** A datetime-local value ("YYYY-MM-DDTHH:mm") read as business time, as an ISO string with that offset. */
export function businessLocalInputToIso(local: string): string {
  const offset = businessOffset(new Date(`${local}:00Z`));
  return `${local}:00${offset}`;
}

/** An instant as a datetime-local value ("YYYY-MM-DDTHH:mm") in business time, for prefilling inputs. */
export function toBusinessLocalInput(ts: TimeInput): string {
  const d = toDate(ts);
  if (!d) return '';
  return d.toLocaleString('sv-SE', { timeZone: BUSINESS_TIMEZONE }).slice(0, 16).replace(' ', 'T');
}

/** A wall-clock time such as "17:00" or "17:00:00" on the 12-hour clock: "5:00 PM". Empty input gives "". */
export function fmtClock(hhmm: string | null | undefined): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm ?? ''));
  if (!m) return '';
  const h = Number(m[1]) % 24;
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
}
