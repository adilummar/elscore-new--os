import { DemoService } from './demo.service';

describe('Editing the student or subject of a demo', () => {
  const user = { id: 'u-1', email: 'u@example.com' } as any;

  function setup(over: { requirement?: any; sessions?: any[]; open?: any; status?: string } = {}) {
    const tx: any = {
      demo: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'd-1', status: over.status ?? 'ASSIGNED', bookedByUserId: 'sales', studentId: 's-1', requirementId: 'r-hindi',
          scheduledAt: new Date('2027-01-05T06:00:00Z'), durationMinutes: 40,
          student: { leadId: 'l-1', lead: { assignedToUserId: 'sales' } },
        }),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn().mockResolvedValue({ id: 'd-1' }),
      },
      demoBooking: {
        findFirst: jest.fn().mockResolvedValue({ id: 'b-1', sessions: over.sessions ?? [{ id: 'x-1', requirementId: 'r-hindi' }] }),
        update: jest.fn(),
      },
      demoSession: {
        findFirst: jest.fn().mockResolvedValue(over.open ?? null),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn(),
      },
      requirement: {
        findUnique: jest.fn().mockResolvedValue({
          studentId: 's-1', subjectId: 'maths', curriculumId: 'cbse', gradeId: 'g4', removedAt: null, student: { leadId: 'l-1' },
          ...over.requirement,
        }),
      },
    };
    const prisma: any = {
      $transaction: jest.fn((run: any) => run(tx)),
      userRole: { findMany: jest.fn().mockResolvedValue([{ role: { code: 'DEMO_HEAD' } }]) },
    };
    const audit = { recordInTx: jest.fn() };
    const rbac = { getPermissionsForUser: jest.fn().mockResolvedValue(new Set(['demo.manage_all'])) };
    return { tx, audit, service: new DemoService(prisma, audit as any, {} as any, rbac as any, {} as any) };
  }
  const subject = { requirementId: 'r-maths', subjectId: 'maths', curriculumId: 'cbse', gradeId: 'g4' };

  it('moves the demo and its session to the new subject', async () => {
    const { service, tx, audit } = setup();
    await service.editDemo('d-1', { requirementId: 'r-maths' }, user);
    expect(tx.demo.update).toHaveBeenCalledWith({ where: { id: 'd-1' }, data: { studentId: 's-1', ...subject } });
    expect(tx.demoSession.update).toHaveBeenCalledWith({ where: { id: 'x-1' }, data: subject });
    expect(tx.demoBooking.update).not.toHaveBeenCalled();
    expect(audit.recordInTx.mock.calls[0][1].oldValue).toEqual({ studentId: 's-1', requirementId: 'r-hindi' });
  });

  it('moves the booking too when the student changes', async () => {
    const { service, tx } = setup({ requirement: { studentId: 's-2' } });
    await service.editDemo('d-1', { studentId: 's-2', requirementId: 'r-maths' }, user);
    expect(tx.demoBooking.update).toHaveBeenCalledWith({ where: { id: 'b-1' }, data: { studentId: 's-2' } });
  });

  it('changes only the matching subject of an older combined booking', async () => {
    const { service, tx } = setup({ sessions: [{ id: 'x-0', requirementId: 'r-english' }, { id: 'x-1', requirementId: 'r-hindi' }] });
    await service.editDemo('d-1', { requirementId: 'r-maths' }, user);
    expect(tx.demoSession.update).toHaveBeenCalledTimes(1);
    expect(tx.demoSession.update.mock.calls[0][0].where).toEqual({ id: 'x-1' });
  });

  it.each([
    ['a subject of another student', { requirement: { studentId: 's-9' } }, {}, "Choose one of this student's subjects."],
    ['a removed subject', { requirement: { removedAt: new Date() } }, {}, "Choose one of this student's subjects."],
    ['a student of another family', { requirement: { studentId: 's-2', student: { leadId: 'l-2' } } }, { studentId: 's-2' }, 'same family'],
    ['a new student on a combined booking', { requirement: { studentId: 's-2' }, sessions: [{ id: 'a', requirementId: 'r-hindi' }, { id: 'b', requirementId: 'r-x' }] }, { studentId: 's-2' }, 'several subjects'],
    ['a subject that already has an open demo', { open: { subject: { name: 'Maths' }, booking: { businessId: 'DMO-0009' } } }, {}, 'open demo for Maths (DMO-0009)'],
    ['a finished demo', { status: 'COMPLETED' }, {}, 'cannot be edited'],
  ])('refuses %s', async (_name, over, dto, message) => {
    const { service, tx } = setup(over as any);
    await expect(service.editDemo('d-1', { requirementId: 'r-maths', ...dto }, user)).rejects.toThrow(message);
    expect(tx.demo.update).not.toHaveBeenCalled();
  });

  it('writes nothing when nothing changed', async () => {
    const { service, tx } = setup();
    await service.editDemo('d-1', { studentId: 's-1', requirementId: 'r-hindi' }, user);
    expect(tx.demo.update).not.toHaveBeenCalled();
  });
});
