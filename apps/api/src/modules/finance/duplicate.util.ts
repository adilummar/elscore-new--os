import { ConflictException } from '@nestjs/common';
import { BillType, CollectionStatus, Currency, InvoiceStatus, Prisma, VerificationStatus } from '@prisma/client';

import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';

/** The form shows the message with a tick box, then sends the same request again with confirmDuplicate. */
export const POSSIBLE_DUPLICATE = 'POSSIBLE_DUPLICATE';

export function possibleDuplicate(message: string) {
  return new ConflictException({ code: POSSIBLE_DUPLICATE, message });
}

const DAY_MS = 24 * 60 * 60 * 1000;
const day = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const same = (a: string | null | undefined, b: string | null | undefined) => !!a?.trim() && a.trim().toLowerCase() === b?.trim().toLowerCase();

/**
 * A bank reference without its spaces, dashes and capitals. Null when it has no digit: "cash" or "paid by hand"
 * does not identify one transfer.
 */
export function bankReferenceKey(reference: string | null | undefined): string | null {
  const key = (reference ?? '').toLowerCase().replace(/[\s\-_/.#:]/g, '');
  return /\d/.test(key) ? key : null;
}

// ── Payments on one bill ─────────────────────────────────────────────────────

export interface PaymentFacts {
  businessId: string;
  amountReceived: Prisma.Decimal;
  extraReceived: Prisma.Decimal | null;
  transactionReference: string | null;
  evidenceUrl: string | null;
}

const paidByParent = (p: Pick<PaymentFacts, 'amountReceived' | 'extraReceived'>) => p.amountReceived.add(p.extraReceived ?? 0);

/** Two payments on the same bill that look like one payment entered twice. */
export function looksLikeSamePayment(a: Omit<PaymentFacts, 'businessId'>, b: Omit<PaymentFacts, 'businessId'>): boolean {
  const ref = bankReferenceKey(a.transactionReference);
  return (ref !== null && ref === bankReferenceKey(b.transactionReference)) || same(a.evidenceUrl, b.evidenceUrl) || paidByParent(a).equals(paidByParent(b));
}

/** Payments that still count: not rejected, and not verified and then reversed. */
export const LIVE_PAYMENT: Prisma.PaymentSubmissionWhereInput = {
  verification: { not: VerificationStatus.REJECTED },
  OR: [{ collection: { is: null } }, { collection: { is: { status: CollectionStatus.POSTED } } }],
};

/**
 * One payment is not entered twice on a bill. The same bank reference is refused; the same amount or the same
 * proof is asked about, because a parent can really pay two equal parts. Call with the bill locked.
 */
export async function assertNotSamePayment(
  tx: PrismaTxClient,
  billId: string,
  payment: { paid: Prisma.Decimal; transactionReference?: string; evidenceUrl?: string; confirmed?: boolean; exceptId?: string },
) {
  const others = await tx.paymentSubmission.findMany({
    where: { invoiceId: billId, ...LIVE_PAYMENT, ...(payment.exceptId ? { id: { not: payment.exceptId } } : {}) },
    orderBy: { submittedAt: 'asc' },
  });
  const ref = bankReferenceKey(payment.transactionReference);
  const sameRef = ref === null ? undefined : others.find((o) => o.verification !== VerificationStatus.RETURNED && bankReferenceKey(o.transactionReference) === ref);
  if (sameRef) {
    throw new ConflictException(`${sameRef.businessId} on this bill already has the reference ${sameRef.transactionReference?.trim()}. One bank payment is entered only once.`);
  }
  if (payment.confirmed) return;
  const entered = {
    amountReceived: payment.paid,
    extraReceived: null,
    transactionReference: payment.transactionReference ?? null,
    evidenceUrl: payment.evidenceUrl ?? null,
  };
  const alike = others.find((o) => looksLikeSamePayment(entered, o));
  if (!alike) return;
  const what = `${alike.businessId} for ${alike.currency} ${paidByParent(alike).toFixed(2)}, paid on ${day(alike.paymentDate)}, is already on this bill`;
  throw possibleDuplicate(
    alike.verification === VerificationStatus.RETURNED
      ? `${what}. Finance sent it back to be corrected. If this is the same payment, correct that one instead.`
      : `${what}. It looks like the same payment.`,
  );
}

// ── Bills for one student ────────────────────────────────────────────────────

/** Locks the student so two people cannot both make the same bill at the same moment. */
export async function lockStudent(tx: PrismaTxClient, studentId: string) {
  await tx.$queryRaw`SELECT "id" FROM "students" WHERE "id" = ${studentId} FOR UPDATE`;
}

/**
 * Asks before a second bill for what looks like the same thing: another first sale, another bill for the same
 * month, or the same extra hours within a month. Call with the student locked.
 */
export async function assertNotSameBill(
  tx: PrismaTxClient,
  bill: { studentId: string; billType: BillType; billingMonth: Date | null; total: Prisma.Decimal; hours: Prisma.Decimal | null; confirmed?: boolean },
) {
  if (bill.confirmed) return;
  const alike: Prisma.InvoiceWhereInput[] = [];
  if (bill.billType === BillType.NEW_SALE) alike.push({ billType: BillType.NEW_SALE });
  if (bill.billType === BillType.RECURRING_TUITION && bill.billingMonth) {
    const nextMonth = new Date(Date.UTC(bill.billingMonth.getUTCFullYear(), bill.billingMonth.getUTCMonth() + 1, 1));
    // The first sale includes the first month, so a monthly bill for that same month may charge it again.
    alike.push({ billType: BillType.RECURRING_TUITION, billingMonth: bill.billingMonth }, { billType: BillType.NEW_SALE, createdAt: { gte: bill.billingMonth, lt: nextMonth } });
  }
  if (bill.billType === BillType.ADDITIONAL_HOURS) {
    alike.push({
      billType: BillType.ADDITIONAL_HOURS,
      createdAt: { gte: new Date(Date.now() - 31 * DAY_MS) },
      OR: [{ total: bill.total }, ...(bill.hours ? [{ hoursPurchased: bill.hours }] : [])],
    });
  }
  if (alike.length === 0) return;
  const found = await tx.invoice.findFirst({
    where: { studentId: bill.studentId, status: { not: InvoiceStatus.VOIDED }, OR: alike },
    orderBy: { createdAt: 'desc' },
    select: { businessId: true, productName: true, currency: true, total: true, createdAt: true },
  });
  if (!found) return;
  throw possibleDuplicate(
    `This student already has ${found.businessId}${found.productName ? ` (${found.productName})` : ''} for ${found.currency} ${found.total.toFixed(2)}, made on ${day(found.createdAt)}. It may be for the same thing.`,
  );
}

// ── Expenses ─────────────────────────────────────────────────────────────────

/** Below a month apart, so monthly rent or salary is never asked about. */
const EXPENSE_DAYS = 20;

export interface ExpenseFacts {
  id?: string;
  amount: Prisma.Decimal;
  currency: Currency;
  expenseDate: Date;
  category: string;
  description: string;
  payeeName: string | null;
  evidenceUrl: string | null;
}

/** Same amount, close dates, and the same payee or description; or the same amount with the same invoice attached. */
export async function similarExpenses(db: PrismaTxClient | PrismaService, e: ExpenseFacts) {
  const rows = await db.expense.findMany({
    where: {
      ...(e.id ? { id: { not: e.id } } : {}),
      amount: e.amount,
      currency: e.currency,
      cancelledAt: null,
      verification: { not: VerificationStatus.REJECTED },
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  return rows.filter((o) => {
    if (same(o.evidenceUrl, e.evidenceUrl)) return true;
    if (Math.abs(o.expenseDate.getTime() - e.expenseDate.getTime()) > EXPENSE_DAYS * DAY_MS) return false;
    const payeeMissing = !o.payeeName?.trim() || !e.payeeName?.trim();
    return same(o.payeeName, e.payeeName) || same(o.description, e.description) || (payeeMissing && o.category === e.category);
  });
}

/** One at a time per amount, so the same expense typed by two people at once is still noticed. */
export async function lockExpenseAmount(tx: PrismaTxClient, currency: Currency, amount: Prisma.Decimal) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`expense:${currency}:${amount.toFixed(2)}`}))`;
}

export const describeExpense = (e: { businessId: string; description: string; payeeName: string | null; currency: Currency; amount: Prisma.Decimal; expenseDate: Date }) =>
  `${e.businessId} (${e.description}${e.payeeName ? `, ${e.payeeName}` : ''}) for ${e.currency} ${e.amount.toFixed(2)} on ${day(e.expenseDate)}`;
