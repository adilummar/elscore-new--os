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
