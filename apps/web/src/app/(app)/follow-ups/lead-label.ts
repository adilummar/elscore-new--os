/** Leads can be captured without a name, so fall back to the phone number or lead ID. */
export function leadLabel(lead: any): string {
  const name = [lead?.firstName, lead?.lastName].filter(Boolean).join(' ').trim();
  return name || lead?.primaryPhone || lead?.businessId || 'Unnamed lead';
}
