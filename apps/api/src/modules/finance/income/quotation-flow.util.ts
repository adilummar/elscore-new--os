import { InvoiceLineItemType, Prisma } from '@prisma/client';

import { PrismaTxClient } from '../../../common/prisma/prisma.service';

/** Why a quotation is not accepted. RETURNED stays with Finance; the others can be sent again. */
export type QuotationDecision = 'RETURNED' | 'REJECTED' | 'WITHDRAWN' | 'RESEND';

export interface QuotationLine {
  type: InvoiceLineItemType;
  description: string;
  quantity: number;
  unitAmount: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
}

const dec = (v: Prisma.Decimal | number | string | null | undefined) => new Prisma.Decimal(v ?? 0).toDecimalPlaces(2);

/**
 * The bill a quotation turns into: one tuition line per subject at the agreed price (the offer when there is
 * one), then the registration fee. The lines always add up to the amount the quotation asked for: amounts are
 * rounded per subject, so a stray cent goes on the last tuition line.
 */
export function billLinesFromQuotation(q: {
  totalAmountDue: Prisma.Decimal;
  registrationFee: Prisma.Decimal;
  lineItems: Array<{ subjectName: string; monthlyHours: Prisma.Decimal; normalMonthlyAmount: Prisma.Decimal; offerMonthlyAmount: Prisma.Decimal | null }>;
}): QuotationLine[] {
  const lines: QuotationLine[] = q.lineItems.map((l) => {
    const amount = dec(l.offerMonthlyAmount ?? l.normalMonthlyAmount);
    return {
      type: InvoiceLineItemType.TUITION,
      description: `${l.subjectName}: ${Number(l.monthlyHours)} h a month${l.offerMonthlyAmount !== null ? ' (offer)' : ''}`,
      quantity: 1,
      unitAmount: amount,
      totalAmount: amount,
    };
  });
  const fee = dec(q.registrationFee);
  const tuition = dec(q.totalAmountDue).sub(fee);
  const last = lines[lines.length - 1];
  if (last) {
    const stray = tuition.sub(lines.reduce((sum, l) => sum.add(l.totalAmount), new Prisma.Decimal(0)));
    if (!stray.isZero()) {
      last.unitAmount = last.unitAmount.add(stray);
      last.totalAmount = last.unitAmount;
    }
  }
  if (fee.gt(0)) {
    lines.push({ type: InvoiceLineItemType.REGISTRATION_FEE, description: 'Registration fee', quantity: 1, unitAmount: fee, totalAmount: fee });
  }
  return lines;
}

/** Splits what the parent paid into what the bill takes and what is over. */
export function splitExtra(paid: Prisma.Decimal, owed: Prisma.Decimal): { amount: Prisma.Decimal; extra: Prisma.Decimal | null } {
  return paid.gt(owed) ? { amount: owed, extra: paid.sub(owed) } : { amount: paid, extra: null };
}

/** The quotation is no longer with Finance and can be sent again. Used when its bill is cancelled. */
export async function releaseQuotation(tx: PrismaTxClient, quotationId: string, decision: Exclude<QuotationDecision, 'RETURNED'>, reason: string) {
  await tx.quotation.update({
    where: { id: quotationId },
    data: {
      sentToFinanceAt: null,
      sentToFinanceById: null,
      paymentScreenshotShared: false,
      financeAcceptedAt: null,
      financeAcceptedById: null,
      financeDecision: decision,
      financeDecisionReason: reason,
      financeDecisionAt: new Date(),
    },
  });
}
