import { ForbiddenException } from '@nestjs/common';

import { StudentService } from './student.service';

/** The Demo team edits the students of the families it works on, until handover (owner decision 2026-12-10). */
describe('StudentService: Demo team access', () => {
  const build = (worksOnLead: boolean, handedOver = false) => {
    const prisma: any = {
      $transaction: jest.fn((cb: (tx: any) => unknown) => cb(prisma)),
      $executeRaw: jest.fn(),
      student: {
        findUnique: jest.fn().mockResolvedValue({ id: 'student-1', leadId: 'lead-1', schoolName: 'Old school' }),
        update: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'student-1', leadId: 'lead-1', ...data })),
      },
      lead: {
        findUnique: jest.fn().mockResolvedValue({ assignedToUserId: 'sales-1' }),
        count: jest.fn().mockResolvedValue(worksOnLead ? 1 : 0),
      },
    };
    const handover = {
      assertStudentEditableBySales: jest.fn().mockImplementation(() => {
        if (handedOver) throw new ForbiddenException('This student has been handed over to Mentoring');
      }),
    };
    const rbac = { getPermissionsForUser: jest.fn().mockResolvedValue(new Set(['lead.work.demo', 'student.update'])) };
    const audit = { recordInTx: jest.fn() };
    const service = new StudentService(prisma, audit as any, {} as any, handover as any, rbac as any);
    return { service, prisma, audit };
  };

  it('lets the coordinator of the family update a student', async () => {
    const { service, prisma, audit } = build(true);

    await service.update('student-1', { schoolName: 'New school' } as any, 'coord-1', false);

    expect(prisma.student.update).toHaveBeenCalledWith({ where: { id: 'student-1' }, data: { schoolName: 'New school' } });
    expect(audit.recordInTx).toHaveBeenCalledWith(prisma, expect.objectContaining({ action: 'UPDATE', actorUserId: 'coord-1' }));
  });

  it('refuses a family the coordinator does not handle', async () => {
    const { service, prisma } = build(false);

    await expect(service.update('student-1', { schoolName: 'New school' } as any, 'coord-1', false)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.student.update).not.toHaveBeenCalled();
  });

  it('stays locked after the student is handed over to Mentoring', async () => {
    const { service, prisma } = build(true, true);

    await expect(service.update('student-1', { schoolName: 'New school' } as any, 'coord-1', false)).rejects.toThrow(/handed over to Mentoring/);
    expect(prisma.student.update).not.toHaveBeenCalled();
  });
});
