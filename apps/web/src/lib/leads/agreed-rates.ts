/** What a child and the brothers and sisters were quoted before. Staff only: none of it goes on the quotation PDF. */
export type OfferDuration = 'EVERY_MONTH' | 'ONCE';
export const OFFER_DURATION_LABELS: Record<OfferDuration, string> = { EVERY_MONTH: 'Every month', ONCE: 'This quotation only' };

export interface PastRate {
  rate: number;
  normalRate: number;
  offered: boolean;
  duration: OfferDuration | null;
  reason: string | null;
  quotationNumber: string;
  date: string;
}
export interface FamilyRate extends PastRate {
  studentId: string;
  studentName: string;
  subjectId: string;
  subjectName: string;
  gradeName: string;
}
export interface KnownRates {
  subjects: Record<string, { agreed: PastRate | null; last: PastRate | null }>;
  family: FamilyRate[];
}

/** The agreed rates to start a new quotation with, for the subjects on it. */
export function startingOffers(rates: KnownRates, subjectIds: string[]): Record<string, string> {
  return Object.fromEntries(subjectIds.flatMap((id) => {
    const agreed = rates.subjects[id]?.agreed;
    return agreed ? [[id, String(agreed.rate)]] : [];
  }));
}

/** The family's offers for the same subject; when there are none, their other offers. */
export function familyOffers(rates: KnownRates, subjectId: string): FamilyRate[] {
  const same = rates.family.filter((f) => f.subjectId === subjectId);
  return (same.length > 0 ? same : rates.family).slice(0, 3);
}
