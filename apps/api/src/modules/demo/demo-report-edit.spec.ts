import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DemoBookingStatus } from '@prisma/client';

import { DemoService } from './demo.service';

/** Sales and the Demo team both correct a completed demo's report until handover (owner decision 2026-12-10). */
describe('DemoService.updateReport', () => {
  const build = (opts: { permissions?: string[]; status?: DemoBookingStatus; handedOver?: boolean } = {}) => {
    const tx: any = {
      $executeRaw: jest.fn(),
      demoBooking: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'bk-1',
          studentId: 'student-1',
          coordinatorId: 'coord-1',
          status: opts.status ?? DemoBookingStatus.COMPLETED,
          lead: { assignedToUserId: 'sales-1' },
          feedbackRecord: { rating: 3, comments: 'Okay', strengths: 'Algebra', parentFeedback: null },
          roadmap: { recommendationPlan: 'Plan A', recommendedClassCount: 8, recommendedFrequency: '2/week', preferredTiming: 'Evening', remarks: null },
          academicPlan: { learningGoal: 'Goal', targetChapters: 'Ch 1-3', studyApproach: 'Practice', milestones: null },
        }),
      },
      enrollmentHandover: { findUnique: jest.fn().mockResolvedValue(opts.handedOver ? { id: 'ho-1' } : null) },
      demoFeedbackRecord: { update: jest.fn() },
      demoRoadmap: { update: jest.fn() },
      demoAcademicPlan: { update: jest.fn() },
    };
    const prisma: any = { $transaction: jest.fn((cb: (t: any) => unknown) => cb(tx)) };
    const audit = { recordInTx: jest.fn() };
    const rbac = { getPermissionsForUser: jest.fn().mockResolvedValue(new Set(opts.permissions ?? [])) };
    const service = new DemoService(prisma, audit as any, {} as any, rbac as any, { add: jest.fn() } as any);
    return { service, tx, audit };
  };

  it('lets the sales person who owns the lead correct the report, saving only what changed', async () => {
    const { service, tx, audit } = build();

    const result = await service.updateReport('bk-1', { strengths: 'Algebra', parentFeedback: 'Happy with the tutor', remarks: undefined, roadmapRemarks: 'Start in January' } as any, { id: 'sales-1' } as any);

    expect(result).toEqual({ id: 'bk-1', changed: 2 });
    expect(tx.demoFeedbackRecord.update).toHaveBeenCalledWith({ where: { bookingId: 'bk-1' }, data: { parentFeedback: 'Happy with the tutor' } });
    expect(tx.demoRoadmap.update).toHaveBeenCalledWith({ where: { bookingId: 'bk-1' }, data: { remarks: 'Start in January' } });
    expect(tx.demoAcademicPlan.update).not.toHaveBeenCalled();
    expect(audit.recordInTx).toHaveBeenCalledWith(tx, expect.objectContaining({
      action: 'DEMO_REPORT_EDITED',
      actorUserId: 'sales-1',
      oldValue: { parentFeedback: null, remarks: null },
      newValue: { parentFeedback: 'Happy with the tutor', remarks: 'Start in January' },
    }));
  });

  it('lets the coordinator of the demo, and the Demo Head, correct it', async () => {
    await expect(build().service.updateReport('bk-1', { learningGoal: 'New goal' } as any, { id: 'coord-1' } as any)).resolves.toEqual({ id: 'bk-1', changed: 1 });
    await expect(
      build({ permissions: ['lead.work.demo', 'demo.read_all'] }).service.updateReport('bk-1', { learningGoal: 'New goal' } as any, { id: 'head-1' } as any),
    ).resolves.toEqual({ id: 'bk-1', changed: 1 });
  });

  it('refuses anyone else', async () => {
    await expect(build({ permissions: ['demo.read'] }).service.updateReport('bk-1', { comments: 'x' } as any, { id: 'other' } as any)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('is locked once the student is handed over to Mentoring', async () => {
    const { service, tx } = build({ handedOver: true });
    await expect(service.updateReport('bk-1', { comments: 'x' } as any, { id: 'sales-1' } as any)).rejects.toThrow(/handed over to Mentoring/);
    expect(tx.demoFeedbackRecord.update).not.toHaveBeenCalled();
  });

  it("corrects the coordinator's review of the tutor", async () => {
    const { service, tx } = build();
    await service.updateReport('bk-1', { tutorWentWell: 'Patient', tutorNeedsImprovement: 'Check the camera first' } as any, { id: 'coord-1' } as any);
    expect(tx.demoFeedbackRecord.update).toHaveBeenCalledWith({
      where: { bookingId: 'bk-1' },
      data: { tutorWentWell: 'Patient', tutorNeedsImprovement: 'Check the camera first' },
    });
  });

  it('never sends the review of the tutor to the tutor', () => {
    const { service } = build();
    const s = service as any;
    const tutorOnly = { isTutor: true, isCompanyWide: false, isCoordinator: false, isSalesHead: false };
    expect(s.hidesTutorReview(tutorOnly)).toBe(true);
    expect(s.hidesTutorReview({ ...tutorOnly, isCoordinator: true })).toBe(false);
    expect(s.hidesTutorReview({ ...tutorOnly, isTutor: false })).toBe(false);

    const demo = {
      id: 'd1',
      feedbackRecord: { rating: 4, tutorWentWell: 'a', tutorNeedsImprovement: 'b' },
      feedback: [{ rating: 4, tutorWentWell: 'a', tutorNeedsImprovement: 'b' }],
      booking: { id: 'bk-1', feedbackRecord: { rating: 4, tutorWentWell: 'a', tutorNeedsImprovement: 'b' } },
    };
    const stripped = s.stripTutorReview(demo);
    expect(stripped.feedbackRecord).toEqual({ rating: 4 });
    expect(stripped.feedback).toEqual([{ rating: 4 }]);
    expect(stripped.booking.feedbackRecord).toEqual({ rating: 4 });
    expect(demo.feedbackRecord.tutorWentWell).toBe('a');
  });

  it('lets someone empty a part of the plan', async () => {
    const { service, tx } = build();
    await service.updateReport('bk-1', { learningGoal: null, recommendedClassCount: null } as any, { id: 'sales-1' } as any);
    expect(tx.demoAcademicPlan.update).toHaveBeenCalledWith({ where: { bookingId: 'bk-1' }, data: { learningGoal: '' } });
    expect(tx.demoRoadmap.update).toHaveBeenCalledWith({ where: { bookingId: 'bk-1' }, data: { recommendedClassCount: 0 } });
  });

  it('saves an 8 typed on a report that had ready-made text, and drops that text', async () => {
    const { service, tx } = build();
    const booking = await tx.demoBooking.findFirst();
    booking.roadmap = { recommendationPlan: '4-week foundational plan (1 month)', recommendedClassCount: 8, recommendedFrequency: '2 classes/week', preferredTiming: 'Evening (5:00 PM - 7:00 PM)', remarks: null };
    await service.updateReport('bk-1', { recommendedClassCount: 8 } as any, { id: 'sales-1' } as any);
    expect(tx.demoRoadmap.update).toHaveBeenCalledWith({ where: { bookingId: 'bk-1' }, data: { recommendationPlan: '', recommendedClassCount: 8, recommendedFrequency: '', preferredTiming: '' } });
  });

  it('only corrects completed demos, and never empties the required parts', async () => {
    await expect(build({ status: DemoBookingStatus.SCHEDULED }).service.updateReport('bk-1', { comments: 'x' } as any, { id: 'sales-1' } as any)).rejects.toBeInstanceOf(BadRequestException);
    await expect(build().service.updateReport('bk-1', { comments: '   ' } as any, { id: 'sales-1' } as any)).rejects.toThrow('The comments cannot be empty.');
    await expect(build().service.updateReport('bk-1', { rating: null } as any, { id: 'sales-1' } as any)).rejects.toThrow('The rating cannot be empty.');
  });
});
