/** The Sales Head follows their team on Staffs; the company employee list is not for them (owner decision 2026-12-29). */
export function maySeeEmployeeDirectory(user: { roles?: string[]; permissions?: string[] } | null | undefined): boolean {
  return !user?.roles?.includes('SALES_HEAD') || (user.permissions ?? []).some((p) => p === 'employee.read-all' || p === 'employee.update');
}
