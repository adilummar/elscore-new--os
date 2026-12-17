/**
 * Lead stages that may get a quotation (owner decision 2026-12-14).
 * Keep in step with QuotationService.QUOTATION_LEAD_STATUSES in the API.
 */
export const QUOTATION_LEAD_STATUSES = ['DEMO_COMPLETED', 'NEGOTIATION', 'ENROLLED'] as const;

export function canGenerateQuotation(leadStatus: string | null | undefined): boolean {
  return !!leadStatus && (QUOTATION_LEAD_STATUSES as readonly string[]).includes(leadStatus);
}
