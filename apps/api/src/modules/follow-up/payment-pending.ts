import { InvoiceStatus, Prisma } from '@prisma/client';

import { FIRST_SALE_OPEN } from '../mentoring/unpaid-start';

type Db = {
  invoice: { findMany(args: Prisma.InvoiceFindManyArgs): Promise<unknown[]> };
  enrollmentHandover: { findMany(args: Prisma.EnrollmentHandoverFindManyArgs): Promise<unknown[]> };
};

/**
 * The leads whose family still has something to pay: a bill, or a child enrolled before any payment. After enrolment
 * this is the only reason Sales follows up (owner decision 2026-12-30). A payment Finance has not verified yet still
 * counts as pending.
 */
export async function leadsWithPaymentPending(db: Db, leadIds: string[]): Promise<Set<string>> {
  if (leadIds.length === 0) return new Set();
  const [bills, unpaid] = (await Promise.all([
    db.invoice.findMany({
      where: {
        status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] },
        outstanding: { gt: 0 },
        student: { leadId: { in: leadIds } },
      },
      select: { student: { select: { leadId: true } } },
    }),
    db.enrollmentHandover.findMany({ where: { leadId: { in: leadIds }, ...FIRST_SALE_OPEN }, select: { leadId: true } }),
  ])) as [Array<{ student: { leadId: string } }>, Array<{ leadId: string }>];
  return new Set([...bills.map((b) => b.student.leadId), ...unpaid.map((u) => u.leadId)]);
}
