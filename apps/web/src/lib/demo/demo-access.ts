/**
 * Who may run a demo's operational steps (preparation and the meeting link), in step with the API
 * (DemoService.savePreparation and recordMeetingLink): the company-wide demo staff, or the demo's own coordinator.
 * Buttons follow this so a Sales Counsellor is not offered a step the server will refuse.
 */
const COMPANY_WIDE_ROLES = ['CEO', 'DEMO_HEAD', 'DEMO_ADMIN', 'ACADEMIC_HEAD', 'OPERATIONS_MANAGER'];
const COMPANY_WIDE_PERMISSIONS = ['demo.manage_team', 'demo.manage_all', 'demo.read_all'];

/** Mirrors getDemoActorContext().isCompanyWide on the API. */
export function isDemoCompanyWide(hasPermission: (code: string) => boolean, roles: readonly string[] | null | undefined): boolean {
  return (roles ?? []).some((r) => COMPANY_WIDE_ROLES.includes(r)) || COMPANY_WIDE_PERMISSIONS.some((p) => hasPermission(p));
}

/** Preparation and the meeting link: company-wide demo staff, or the coordinator of this demo. */
export function canRunDemoOperations(companyWide: boolean, coordinatorId: string | null | undefined, userId: string | null | undefined): boolean {
  return companyWide || Boolean(userId && coordinatorId && coordinatorId === userId);
}

/**
 * The Demo team shares the demo on WhatsApp as well as Sales (owner decision 2026-12-28).
 * Mirrors isDemoTeamFor on the API: Demo Head and Demo Admin on any demo, a coordinator on their own.
 */
export function isDemoTeamFor(roles: readonly string[] | null | undefined, coordinatorId: string | null | undefined, userId: string | null | undefined): boolean {
  return (roles ?? []).some((r) => r === 'DEMO_HEAD' || r === 'DEMO_ADMIN') || Boolean(userId && coordinatorId && coordinatorId === userId);
}

/**
 * Who saves what the parent said, no-show included (owner decision 2026-12-31): the lead's counsellor, or whoever booked
 * it while the lead has no owner, and the CEO. Not the Demo team. Mirrors assertUpdatesParent on the API.
 */
export function canUpdateParentStatus(
  hasPermission: (code: string) => boolean,
  roles: readonly string[] | null | undefined,
  demo: { ownerId?: string | null; bookedById?: string | null },
  userId: string | null | undefined,
): boolean {
  if (isSalesHeadDemoViewer(roles)) return false;
  if ((roles ?? []).includes('CEO') || hasPermission('lead.manage_all')) return true;
  return Boolean(userId && (demo.ownerId || demo.bookedById) === userId);
}

/** Roles that run demos. Kept in step with DEMO_STAFF_ROLES in the API's demo.service.ts. */
const DEMO_STAFF_ROLES = ['CEO', 'DEMO_HEAD', 'DEMO_ADMIN', 'DEMO_COORDINATOR', 'ACADEMIC_HEAD', 'OPERATIONS_MANAGER'];

/**
 * The Sales Head follows demos but never changes one (owner decision 2026-12-28), even though the role holds
 * demo.manage_team. The API refuses the same people. Booking a new demo stays allowed.
 */
export function isSalesHeadDemoViewer(roles: readonly string[] | null | undefined): boolean {
  const own = roles ?? [];
  return own.some((r) => r === 'SALES_HEAD' || r === 'SALES_MANAGER') && !own.some((r) => DEMO_STAFF_ROLES.includes(r));
}

/**
 * A Sales person who only follows the demo (owner decision 2026-12-14): sees the stage and each
 * subject's status, read-only, without the operations boxes or history. This covers the Sales
 * Head too (2026-12-28). Company-wide demo staff and the demo's coordinator keep the full page.
 */
export function isSalesOnlyDemoViewer(
  hasPermission: (code: string) => boolean,
  roles: readonly string[] | null | undefined,
  coordinatorId: string | null | undefined,
  userId: string | null | undefined,
): boolean {
  if (isSalesHeadDemoViewer(roles)) return true;
  const isSales = (roles ?? []).some((r) => r.startsWith('SALES_'));
  return isSales && !canRunDemoOperations(isDemoCompanyWide(hasPermission, roles), coordinatorId, userId);
}

/**
 * Who the demo page opens for. Mirrors getDemoById on the API: demo staff and the Sales Head, the lead's counsellor, and
 * the demo's coordinator or booker. Without this a button could lead to a refusal.
 */
export function canOpenDemo(
  hasPermission: (code: string) => boolean,
  roles: readonly string[] | null | undefined,
  demo: { ownerId?: string | null; coordinatorId?: string | null; bookedById?: string | null },
  userId: string | null | undefined,
): boolean {
  if (isDemoCompanyWide(hasPermission, roles) || hasPermission('lead.manage_team')) return true;
  if ((roles ?? []).some((r) => r === 'SALES_HEAD' || r === 'SALES_MANAGER')) return true;
  return Boolean(userId && [demo.ownerId, demo.coordinatorId, demo.bookedById].includes(userId));
}

/** A person's name without "null" or "undefined" when a part is missing. */
export function personName(first: string | null | undefined, last: string | null | undefined, fallback = 'Unknown Student'): string {
  const name = [first, last].map((p) => (typeof p === 'string' ? p.trim() : '')).filter(Boolean).join(' ');
  return name || fallback;
}

/** Complete and No-Show only once the demo has started (the API refuses earlier). An unknown start does not hide them. */
export function hasDemoStarted(scheduledAt: string | Date | null | undefined, now: Date = new Date()): boolean {
  if (!scheduledAt) return true;
  const at = new Date(scheduledAt).getTime();
  return Number.isNaN(at) || at <= now.getTime();
}
