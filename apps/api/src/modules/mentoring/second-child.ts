import { PrismaTxClient } from '../../common/prisma/prisma.service';

/** The Sales Head and the CEO hold this; it decides who may skip a demo or remove a fee for a second child. */
export const FAMILY_EXCEPTION_PERMISSION = 'lead.reassign';

/**
 * A child who is not enrolled yet, in a family where a brother or sister already is (owner decision 2026-12-23).
 * The lead stays Enrolled for the first child, so the lead status says nothing about this one.
 */
export async function isNewChildOfEnrolledFamily(client: Pick<PrismaTxClient, 'enrollmentHandover'>, leadId: string, studentId: string): Promise<boolean> {
  const enrolled = await client.enrollmentHandover.findMany({ where: { leadId }, select: { studentId: true } });
  return enrolled.length > 0 && !enrolled.some((h) => h.studentId === studentId);
}

/**
 * The subjects of an enrolled child that were added after the enrolment. Only these can still get a demo, and it is
 * optional (owner decision 2026-12-28). Empty for a child who is not enrolled.
 */
export async function subjectsAddedAfterEnrolment(client: Pick<PrismaTxClient, 'enrollmentHandover' | 'requirement'>, studentId: string): Promise<Set<string>> {
  const handover = await client.enrollmentHandover.findUnique({ where: { studentId }, select: { createdAt: true } });
  if (!handover) return new Set();
  const added = await client.requirement.findMany({ where: { studentId, removedAt: null, createdAt: { gt: handover.createdAt } }, select: { id: true } });
  return new Set(added.map((r) => r.id));
}

/** The family pays, or was quoted, the registration fee for another child, so it may be removed for this one. */
export async function familyHasFeeForAnotherChild(client: Pick<PrismaTxClient, 'enrollmentHandover' | 'quotation'>, leadId: string, studentId: string): Promise<boolean> {
  if (await isNewChildOfEnrolledFamily(client, leadId, studentId)) return true;
  return (await client.quotation.count({ where: { leadId, studentId: { not: studentId }, registrationFee: { gt: 0 } } })) > 0;
}
