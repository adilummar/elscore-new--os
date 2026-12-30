/** Readable names for the lead statuses (Prisma enum LeadStatus), as the status filter already names them. */
const LEAD_STATUS_LABELS: Record<string, string> = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  INTERESTED: 'Interested',
  DEMO_BOOKED: 'Demo Booked',
  DEMO_COMPLETED: 'Demo Completed',
  NEGOTIATION: 'Negotiation',
  NURTURE: 'Nurture',
  ENROLLED: 'Enrolled',
  PAID: 'Paid',
  NOT_INTERESTED: 'Not Interested',
  NO_RESPONSE: 'No Response',
  LOST: 'Lost',
  JUNK: 'Junk',
};

/** An unknown code still reads as words ("SOME_NEW_CODE" → "Some New Code") rather than as a raw code. */
export function leadStatusLabel(status: string | null | undefined): string {
  if (!status) return '-';
  return LEAD_STATUS_LABELS[status] ?? status.toLowerCase().split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

/** Statuses Sales may pick in Change Status. Demo Booked / Completed come from the demos; Paid is not a manual choice. */
export const MANUAL_LEAD_STATUSES: string[] = [
  'NEW', 'CONTACTED', 'INTERESTED', 'NEGOTIATION', 'NURTURE', 'ENROLLED', 'NOT_INTERESTED', 'NO_RESPONSE', 'LOST', 'JUNK',
];

/** A closed lead: no demo is booked for it, and its open demos can be cancelled with it. The API enforces the same list. */
export const CLOSED_LEAD_STATUSES: string[] = ['NOT_INTERESTED', 'LOST', 'JUNK'];

/** An enrolled lead is not archived, and a paid one is past enrolment. The API enforces the same rule. */
export function canArchiveLead(lead: { status?: string | null; isArchived?: boolean | null } | null | undefined): boolean {
  return Boolean(lead) && !lead?.isArchived && lead?.status !== 'ENROLLED' && lead?.status !== 'PAID';
}

export interface OpenDemo {
  id: string;
  businessId?: string | null;
  label: string;
  scheduledAt?: string | null;
}

/** The family's demos that are still to happen, soonest first. */
export function openDemosOf(
  lead: { students?: Array<{ firstName?: string | null; demos?: Array<any> | null }> | null } | null | undefined,
): OpenDemo[] {
  return (lead?.students ?? [])
    .flatMap((s) =>
      (s.demos ?? [])
        .filter((d) => d.status === 'SCHEDULED' || d.status === 'ASSIGNED')
        .map((d) => ({
          id: d.id,
          businessId: d.businessId,
          label: [s.firstName, d.subject?.name].filter(Boolean).join(', ') || 'Demo',
          scheduledAt: d.scheduledAt,
        })),
    )
    .sort((a, b) => new Date(a.scheduledAt ?? 0).getTime() - new Date(b.scheduledAt ?? 0).getTime());
}
