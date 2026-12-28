import { performanceTeam, type TeamPerson } from './performance-team';

const p = (id: string, departmentId: string | null, over: Partial<TeamPerson> = {}): TeamPerson => ({ id, userId: `u-${id}`, firstName: id, lastName: '', departmentId, employmentStatus: 'ACTIVE', ...over });
const people = [p('head', 'sales'), p('noor', 'sales'), p('asha', 'sales'), p('gone', 'sales', { employmentStatus: 'TERMINATED' }), p('tutor', 'academics'), p('report', 'hr', { reportingManager: { id: 'head' } })];
const ids = (list: TeamPerson[]) => list.map((x) => x.id);

describe('who a department head can review', () => {
  it('is their department and direct reports, without themselves or people who left', () => {
    expect(ids(performanceTeam(people, 'u-head', false))).toEqual(['asha', 'noor', 'report']);
  });
  it('is everybody for HR, and nobody when the head has no staff record', () => {
    expect(ids(performanceTeam(people, 'u-hr', true))).toEqual(['asha', 'head', 'noor', 'report', 'tutor']);
    expect(performanceTeam(people, 'u-x', false)).toEqual([]);
    expect(performanceTeam([p('a', null), p('b', null)], 'u-a', false)).toEqual([]);
  });
});
