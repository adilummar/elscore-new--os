import { MentoringHandoverService } from './mentoring-handover.service';

const at = new Date('2026-12-10T09:00:00Z');

function service(currentMentorUserId: string | null) {
  const findMany = jest.fn().mockResolvedValue([
    {
      id: 'stu-1', businessId: 'STU-0001', firstName: 'Reon', lastName: 'Sharath', enrollmentState: 'ENROLLED', _count: { requirements: 2 },
      enrollmentHandover: { id: 'ho-1', status: 'COMPLETED', completedAt: at, missingFields: [], lastError: null, activation: { id: 'act-1', status: 'ACTIVATION_IN_PROGRESS', currentStage: 2, currentMentorUserId } },
    },
  ]);
  const employees = jest.fn().mockResolvedValue([{ userId: 'mentor-1', firstName: 'Nisha', lastName: 'Rao' }]);
  const groupBy = jest.fn().mockResolvedValue([{ activationId: 'act-1', _count: { _all: 12 } }]);
  const prisma = { student: { findMany }, employee: { findMany: employees }, mentoringClassSession: { groupBy } };
  return { svc: new MentoringHandoverService(prisma as any, {} as any, {} as any), findMany, employees, groupBy };
}

describe('what Sales sees of an enrolled child', () => {
  it('names the Mentor and counts only the classes the Mentor verified as held', async () => {
    const { svc, groupBy } = service('mentor-1');
    const [row] = await svc.getStatusForLead('lead-1');
    expect(row.handover?.activation).toEqual({ id: 'act-1', status: 'ACTIVATION_IN_PROGRESS', currentStage: 2, mentorName: 'Nisha Rao', classesDone: 12, unpaidStart: null });
    expect(groupBy.mock.calls[0][0].where).toEqual({ activationId: { in: ['act-1'] }, status: 'VERIFIED', verifiedMinutes: { gt: 0 } });
  });

  it('is not sent what the Mentor learned from the parents (owner request 2026-12-28), and looks up no names without a Mentor', async () => {
    const { svc, findMany, employees } = service(null);
    const [row] = await svc.getStatusForLead('lead-1');
    expect(row.handover).not.toHaveProperty('mentorNotes');
    expect(findMany.mock.calls[0][0].select.enrollmentHandover.select).not.toHaveProperty('fields');
    expect(employees).not.toHaveBeenCalled();
  });
});
