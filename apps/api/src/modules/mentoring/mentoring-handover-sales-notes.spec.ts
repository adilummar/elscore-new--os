import { MentoringHandoverService } from './mentoring-handover.service';

const at = new Date('2026-12-10T09:00:00Z');

function service(fields: Array<{ fieldKey: string; value: unknown; updatedByUserId: string; updatedAt: Date }>, currentMentorUserId: string | null = null) {
  const findMany = jest.fn().mockResolvedValue([
    {
      id: 'stu-1', businessId: 'STU-0001', firstName: 'Reon', lastName: 'Sharath', enrollmentState: 'ENROLLED', _count: { requirements: 2 },
      enrollmentHandover: { id: 'ho-1', status: 'COMPLETED', completedAt: at, missingFields: [], lastError: null, activation: { id: 'act-1', status: 'ACTIVATION_IN_PROGRESS', currentStage: 2, currentMentorUserId }, fields },
    },
  ]);
  const employees = jest.fn().mockResolvedValue([{ userId: 'mentor-1', firstName: 'Nisha', lastName: 'Rao' }]);
  const groupBy = jest.fn().mockResolvedValue([{ activationId: 'act-1', _count: { _all: 12 } }]);
  const prisma = { student: { findMany }, employee: { findMany: employees }, mentoringClassSession: { groupBy } };
  return { svc: new MentoringHandoverService(prisma as any, {} as any, {} as any), findMany, employees, groupBy };
}

describe('Sales sees what the Mentor learned from the parents', () => {
  it('returns Parent Expectations, Student Engagement and Learning Difficulties in that order, with who saved them and when', async () => {
    const { svc } = service([
      { fieldKey: 'studentEngagement', value: 'Quiet in class', updatedByUserId: 'mentor-1', updatedAt: at },
      { fieldKey: 'parentExpectations', value: '  Better marks in Maths ', updatedByUserId: 'mentor-1', updatedAt: at },
      { fieldKey: 'student.learningConcerns', value: 'Slow reader', updatedByUserId: 'mentor-1', updatedAt: at },
    ]);
    const [row] = await svc.getStatusForLead('lead-1');
    expect(row.handover?.mentorNotes).toEqual([
      { field: 'parentExpectations', label: 'Parent Expectations', value: 'Better marks in Maths', updatedBy: 'Nisha Rao', updatedAt: at },
      { field: 'studentEngagement', label: 'Student Engagement', value: 'Quiet in class', updatedBy: 'Nisha Rao', updatedAt: at },
      { field: 'student.learningConcerns', label: 'Learning Difficulties or Concerns', value: 'Slow reader', updatedBy: 'Nisha Rao', updatedAt: at },
    ]);
  });

  it('names the Mentor and counts only the classes the Mentor verified as held', async () => {
    const { svc, groupBy } = service([], 'mentor-1');
    const [row] = await svc.getStatusForLead('lead-1');
    expect(row.handover?.activation).toEqual({ id: 'act-1', status: 'ACTIVATION_IN_PROGRESS', currentStage: 2, mentorName: 'Nisha Rao', classesDone: 12 });
    expect(groupBy.mock.calls[0][0].where).toEqual({ activationId: { in: ['act-1'] }, status: 'VERIFIED', verifiedMinutes: { gt: 0 } });
  });

  it('asks only for Mentor-entered rows of those fields', async () => {
    const { svc, findMany } = service([]);
    await svc.getStatusForLead('lead-1');
    const where = findMany.mock.calls[0][0].select.enrollmentHandover.select.fields.where;
    expect(where).toEqual({ fieldKey: { in: ['parentExpectations', 'studentEngagement', 'student.learningConcerns'] }, origin: { in: ['MENTORING_UPDATED', 'MENTOR_COLLECTED'] } });
  });

  it('leaves out blank or placeholder notes and does not look up names when there is nothing to show', async () => {
    const { svc, employees } = service([]);
    const [row] = await svc.getStatusForLead('lead-1');
    expect(row.handover?.mentorNotes).toEqual([]);
    expect(employees).not.toHaveBeenCalled();
    const blank = service([{ fieldKey: 'parentExpectations', value: ' - ', updatedByUserId: 'mentor-1', updatedAt: at }]);
    expect((await blank.svc.getStatusForLead('lead-1'))[0].handover?.mentorNotes).toEqual([]);
  });
});
