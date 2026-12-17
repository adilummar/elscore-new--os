import { NotFoundException } from '@nestjs/common';

import { TutorRecordService } from './tutor-record.service';

/** Everything recorded about a tutor in one place (owner decision 2026-12-11). */
describe('TutorRecordService.getRecord', () => {
  const person = (first: string) => ({ email: `${first.toLowerCase()}@x.test`, employee: { firstName: first, lastName: 'S' } });

  const build = () => {
    const prisma: any = {
      tutorProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'tp-1', tutorCode: 'TUT-0001', employee: { userId: 'tutor-u1', firstName: 'Asha', lastName: 'K' } }),
      },
      demoFeedbackRecord: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'fb-1', submittedAt: new Date('2026-12-05'), tutorWentWell: 'Clear explanations', tutorNeedsImprovement: 'Started late',
            submittedByUser: person('Coord'),
            booking: { id: 'bk-1', legacyDemoId: 'demo-1', student: { firstName: 'Riya', lastName: null }, sessions: [{ subject: { name: 'Maths' } }] },
          },
        ]),
      },
      tutorObservation: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'ob-1', observedAt: new Date('2026-12-07'), positiveFeedback: 'Engaging', negativeFeedback: null, author: person('Obs') },
        ]),
      },
      tutorFeedback: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'tf-1', createdAt: new Date('2026-12-01'), feedbackType: 'MENTOR_WEEKLY', rating: 4, remarks: 'Good week', givenBy: person('Mentor') },
        ]),
      },
      mentoringReviewTutorNote: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'rn-1', createdAt: new Date('2026-12-03'), note: 'Parent happy', recordedByUserId: 'mentor-u1', meeting: { activation: { student: { firstName: 'Riya', lastName: 'P' } } } },
        ]),
      },
      mentoringComplaint: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'c-1', receivedAt: new Date('2026-12-09'), loggedByUserId: 'mentor-u1', raisedBy: 'PARENT', title: 'Late to class', category: 'TUTOR',
            priority: 'HIGH', status: 'NEW', description: 'Tutor joined 15 minutes late', resolutionRemarks: null, resolvedAt: null,
            activation: { student: { firstName: 'Riya', lastName: 'P' } },
          },
          {
            id: 'c-2', receivedAt: new Date('2026-11-20'), loggedByUserId: 'mentor-u1', raisedBy: 'TUTOR', title: 'Parent cancels often', category: 'OTHER',
            priority: 'NORMAL', status: 'RESOLVED', description: 'x', resolutionRemarks: 'Talked to parent', resolvedAt: new Date('2026-11-22'),
            activation: { student: { firstName: 'Riya', lastName: 'P' } },
          },
        ]),
      },
      user: { findMany: jest.fn().mockResolvedValue([{ id: 'mentor-u1', ...person('Mentor') }]) },
    };
    return { service: new TutorRecordService(prisma), prisma };
  };

  it('collects demo reviews, observations, Mentor feedback, review notes and complaints, newest first', async () => {
    const { service } = build();

    const record = (await service.getRecord('tp-1', 'viewer-1')) as any;

    expect(record.tutor).toEqual({ id: 'tp-1', tutorCode: 'TUT-0001', name: 'Asha K' });
    expect(record.items.map((i: any) => i.kind)).toEqual(['COMPLAINT', 'OBSERVATION', 'DEMO_REVIEW', 'REVIEW_NOTE', 'MENTOR_FEEDBACK', 'COMPLAINT']);
    expect(record.items[2]).toMatchObject({
      kind: 'DEMO_REVIEW', by: 'Coord S', student: 'Riya', subjects: ['Maths'], demoId: 'demo-1', wentWell: 'Clear explanations', needsImprovement: 'Started late',
    });
    expect(record.items[0]).toMatchObject({ kind: 'COMPLAINT', by: 'Mentor S', student: 'Riya P', status: 'NEW' });
  });

  it('counts complaints about the tutor (not those the tutor raised) and the open ones', async () => {
    const { service } = build();

    const { summary } = (await service.getRecord('tp-1', 'viewer-1')) as any;

    expect(summary).toEqual({ demoReviews: 1, observations: 1, mentorFeedback: 1, reviewNotes: 1, complaints: 1, openComplaints: 1 });
  });

  it('looks up demo reviews by the tutor who taught the demo, and leaves out hidden observations', async () => {
    const { service, prisma } = build();

    await service.getRecord('tp-1', 'viewer-1');

    const demoWhere = prisma.demoFeedbackRecord.findMany.mock.calls[0][0].where;
    expect(demoWhere.booking.sessions.some.tutorAssignments.some).toEqual({ tutorId: 'tutor-u1', status: 'ACTIVE' });
    expect(prisma.tutorObservation.findMany.mock.calls[0][0].where).toEqual({ tutorProfileId: 'tp-1', hiddenAt: null });
    expect(prisma.mentoringComplaint.findMany.mock.calls[0][0].where).toEqual({ tutorUserId: 'tutor-u1' });
  });

  it('gives staff only the complaints about the tutor, found by profile or user id', async () => {
    const { service, prisma } = build();
    prisma.tutorProfile.findFirst = jest.fn().mockResolvedValue({ employee: { userId: 'tutor-u1' } });
    const about = (await prisma.mentoringComplaint.findMany())[0];
    prisma.mentoringComplaint.findMany.mockResolvedValue([about]);

    const r = await service.getComplaints('tutor-u1', 'coordinator-1');

    expect(prisma.tutorProfile.findFirst.mock.calls[0][0].where).toEqual({ OR: [{ id: 'tutor-u1' }, { employee: { userId: 'tutor-u1' } }] });
    expect(prisma.mentoringComplaint.findMany.mock.calls.at(-1)[0].where).toEqual({ tutorUserId: 'tutor-u1', raisedBy: { not: 'TUTOR' } });
    expect(r).toMatchObject({ total: 1, open: 1, items: [{ title: 'Late to class', student: 'Riya P' }] });
  });

  it('never shows a tutor the record or the complaints about themselves, whatever roles they hold', async () => {
    const { service, prisma } = build();
    prisma.tutorProfile.findFirst = jest.fn().mockResolvedValue({ employee: { userId: 'tutor-u1' } });

    // The same answer whether or not a complaint exists, so it gives nothing away.
    expect(await service.getRecord('tp-1', 'tutor-u1')).toEqual({ hidden: true });
    expect(await service.getComplaints('tp-1', 'tutor-u1')).toEqual({ hidden: true });
    expect(prisma.mentoringComplaint.findMany).not.toHaveBeenCalled();
  });

  it('reports an unknown tutor', async () => {
    const { service, prisma } = build();
    prisma.tutorProfile.findUnique.mockResolvedValue(null);

    await expect(service.getRecord('nope', 'viewer-1')).rejects.toBeInstanceOf(NotFoundException);
  });
});
