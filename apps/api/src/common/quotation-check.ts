import { Prisma } from '@prisma/client';

/** Who verifies quotations: the Sales Head and the CEO hold this. */
export const VERIFY_QUOTATION_PERMISSION = 'lead.reassign';

/** Where a quotation stands with the Sales Head. Null: no check is needed (older ones, and Mentoring's). */
export type HeadCheck = 'PENDING' | 'APPROVED' | 'REJECTED';

/** The Sales Head has not verified it, so it cannot be downloaded or go to Finance. */
export const needsHead = (q: { headCheck?: string | null }) => q.headCheck === 'PENDING' || q.headCheck === 'REJECTED';

/** The same rule for a query: nulls must be named, because SQL leaves them out of "not in". */
export const CLEARED_BY_HEAD = { OR: [{ headCheck: null }, { headCheck: 'APPROVED' }] } satisfies Prisma.QuotationWhereInput;
