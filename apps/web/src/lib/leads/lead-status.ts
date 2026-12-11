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
