import { BUSINESS_TIMEZONE } from '../../common/time/business-time';

/**
 * The business calendar day. Finance stores dates as calendar days (UTC midnight of YYYY-MM-DD), but "today" must be
 * the day in the business timezone, not the UTC day: for the first hours of each UAE morning the UTC day is still
 * yesterday, so new payments defaulted to yesterday and same-day dates were refused as "in the future".
 * Same setting as crm.businessTimezone (SYSTEM_TIMEZONE, default Asia/Dubai).
 */
export { BUSINESS_TIMEZONE };

/** Today's date in the business timezone, as YYYY-MM-DD. */
export function businessTodayIso(now: Date = new Date(), timeZone: string = BUSINESS_TIMEZONE): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Today in the business timezone, as the stored calendar-day value (UTC midnight of that day). */
export function businessToday(now: Date = new Date(), timeZone: string = BUSINESS_TIMEZONE): Date {
  return new Date(`${businessTodayIso(now, timeZone)}T00:00:00Z`);
}
