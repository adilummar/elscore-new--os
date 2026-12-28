export interface TeamPerson {
  id: string; userId?: string | null; firstName: string; lastName: string; jobTitle?: string | null; departmentId?: string | null;
  reportingManager?: { id: string } | null; reportingManagerId?: string | null; employmentStatus?: string;
}

const GONE = ['TERMINATED', 'INACTIVE'];

/**
 * Who a review, goal or improvement plan can be made for. HR and the CEO pick anybody; a department head picks from
 * their own department and the people who report to them. Nobody picks themselves. The API enforces the same rule.
 */
export function performanceTeam(people: TeamPerson[], viewerUserId: string | undefined, wholeCompany: boolean): TeamPerson[] {
  const me = people.find((p) => p.userId && p.userId === viewerUserId);
  return people
    .filter((p) => p !== me && !GONE.includes(p.employmentStatus ?? ''))
    .filter((p) => wholeCompany || (!!me && ((!!me.departmentId && p.departmentId === me.departmentId) || (p.reportingManager?.id ?? p.reportingManagerId) === me.id)))
    .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));
}
