import { Currency } from '@prisma/client';

import { PrismaTxClient } from '../../common/prisma/prisma.service';
import { CLEARED_BY_HEAD } from '../../common/quotation-check';

export const OFFER_DURATIONS = ['EVERY_MONTH', 'ONCE'] as const;
export type OfferDuration = (typeof OFFER_DURATIONS)[number];

/** What one subject was quoted at before. Staff only: nothing here goes on the PDF. */
export interface PastRate {
  rate: number;
  normalRate: number;
  offered: boolean;
  /** Null for an offer made before staff chose how long it lasts. */
  duration: OfferDuration | null;
  reason: string | null;
  quotationNumber: string;
  date: Date;
}

export interface SubjectRates {
  /** The offer that goes on every month until someone changes it. */
  agreed: PastRate | null;
  /** The newest quotation the Sales Head did not hold back, whatever the offer was. */
  last: PastRate | null;
}

export interface FamilyRate extends PastRate {
  studentId: string;
  studentName: string;
  subjectId: string;
  subjectName: string;
  gradeName: string;
}

export interface KnownRates {
  subjects: Record<string, SubjectRates>;
  /** Offers the brothers and sisters have. */
  family: FamilyRate[];
}

interface PastQuotation {
  studentId: string;
  studentName: string;
  quotationNumber: string;
  quotationDate: Date;
  sentToFinanceAt: Date | null;
  headCheck: string | null;
  rateChanged: boolean;
  offerReason: string | null;
  lineItems: Array<{ subjectId: string; subjectName: string; gradeName: string; originalHourlyRate: unknown; appliedOfferHourlyRate: unknown; offerDuration: string | null }>;
}

export const sameRate = (a: number, b: number) => a.toFixed(2) === b.toFixed(2);

/** A price counts as agreed once the parent paid on it, or once the Sales Head approved the change. */
const settles = (q: PastQuotation) => q.sentToFinanceAt !== null || (q.rateChanged && q.headCheck === 'APPROVED');

/** Newest quotation first. */
export function ratesFrom(quotations: PastQuotation[], studentId: string): KnownRates {
  const subjects: Record<string, SubjectRates> = {};
  const settled = new Set<string>();
  const family = new Map<string, FamilyRate>();
  const seen = new Set<string>();

  for (const q of quotations) {
    for (const l of q.lineItems) {
      const normalRate = Number(l.originalHourlyRate);
      const offer = Number(l.appliedOfferHourlyRate ?? 0);
      const past: PastRate = {
        rate: offer > 0 ? offer : normalRate,
        normalRate,
        offered: offer > 0,
        duration: offer > 0 ? (l.offerDuration as OfferDuration | null) : null,
        reason: offer > 0 ? q.offerReason : null,
        quotationNumber: q.quotationNumber,
        date: q.quotationDate,
      };

      if (q.studentId !== studentId) {
        const key = `${q.studentId}:${l.subjectId}`;
        if (!seen.has(key) && past.offered) {
          family.set(key, { ...past, studentId: q.studentId, studentName: q.studentName, subjectId: l.subjectId, subjectName: l.subjectName, gradeName: l.gradeName });
        }
        seen.add(key);
        continue;
      }

      const known = (subjects[l.subjectId] ??= { agreed: null, last: null });
      known.last ??= past;
      // A one-time offer does not touch the rate that was agreed before it.
      if (settled.has(l.subjectId) || !settles(q) || past.duration === 'ONCE') continue;
      settled.add(l.subjectId);
      if (past.duration === 'EVERY_MONTH') known.agreed = past;
    }
  }
  return { subjects, family: [...family.values()] };
}

export async function loadRates(
  client: Pick<PrismaTxClient, 'quotation'>,
  student: { id: string; leadId: string },
  currency: Currency,
  /** The quotation being edited is not its own past. */
  exceptId?: string,
): Promise<KnownRates> {
  const rows = await client.quotation.findMany({
    where: { leadId: student.leadId, currency, ...CLEARED_BY_HEAD, ...(exceptId ? { id: { not: exceptId } } : {}) },
    orderBy: [{ quotationDate: 'desc' }, { createdAt: 'desc' }],
    select: {
      studentId: true, studentName: true, quotationNumber: true, quotationDate: true, sentToFinanceAt: true, headCheck: true, rateChanged: true, offerReason: true,
      lineItems: { select: { subjectId: true, subjectName: true, gradeName: true, originalHourlyRate: true, appliedOfferHourlyRate: true, offerDuration: true } },
    },
  });
  return ratesFrom(rows, student.id);
}

/** Compares one subject's price now with what was agreed. */
export function compareRate(known: SubjectRates | undefined, now: { normalRate: number; offer: number | null }, afterFirstSale: boolean) {
  const rate = now.offer ?? now.normalRate;
  // An agreed rate at or above today's normal rate gives the family nothing.
  const agreed = known?.agreed && known.agreed.rate < now.normalRate ? known.agreed : null;
  const kept = agreed !== null && sameRate(agreed.rate, rate);
  const last = known?.last && known.last.duration !== 'ONCE' ? known.last : null;
  const changed = agreed
    ? !kept
    // After enrolment nobody else looks at a Mentor's offer, so one the family did not have before is a change too.
    : afterFirstSale && now.offer !== null && !(last && sameRate(last.rate, now.offer));
  return { agreed, kept, changed, newOffer: now.offer !== null && !kept };
}
