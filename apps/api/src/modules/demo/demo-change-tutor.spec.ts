import { BadRequestException } from '@nestjs/common';
import { DemoOperationalStage, DemoStatus } from '@prisma/client';

import { DemoService } from './demo.service';

/** Changing the tutor of a scheduled demo (owner decision 2026-12-11). */
describe('DemoService.assignTutor: changing the tutor', () => {
  const build = (opts: { oldTutorId?: string | null; stage?: DemoOperationalStage } = {}) => {
    const tx: any = {
      demo: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'demo-1', studentId: 'student-1', tutorId: opts.oldTutorId === undefined ? 'tutor-old' : opts.oldTutorId,
          status: DemoStatus.ASSIGNED, scheduledAt: new Date('2026-12-20T10:00:00Z'), durationMinutes: 60,
        }),
        update: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'demo-1', ...data })),
      },
      demoBooking: {
        findFirst: jest.fn().mockResolvedValue({ id: 'bk-1', coordinatorId: 'coord-1', preparationNotes: 'Revise fractions with visual examples' }),
        updateMany: jest.fn(),
        findUnique: jest.fn().mockResolvedValue({ id: 'bk-1', operationalStage: opts.stage ?? DemoOperationalStage.LINK_SHARED }),
        update: jest.fn(),
      },
      demoSession: {
        findMany: jest.fn().mockResolvedValue([{ id: 's1', sessionOrder: 1, tutorAssignments: [{ id: 'a2', status: 'ACTIVE' }] }]),
      },
      demoOperationalStageHistory: { create: jest.fn() },
    };
    const prisma: any = { $transaction: jest.fn((cb: (t: any) => unknown) => cb(tx)) };
    const audit = { recordInTx: jest.fn() };
    const queue = { add: jest.fn() };
    const multiSession = { assignOrReplaceSessionTutor: jest.fn() };
    const service = new DemoService(prisma, audit as any, {} as any, {} as any, queue as any, multiSession as any);
    jest.spyOn(service, 'getDemoActorContext').mockResolvedValue({ isCompanyWide: false } as any);
    jest.spyOn(service as any, 'checkOverlap').mockResolvedValue(undefined);
    return { service, tx, audit, queue, multiSession };
  };

  it('replaces the tutor, keeps the reason, and tells both tutors', async () => {
    const { service, multiSession, audit, queue, tx } = build();

    await service.assignTutor('demo-1', { tutorId: 'tutor-new', reason: 'Tutor is unwell' }, { id: 'coord-1' } as any);

    expect(tx.demo.update).toHaveBeenCalledWith({ where: { id: 'demo-1' }, data: { tutorId: 'tutor-new', status: DemoStatus.ASSIGNED } });
    expect(multiSession.assignOrReplaceSessionTutor).toHaveBeenCalledWith(tx, 's1', 'tutor-new', 'coord-1', 'Tutor is unwell');
    expect(audit.recordInTx).toHaveBeenCalledWith(tx, expect.objectContaining({
      action: 'DEMO_TUTOR_REASSIGNED',
      oldValue: { tutorId: 'tutor-old' },
      newValue: { tutorId: 'tutor-new', reason: 'Tutor is unwell' },
    }));
    expect(queue.add).toHaveBeenCalledWith('send', expect.objectContaining({ recipientUserId: 'tutor-new', type: 'DEMO_ASSIGNED' }));
    expect(queue.add).toHaveBeenCalledWith('send', expect.objectContaining({ recipientUserId: 'tutor-old', type: 'DEMO_UNASSIGNED' }));
  });

  it('keeps the demo at its stage when the link was already shared', async () => {
    const { service, tx } = build({ stage: DemoOperationalStage.LINK_SHARED });

    await service.assignTutor('demo-1', { tutorId: 'tutor-new' }, { id: 'coord-1' } as any);

    expect(tx.demoBooking.update).not.toHaveBeenCalled();
    expect(tx.demoOperationalStageHistory.create).not.toHaveBeenCalled();
  });

  it('still moves a demo in preparation forward to Tutor Assigned', async () => {
    const { service, tx } = build({ oldTutorId: null, stage: DemoOperationalStage.PREPARATION });

    await service.assignTutor('demo-1', { tutorId: 'tutor-new' }, { id: 'coord-1' } as any);

    expect(tx.demoBooking.update).toHaveBeenCalledWith({ where: { id: 'bk-1' }, data: { operationalStage: DemoOperationalStage.TUTOR_ASSIGNED } });
  });

  it('refuses choosing the tutor who already has the demo', async () => {
    const { service, tx } = build();

    await expect(service.assignTutor('demo-1', { tutorId: 'tutor-old' }, { id: 'coord-1' } as any)).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.demo.update).not.toHaveBeenCalled();
  });

  it('sends no "taken off" notice for a first assignment', async () => {
    const { service, queue } = build({ oldTutorId: null, stage: DemoOperationalStage.PREPARATION });

    await service.assignTutor('demo-1', { tutorId: 'tutor-new' }, { id: 'coord-1' } as any);

    expect(queue.add).toHaveBeenCalledTimes(1);
  });
});
