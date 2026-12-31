import { CollectionNoteType, ContactOutcome, InvoiceStatus, Prisma, VerificationStatus } from '@prisma/client';

/** The newest contact with the family about a bill. */
export const LAST_CONTACT = {
  where: { type: CollectionNoteType.CONTACT },
  orderBy: { createdAt: 'desc' },
  take: 1,
  select: { outcome: true, nextFollowUpDate: true, notes: true, createdAt: true },
} satisfies Prisma.Invoice$collectionFollowUpsArgs;

export interface NextStep {
  /** PAY: the parent pays on this day. CALL: nobody answered, call again on this day. */
  step: 'PAY' | 'CALL';
  date: Date;
}

/** What to do next about the rest of a bill, and on which day. */
export function nextStep(bill: { dueDate: Date | null; collectionFollowUps: Array<{ outcome: ContactOutcome | null; nextFollowUpDate: Date | null }> }): NextStep | null {
  const last = bill.collectionFollowUps[0];
  if (last?.outcome === ContactOutcome.NO_ANSWER && last.nextFollowUpDate) return { step: 'CALL', date: last.nextFollowUpDate };
  return bill.dueDate ? { step: 'PAY', date: bill.dueDate } : null;
}

/** Quotation bills with money left to collect, whose day may have come. Money on its way through Finance is not chased. */
export function restToCollect(today: Date) {
  return {
    quotationId: { not: null },
    status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] },
    outstanding: { gt: 0 },
    OR: [
      { dueDate: { lte: today } },
      { collectionFollowUps: { some: { type: CollectionNoteType.CONTACT, outcome: ContactOutcome.NO_ANSWER, nextFollowUpDate: { lte: today } } } },
    ],
    paymentSubmissions: { none: { verification: { in: [VerificationStatus.PENDING_VERIFICATION, VerificationStatus.RETURNED] } } },
  } satisfies Prisma.InvoiceWhereInput;
}
