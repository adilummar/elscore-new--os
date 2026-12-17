import { Injectable, NotFoundException } from '@nestjs/common';
import { DemoBookingStatus, TutorAssignmentStatus } from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';

type Person = { email: string; employee: { firstName: string; lastName: string } | null } | null;
const personSelect = { select: { email: true, employee: { select: { firstName: true, lastName: true } } } } as const;
const nameOf = (u: Person): string | null =>
  u ? (u.employee ? `${u.employee.firstName} ${u.employee.lastName}`.trim() : u.email) : null;
const studentName = (s: { firstName: string; lastName: string | null } | null | undefined): string | null =>
  s ? `${s.firstName} ${s.lastName ?? ''}`.trim() : null;

/**
 * The answer for the tutor themself, even one who also holds a staff role. It is the same whether or not anything is recorded, and the
 * screens then draw nothing, so it does not give away that a complaint exists (owner decision 2026-12-17).
 */
const HIDDEN = { hidden: true } as const;

export type TutorRecordItem =
  | { kind: 'DEMO_REVIEW'; id: string; at: Date; by: string | null; student: string | null; subjects: string[]; demoId: string; wentWell: string | null; needsImprovement: string | null }
  | { kind: 'OBSERVATION'; id: string; at: Date; by: string | null; positive: string | null; negative: string | null }
  | { kind: 'MENTOR_FEEDBACK'; id: string; at: Date; by: string | null; feedbackType: string; rating: number | null; remarks: string | null }
  | { kind: 'REVIEW_NOTE'; id: string; at: Date; by: string | null; student: string | null; note: string }
  | {
      kind: 'COMPLAINT'; id: string; at: Date; by: string | null; student: string | null; raisedBy: string; title: string;
      category: string; priority: string; status: string; description: string; resolution: string | null; resolvedAt: Date | null;
    };

/**
 * Everything recorded about one tutor, for the CEO, HR, the Tutor Head and Mentors (owner decision 2026-12-11): the demo
 * coordinators' reviews, class observations, Mentor feedback, monthly-review notes and complaints. Read-only and internal:
 * tutors never get this (tutor.record.read is not a tutor permission).
 */
@Injectable()
export class TutorRecordService {
  constructor(private readonly prisma: PrismaService) {}

  async getRecord(tutorProfileId: string, viewerUserId: string) {
    const profile = await this.prisma.tutorProfile.findUnique({
      where: { id: tutorProfileId },
      select: { id: true, tutorCode: true, employee: { select: { userId: true, firstName: true, lastName: true } } },
    });
    if (!profile) throw new NotFoundException('Tutor profile not found');
    const userId = profile.employee.userId;
    if (userId === viewerUserId) return HIDDEN;

    const [demoReviews, observations, feedback, reviewNotes, complaints] = await Promise.all([
      this.prisma.demoFeedbackRecord.findMany({
        where: {
          OR: [{ tutorWentWell: { not: null } }, { tutorNeedsImprovement: { not: null } }],
          booking: {
            status: DemoBookingStatus.COMPLETED,
            sessions: { some: { tutorAssignments: { some: { tutorId: userId, status: TutorAssignmentStatus.ACTIVE } } } },
          },
        },
        include: {
          submittedByUser: personSelect,
          booking: {
            select: {
              id: true,
              legacyDemoId: true,
              student: { select: { firstName: true, lastName: true } },
              sessions: { select: { subject: { select: { name: true } } }, orderBy: { sessionOrder: 'asc' } },
            },
          },
        },
        orderBy: { submittedAt: 'desc' },
        take: 200,
      }),
      this.prisma.tutorObservation.findMany({
        where: { tutorProfileId, hiddenAt: null },
        include: { author: personSelect },
        orderBy: { observedAt: 'desc' },
        take: 200,
      }),
      this.prisma.tutorFeedback.findMany({
        where: { tutorProfileId },
        include: { givenBy: personSelect },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.mentoringReviewTutorNote.findMany({
        where: { tutorUserId: userId },
        include: { meeting: { select: { activation: { select: { student: { select: { firstName: true, lastName: true } } } } } } },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.mentoringComplaint.findMany({
        where: { tutorUserId: userId },
        include: { activation: { select: { student: { select: { firstName: true, lastName: true } } } } },
        orderBy: { receivedAt: 'desc' },
        take: 200,
      }),
    ]);

    const noteAuthors = await this.namesOf([...reviewNotes.map((n) => n.recordedByUserId), ...complaints.map((c) => c.loggedByUserId)]);

    const items: TutorRecordItem[] = [
      ...demoReviews.map((r): TutorRecordItem => ({
        kind: 'DEMO_REVIEW',
        id: r.id,
        at: r.submittedAt,
        by: nameOf(r.submittedByUser),
        student: studentName(r.booking.student),
        subjects: r.booking.sessions.map((s) => s.subject.name),
        demoId: r.booking.legacyDemoId ?? r.booking.id,
        wentWell: r.tutorWentWell,
        needsImprovement: r.tutorNeedsImprovement,
      })),
      ...observations.map((o): TutorRecordItem => ({
        kind: 'OBSERVATION', id: o.id, at: o.observedAt, by: nameOf(o.author), positive: o.positiveFeedback, negative: o.negativeFeedback,
      })),
      ...feedback.map((f): TutorRecordItem => ({
        kind: 'MENTOR_FEEDBACK', id: f.id, at: f.createdAt, by: nameOf(f.givenBy), feedbackType: f.feedbackType, rating: f.rating, remarks: f.remarks,
      })),
      ...reviewNotes.map((n): TutorRecordItem => ({
        kind: 'REVIEW_NOTE', id: n.id, at: n.createdAt, by: noteAuthors.get(n.recordedByUserId) ?? null,
        student: studentName(n.meeting.activation.student), note: n.note,
      })),
      ...complaints.map((c): TutorRecordItem => ({
        kind: 'COMPLAINT',
        id: c.id,
        at: c.receivedAt,
        by: noteAuthors.get(c.loggedByUserId) ?? null,
        student: studentName(c.activation.student),
        raisedBy: c.raisedBy,
        title: c.title,
        category: c.category,
        priority: c.priority,
        status: c.status,
        description: c.description,
        resolution: c.resolutionRemarks,
        resolvedAt: c.resolvedAt,
      })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime());

    const aboutTutor = complaints.filter((c) => c.raisedBy !== 'TUTOR');
    return {
      tutor: { id: profile.id, tutorCode: profile.tutorCode, name: `${profile.employee.firstName} ${profile.employee.lastName}`.trim() },
      summary: {
        demoReviews: demoReviews.length,
        observations: observations.length,
        mentorFeedback: feedback.length,
        reviewNotes: reviewNotes.length,
        complaints: aboutTutor.length,
        openComplaints: aboutTutor.filter((c) => c.status !== 'RESOLVED').length,
      },
      items,
    };
  }

  /**
   * Only the complaints about a tutor (not those the tutor raised), for staff checking them. Found by tutor profile id or user id,
   * because the demo screens know the tutor as a user.
   */
  async getComplaints(tutorId: string, viewerUserId: string) {
    const profile = await this.prisma.tutorProfile.findFirst({
      where: { OR: [{ id: tutorId }, { employee: { userId: tutorId } }] },
      select: { employee: { select: { userId: true } } },
    });
    if (!profile) throw new NotFoundException('Tutor profile not found');
    const userId = profile.employee.userId;
    if (userId === viewerUserId) return HIDDEN;
    const rows = await this.prisma.mentoringComplaint.findMany({
      where: { tutorUserId: userId, raisedBy: { not: 'TUTOR' } },
      include: { activation: { select: { student: { select: { firstName: true, lastName: true } } } } },
      orderBy: { receivedAt: 'desc' },
      take: 200,
    });
    return {
      total: rows.length,
      open: rows.filter((c) => c.status !== 'RESOLVED').length,
      items: rows.map((c) => ({
        id: c.id, at: c.receivedAt, student: studentName(c.activation.student), raisedBy: c.raisedBy, title: c.title, category: c.category,
        priority: c.priority, status: c.status, description: c.description, resolution: c.resolutionRemarks,
      })),
    };
  }

  private async namesOf(userIds: string[]): Promise<Map<string, string>> {
    const ids = [...new Set(userIds.filter(Boolean))];
    if (ids.length === 0) return new Map();
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, ...personSelect.select } });
    return new Map(users.map((u) => [u.id, nameOf(u) ?? u.email]));
  }
}
