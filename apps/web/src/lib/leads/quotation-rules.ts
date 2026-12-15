/**
 * Lead stages that may get a quotation (owner decision 2026-12-14).
 * Keep in step with QuotationService.QUOTATION_LEAD_STATUSES in the API.
 */
export const QUOTATION_LEAD_STATUSES = ['DEMO_COMPLETED', 'NEGOTIATION', 'ENROLLED'] as const;

export function canGenerateQuotation(leadStatus: string | null | undefined): boolean {
  return !!leadStatus && (QUOTATION_LEAD_STATUSES as readonly string[]).includes(leadStatus);
}

/**
 * Send to Finance (owner decision 2026-12-14): Sales picks which quotations Finance sees.
 * Several per student may be sent; once sent it cannot be undone.
 */
export function canSendToFinance(quotation: { sentToFinanceAt?: string | null } | null | undefined, canCreateQuotations: boolean): boolean {
  return canCreateQuotations && !!quotation && !quotation.sentToFinanceAt;
}

/** Name of whoever sent the quotation to Finance: their employee name, else their email. */
export function senderName(sender: { email?: string | null; employee?: { firstName?: string | null; lastName?: string | null } | null } | null | undefined): string {
  const name = [sender?.employee?.firstName, sender?.employee?.lastName].filter(Boolean).join(' ').trim();
  return name || sender?.email || 'Unknown';
}

/**
 * Finance accepts a sent quotation after checking the payment screenshot (owner decision 2026-12-15).
 * Only quotations sent to Finance and not accepted yet can be accepted; it cannot be undone.
 */
export function canFinanceAccept(
  quotation: { sentToFinanceAt?: string | null; financeAcceptedAt?: string | null } | null | undefined,
  canAccept: boolean,
): boolean {
  return canAccept && !!quotation?.sentToFinanceAt && !quotation.financeAcceptedAt;
}

/** "First payment" when the quotation carries the registration fee; after handover Mentoring quotes only the monthly fee. */
export function amountDueLabel(registrationFee: unknown): string {
  return Number(registrationFee ?? 0) > 0 ? 'First payment' : 'Amount due';
}
