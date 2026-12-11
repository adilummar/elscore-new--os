/**
 * A family can have several children and subjects, each with its own demo, so a lead can be booked
 * again while it is in the demo stage, not only before its first demo (owner decision 2026-12-10).
 * The API enforces the same rule; this keeps the buttons and messages in step with it.
 */
export const DEMO_BOOKABLE_LEAD_STATUSES = ['INTERESTED', 'DEMO_BOOKED', 'DEMO_COMPLETED'] as const;

export function canBookDemoForLead(status: string | null | undefined): boolean {
  return !!status && (DEMO_BOOKABLE_LEAD_STATUSES as readonly string[]).includes(status);
}

export const DEMO_BOOKABLE_LEAD_STATUS_TEXT = 'Interested, Demo booked or Demo completed';

/**
 * The first demo whose start has already passed, as a 0-based index, or -1. The API refuses a past start for anyone without
 * demo.manage_team (a Demo Head may record a demo after the fact), so the dialog says so before sending. A demo booked for
 * today with the default 10:00 start, opened in the afternoon, is the usual case.
 */
export function firstPastStart(starts: Array<Date | null>, now: Date = new Date()): number {
  return starts.findIndex((s) => s !== null && !Number.isNaN(s.getTime()) && s.getTime() < now.getTime());
}
