/** Initial contact SLA, in working minutes. A lead that has waited at least this long, still NEW and never contacted, is delayed. */
export const INITIAL_CONTACT_SLA_MINUTES = 15;

/** Counted by the server, in working minutes. */
export function overdueLabel(minutes: number): string {
  return `${minutes} min overdue`;
}

export function assigneeLabel(
  user:
    | {
        email?: string | null;
        employee?: { firstName?: string | null; lastName?: string | null } | null;
      }
    | null
    | undefined,
): string {
  if (!user) return 'Unassigned';
  const first = user.employee?.firstName?.trim();
  if (first) {
    const last = user.employee?.lastName?.trim();
    return last ? `${first} ${last}` : first;
  }
  return user.email || 'Unassigned';
}
