import { BillSourceDepartment, Prisma } from '@prisma/client';

const DEPARTMENTS = [BillSourceDepartment.SALES, BillSourceDepartment.ACADEMICS];
/** Reading a department's bills is what makes someone its head here. */
export const HEAD_PERMISSION: Record<BillSourceDepartment, string> = { SALES: 'finance.bill.read.sales', ACADEMICS: 'finance.bill.read.academics' };

export interface ReceivableAccess {
  userId: string;
  readAll: boolean;
  work: boolean;
  assign: boolean;
  /** Departments this person heads: they see what their department still has to collect and pick who follows it up. */
  heads: BillSourceDepartment[];
}

export function receivableAccess(userId: string, perms: ReadonlySet<string>): ReceivableAccess {
  const assign = perms.has('finance.receivable.assign');
  return {
    userId,
    readAll: perms.has('finance.receivable.read'),
    work: perms.has('finance.receivable.work'),
    assign,
    heads: assign ? DEPARTMENTS.filter((d) => perms.has(HEAD_PERMISSION[d])) : [],
  };
}

/** What is needed to tell whose student it is. */
export const OWNER_SELECT = {
  lead: { select: { firstName: true, lastName: true, assignedToUserId: true } },
  mentoringActivation: { select: { currentMentorUserId: true, status: true } },
} satisfies Prisma.StudentSelect;

interface Owned {
  lead: { assignedToUserId: string | null };
  mentoringActivation: { currentMentorUserId: string | null; status: string } | null;
}

/** A student belongs to the Sales person who has the lead, and to the current Mentor (owner decision 2027-01-01). */
export function isOwnStudent(userId: string, s: Owned): boolean {
  return s.lead.assignedToUserId === userId || (s.mentoringActivation?.currentMentorUserId === userId && s.mentoringActivation.status !== 'CANCELLED');
}

/** The same rule for a query. */
export const ownStudents = (userId: string): Prisma.StudentWhereInput => ({
  OR: [{ lead: { assignedToUserId: userId } }, { mentoringActivation: { currentMentorUserId: userId, status: { not: 'CANCELLED' } } }],
});

export interface BillHours { billed: string; paid: string; pending: string }

/**
 * A bill's hours next to its money: billed 30, paid 10, pending 20. The registration fee is paid first, the same as on the
 * Mentoring Payment tab, so it is taken off both sides. Null when the bill has no hours or no tuition to share out.
 */
export function billHours(bill: { hoursPurchased: Prisma.Decimal | null; total: Prisma.Decimal; amountPaid: Prisma.Decimal }, registrationFee: Prisma.Decimal): BillHours | null {
  const tuition = bill.total.sub(registrationFee);
  if (!bill.hoursPurchased || bill.hoursPurchased.lte(0) || tuition.lte(0)) return null;
  const paidPart = Prisma.Decimal.min(Prisma.Decimal.max(bill.amountPaid.sub(registrationFee), 0), tuition).div(tuition);
  const paid = bill.hoursPurchased.mul(paidPart).toDecimalPlaces(2);
  return { billed: bill.hoursPurchased.toFixed(2), paid: paid.toFixed(2), pending: bill.hoursPurchased.sub(paid).toFixed(2) };
}
