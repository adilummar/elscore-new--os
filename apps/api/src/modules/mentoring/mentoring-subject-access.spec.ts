import { ForbiddenException } from '@nestjs/common';

import { MentoringAllocationService } from './mentoring-allocation.service';
import { TutorMatch, rankMatches } from './tutor-matching';

const perms = (...p: string[]) => new Set(p);
const activation = { currentMentorUserId: 'mentor-1' };

describe('who may add subjects, set the schedule and choose tutors', () => {
  const can = (userId: string, p?: ReadonlySet<string>) => () => MentoringAllocationService.assertCanManageSubjects(activation, userId, p);

  it('lets the assigned Mentor who holds stage work', () => {
    expect(can('mentor-1', perms('mentoring.stage.work'))).not.toThrow();
  });
  it('lets the Mentoring Head, who has department-wide access and allocation management', () => {
    expect(can('head-1', perms('mentoring.student.read-all', 'mentoring.allocation.manage'))).not.toThrow();
  });
  it('refuses another Mentor, even one who holds stage work', () => {
    expect(can('mentor-2', perms('mentoring.stage.work', 'mentoring.student.read-assigned'))).toThrow(ForbiddenException);
  });
  it('refuses the assigned person when they no longer hold stage work', () => {
    expect(can('mentor-1', perms('mentoring.student.read-assigned'))).toThrow(ForbiddenException);
  });
  it('refuses read-only department roles such as the CEO', () => {
    expect(can('ceo-1', perms('mentoring.student.read-all'))).toThrow(ForbiddenException);
  });
  it('keeps the older rule, the assigned Mentor only, when no permission list is passed', () => {
    expect(can('mentor-1')).not.toThrow();
    expect(can('head-1')).toThrow(ForbiddenException);
  });
});

describe('ranking two tutors who are both fully available', () => {
  const full = (n: number): TutorMatch => ({ tutorProfileId: 'x', verdict: 'FULL', availableCount: n, total: n, sessions: [], ineligible: null, canAssign: true } as unknown as TutorMatch);
  const partial: TutorMatch = { tutorProfileId: 'x', verdict: 'PARTIAL', availableCount: 1, total: 2, sessions: [], ineligible: null, canAssign: false } as unknown as TutorMatch;

  it('puts the tutor with fewer students first, then the more experienced, then by name', () => {
    const order = rankMatches([
      { name: 'Zed', match: full(2), load: 1, experience: 9 },
      { name: 'Ana', match: full(2), load: 3, experience: 12 },
      { name: 'Bo', match: full(2), load: 1, experience: 4 },
      { name: 'Cy', match: full(2), load: 1, experience: 9 },
    ]).map((x) => x.name);
    expect(order).toEqual(['Cy', 'Zed', 'Bo', 'Ana']);
  });

  it('still puts availability before load or experience', () => {
    const order = rankMatches([
      { name: 'Light', match: partial, load: 0, experience: 20 },
      { name: 'Busy', match: full(2), load: 9, experience: 1 },
    ]).map((x) => x.name);
    expect(order).toEqual(['Busy', 'Light']);
  });
});
