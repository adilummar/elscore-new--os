/** A phone box left with only the country code (for example "+971") holds no number. */
export function cleanPhone(phone: string | null | undefined): string {
  const value = (phone ?? '').trim();
  return /^\+\d{1,4}$/.test(value) ? '' : value;
}

/** Email is optional; when given it must look like an address. The API checks it again. */
export function emailError(email: string): string | null {
  const value = email.trim();
  return !value || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) ? null : 'Enter a valid email, for example name@gmail.com';
}

/**
 * Where a lead came from is Sales' to change: the lead's owner, or someone who reads every lead. The Demo team also edits the
 * family's details but the API refuses the source from them, so their form neither shows nor sends it.
 */
export function canChangeLeadSource(
  hasPermission: (code: string) => boolean,
  leadOwnerId: string | null | undefined,
  userId: string | null | undefined,
): boolean {
  return hasPermission('lead.read-all') || Boolean(userId && leadOwnerId === userId);
}
