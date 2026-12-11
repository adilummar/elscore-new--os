import { CollectionStatus, InvoiceStatus, Prisma } from '@prisma/client';

import { PrismaTxClient } from '../../../common/prisma/prisma.service';
import { businessToday } from '../business-day';

export type PaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE' | 'CANCELLED';

const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/**
 * Payment status is never typed by anyone: it comes from verified collections and the due date.
 * Overdue wins over partially paid (the docs list Overdue as "due date passed, amount remains").
 */
export function paymentStatusOf(
  bill: { status: InvoiceStatus; total: Prisma.Decimal; amountPaid: Prisma.Decimal; dueDate: Date | null },
  today: Date = businessToday(),
): PaymentStatus {
  if (bill.status === InvoiceStatus.VOIDED) return 'CANCELLED';
  const outstanding = bill.total.sub(bill.amountPaid);
  if (outstanding.lte(0)) return 'PAID';
  if (bill.dueDate && startOfUtcDay(bill.dueDate) < startOfUtcDay(today)) return 'OVERDUE';
  return bill.amountPaid.gt(0) ? 'PARTIALLY_PAID' : 'UNPAID';
}

/** First day of the month of the given date or "yyyy-mm" text. */
export function firstOfMonth(value: string): Date {
  const d = /^\d{4}-\d{2}$/.test(value) ? new Date(`${value}-01T00:00:00Z`) : new Date(value);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

/**
 * Brings the bill's cached amounts in line with its verified collections, which are the source of truth.
 * Call inside the same transaction as any collection change, after locking the bill row.
 */
export async function recomputeBill(tx: PrismaTxClient, invoiceId: string) {
  const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  const paid = await tx.collection.aggregate({
    where: { invoiceId, status: CollectionStatus.POSTED },
    _sum: { amount: true },
  });
  const amountPaid = paid._sum.amount ?? new Prisma.Decimal(0);
  const outstanding = invoice.total.sub(amountPaid);

  let status = invoice.status;
  if (status !== InvoiceStatus.VOIDED) {
    status = outstanding.lte(0) ? InvoiceStatus.PAID : amountPaid.gt(0) ? InvoiceStatus.PARTIALLY_PAID : InvoiceStatus.ISSUED;
  }
  return tx.invoice.update({
    where: { id: invoiceId },
    data: { amountPaid, outstanding: outstanding.lt(0) ? new Prisma.Decimal(0) : outstanding, status },
  });
}

/** Locks the bill row for the rest of the transaction so two verifications cannot both pass the balance check. */
export async function lockBill(tx: PrismaTxClient, invoiceId: string) {
  await tx.$queryRaw`SELECT "id" FROM "invoices" WHERE "id" = ${invoiceId} FOR UPDATE`;
}
