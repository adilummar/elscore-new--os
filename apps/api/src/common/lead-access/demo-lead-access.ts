import { Prisma } from '@prisma/client';

/**
 * Sales and the Demo team both work on a family's details until the student is handed over to Mentoring
 * (owner decision 2026-12-10). This permission gives the Demo team that access:
 * - with `demo.read_all` (Demo Head, Demo Admin): every lead that has a demo;
 * - otherwise (Demo Coordinator): the leads where they coordinate at least one demo.
 * Sales keeps its own rule (the lead's owner, or `lead.read-all`).
 */
export const DEMO_LEAD_WORK_PERMISSION = 'lead.work.demo';

export function demoTeamLeadWhere(userId: string, permissions: ReadonlySet<string>): Prisma.LeadWhereInput | null {
  if (!permissions.has(DEMO_LEAD_WORK_PERMISSION)) return null;
  if (permissions.has('demo.read_all')) return { demoBookings: { some: {} } };
  return { demoBookings: { some: { coordinatorId: userId } } };
}

type LeadCounter = { lead: { count(args: { where: Prisma.LeadWhereInput }): Promise<number> } };

export async function demoTeamWorksOnLead(
  db: LeadCounter,
  leadId: string,
  userId: string,
  permissions: ReadonlySet<string>,
): Promise<boolean> {
  const where = demoTeamLeadWhere(userId, permissions);
  if (!where) return false;
  return (await db.lead.count({ where: { AND: [{ id: leadId }, where] } })) > 0;
}
