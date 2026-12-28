/**
 * Lead stages that may get a quotation (owner decision 2026-12-14).
 * Keep in step with QuotationService.QUOTATION_LEAD_STATUSES in the API.
 */
export const QUOTATION_LEAD_STATUSES = ['DEMO_COMPLETED', 'NEGOTIATION', 'ENROLLED'] as const;

/** Earlier open stages, where a child with a completed demo may get one too (owner decision 2026-12-28). */
export const QUOTATION_AFTER_DEMO_LEAD_STATUSES = ['NEW', 'CONTACTED', 'INTERESTED', 'DEMO_BOOKED', 'NURTURE', 'NO_RESPONSE'] as const;

export function canGenerateQuotation(
  leadStatus: string | null | undefined,
  student?: { demos?: Array<{ status?: string | null }> | null } | null,
): boolean {
  if (!leadStatus) return false;
  if ((QUOTATION_LEAD_STATUSES as readonly string[]).includes(leadStatus)) return true;
  return (QUOTATION_AFTER_DEMO_LEAD_STATUSES as readonly string[]).includes(leadStatus) && (student?.demos ?? []).some((d) => d.status === 'COMPLETED');
}

export interface QuotationFlow {
  id?: string;
  sentToFinanceAt?: string | null;
  financeAcceptedAt?: string | null;
  registrationFee?: unknown;
  financeDecision?: 'RETURNED' | 'REJECTED' | 'WITHDRAWN' | 'RESEND' | null;
}

/**
 * Where a quotation stands. Sending it creates the bill and the payment; Finance verifying that payment
 * accepts it (owner decision 2026-12-22).
 */
export type QuotationState = 'NOT_SENT' | 'WAITING' | 'RETURNED' | 'REJECTED' | 'WITHDRAWN' | 'RESEND' | 'ACCEPTED';

export function quotationState(q: QuotationFlow): QuotationState {
  if (q.financeAcceptedAt) return 'ACCEPTED';
  if (q.sentToFinanceAt) return q.financeDecision === 'RETURNED' ? 'RETURNED' : 'WAITING';
  return q.financeDecision && q.financeDecision !== 'RETURNED' ? q.financeDecision : 'NOT_SENT';
}

export const QUOTATION_STATE_LABELS: Record<QuotationState, string> = {
  NOT_SENT: 'Not sent',
  WAITING: 'With Finance',
  RETURNED: 'Returned by Finance',
  REJECTED: 'Rejected by Finance',
  WITHDRAWN: 'Withdrawn',
  RESEND: 'Send again',
  ACCEPTED: 'Accepted',
};

/**
 * The first sale carries the registration fee, so only one of a student's quotations may be with Finance or
 * accepted at a time. A Mentor sends one per new payment, never one with the fee. The API enforces the same rules.
 */
export function canSendToFinance(
  quotation: QuotationFlow | null | undefined,
  canCreateQuotations: boolean,
  others: QuotationFlow[] = [],
  mentoring = false,
): boolean {
  if (!canCreateQuotations || !quotation || quotation.sentToFinanceAt) return false;
  if (mentoring) return Number(quotation.registrationFee ?? 0) === 0;
  return !others.some((o) => o !== quotation && o.id !== quotation.id && !!o.sentToFinanceAt);
}

/** Name of whoever sent the quotation to Finance: their employee name, else their email. */
export function senderName(sender: { email?: string | null; employee?: { firstName?: string | null; lastName?: string | null } | null } | null | undefined): string {
  const name = [sender?.employee?.firstName, sender?.employee?.lastName].filter(Boolean).join(' ').trim();
  return name || sender?.email || 'Unknown';
}

/** "First payment" when the quotation carries the registration fee; after handover Mentoring quotes only the monthly fee. */
export function amountDueLabel(registrationFee: unknown): string {
  return Number(registrationFee ?? 0) > 0 ? 'First payment' : 'Amount due';
}
