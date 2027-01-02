import { InjectQueue } from '@nestjs/bullmq';
import { BUSINESS_TIMEZONE, formatDualTime, formatIndiaDateTime, indiaDayRange } from '../../common/time/business-time';
import { Injectable, ForbiddenException, BadRequestException, ConflictException, NotFoundException, Logger, Optional } from '@nestjs/common';
import {
  DemoStatus,
  DemoBookingStatus,
  DemoSessionStatus,
  UserStatus,
  LeadStatus,
  DemoParticipantType,
  DemoAttendanceStatus,
  TutorAssignmentStatus,
  DemoExceptionStatus,
  DemoOperationalStage,
  ParentConfirmationChannel,
  Prisma,
} from '@prisma/client';
import { Queue } from 'bullmq';
import { v5 as uuidv5 } from 'uuid';

import { AuditService } from '../../common/audit/audit.service';
import { ValidatedUser } from '../../common/auth/auth.service';
import { IdGeneratorService } from '../../common/id-generator/id-generator.service';
import { DEMO_LEAD_WORK_PERMISSION, demoTeamWorksOnLead } from '../../common/lead-access/demo-lead-access';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';
import { QUEUES } from '../../common/queue/queue.constants';
import { RbacService } from '../../common/rbac/rbac.service';
import { PaymentAlertsService } from '../finance/income/payment-alerts.service';
import { OPEN_ACTIVATION_STATUSES } from '../mentoring/mentoring-handover.service';
import { isNewChildOfEnrolledFamily, subjectsAddedAfterEnrolment } from '../mentoring/second-child';
import { AvailabilityWindow, DayNumber, minutesToClock } from '../tutor/tutor-availability';
import { checkWindow, resolveDay } from '../tutor/tutor-calendar';
import { loadCalendars, localMoment } from '../tutor/tutor-calendar.data';

import { DEMO_BACKFILL_NAMESPACE } from './backfill/demo-backfill.service';
import { DemoMultiSessionService } from './demo-multisession.service';
import { shiftWeeklyHours } from './demo-tutor-details';
import { onlyWritten, readyMadePlan, readyMadeRoadmap } from './demo-report-written';
import { CanOpenDemo, studentDemos } from './student-demos';
import {
  CreateDemoDto,
  RescheduleDemoDto,
  AssignTutorDto,
  CompleteDemoDto,
  CancelDemoDto,
  NoShowDemoDto,
  EditDemoDto,
  SavePreparationDto,
  RecordMeetingLinkDto,
  ConfirmParentMeetingDto,
  ParentReplyDto,
  ReassignCoordinatorDto,
  UpdateDemoReportDto,
} from './dto/demo.dto';

/** Tutors who may take a demo. A hired tutor stays PENDING_SETUP until the first sign-in, the same rule as for Mentors. */
const DEMO_TUTOR_USER_STATUSES: UserStatus[] = [UserStatus.ACTIVE, UserStatus.PENDING_SETUP];
/** Demos that are still to happen. */
const OPEN_BOOKING_STATUSES: DemoBookingStatus[] = [DemoBookingStatus.SCHEDULED, DemoBookingStatus.ASSIGNED, DemoBookingStatus.IN_PROGRESS];
/** The demo stage itself: a cancelled or missed demo moves the lead only from here. */
const DEMO_STAGE_LEAD_STATUSES: LeadStatus[] = [LeadStatus.INTERESTED, LeadStatus.DEMO_BOOKED, LeadStatus.DEMO_COMPLETED];
/** A demo can be booked at every open stage, also during Negotiation (owner decision 2026-12-28). */
const BOOKABLE_LEAD_STATUSES: LeadStatus[] = [
  LeadStatus.NEW,
  LeadStatus.CONTACTED,
  ...DEMO_STAGE_LEAD_STATUSES,
  LeadStatus.NEGOTIATION,
  LeadStatus.NURTURE,
  LeadStatus.NO_RESPONSE,
];
/** Statuses that demo activity never changes: the later sales stages, and closed leads (owner decision 2026-12-28). */
const PROTECTED_LEAD_STATUSES: LeadStatus[] = [
  LeadStatus.NEGOTIATION,
  LeadStatus.ENROLLED,
  LeadStatus.PAID,
  LeadStatus.NOT_INTERESTED,
  LeadStatus.LOST,
  LeadStatus.JUNK,
];

/** Refuses completing or marking a no-show before the demo's start time. Unknown start times are not blocked. */
export function assertDemoStarted(start: Date | string | null | undefined, action: string, now: Date = new Date()): void {
  if (!start) return;
  const at = new Date(start);
  if (Number.isNaN(at.getTime())) return;
  if (at.getTime() > now.getTime()) {
    throw new BadRequestException(`This demo has not started yet, so it cannot be ${action}. It starts ${formatIndiaDateTime(at)}.`);
  }
}

/** Roles that run demos. Kept in step with DEMO_STAFF_ROLES in apps/web/src/lib/demo/demo-access.ts. */
const DEMO_STAFF_ROLES = ['CEO', 'DEMO_HEAD', 'DEMO_ADMIN', 'DEMO_COORDINATOR', 'ACADEMIC_HEAD', 'OPERATIONS_MANAGER'];

@Injectable()
export class DemoService {
  private readonly logger = new Logger(DemoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly idGenerator: IdGeneratorService,
    private readonly rbac: RbacService,
    @InjectQueue(QUEUES.NOTIFICATIONS) private readonly notificationsQueue: Queue,
    private readonly multiSessionService: DemoMultiSessionService = new DemoMultiSessionService(prisma),
    @Optional() private readonly paymentAlerts?: PaymentAlertsService,
  ) {}

  private async checkOverlap(tx: any, studentId: string, tutorId: string | null, start: Date, end: Date, excludeDemoId?: string, excludeBookingId?: string) {
    // In PostgreSQL, lock the student row to prevent concurrent overlapping bookings
    if (tx.$queryRaw) {
      try {
        await tx.$queryRaw`SELECT 1 FROM "students" WHERE "id" = ${studentId} FOR UPDATE`;
      } catch (e) {
        // Fallback for SQLite which doesn't support FOR UPDATE in the same way, or other DBs
      }
    }

    const effectiveBookingId = excludeBookingId || excludeDemoId;

    const studentDemos = await tx.demo.findMany({
      where: {
        studentId,
        id: excludeDemoId ? { not: excludeDemoId } : undefined,
        status: { in: [DemoStatus.SCHEDULED, DemoStatus.ASSIGNED] }
      }
    });

    for (const d of studentDemos) {
      const dStart = new Date(d.scheduledAt).getTime();
      const dEnd = dStart + d.durationMinutes * 60000;
      if (start.getTime() < dEnd && end.getTime() > dStart) {
        throw new BadRequestException('This student already has a demo at this time. Choose another time.');
      }
    }

    if (tx.demoSession?.findMany) {
      const existingSessions = await tx.demoSession.findMany({
        where: {
          booking: {
            studentId,
            ...(effectiveBookingId
              ? {
                  AND: [
                    { id: { not: effectiveBookingId } },
                    { legacyDemoId: { not: effectiveBookingId } },
                  ],
                }
              : {}),
          },
          status: { in: [DemoSessionStatus.SCHEDULED, DemoSessionStatus.ASSIGNED, DemoSessionStatus.IN_PROGRESS] },
        },
      });

      for (const s of existingSessions) {
        const sStart = new Date(s.scheduledStart).getTime();
        const sEnd = new Date(s.scheduledEnd).getTime();
        if (start.getTime() < sEnd && end.getTime() > sStart) {
          throw new BadRequestException('This student already has a demo at this time. Choose another time.');
        }
      }
    }

    if (tutorId) {
      const tutorDemos = await tx.demo.findMany({
        where: {
          tutorId,
          id: excludeDemoId ? { not: excludeDemoId } : undefined,
          status: { in: [DemoStatus.SCHEDULED, DemoStatus.ASSIGNED] }
        }
      });
      for (const d of tutorDemos) {
        const dStart = new Date(d.scheduledAt).getTime();
        const dEnd = dStart + d.durationMinutes * 60000;
        if (start.getTime() < dEnd && end.getTime() > dStart) {
          throw new BadRequestException('This tutor already has a demo at this time. Choose another tutor or time.');
        }
      }

      if (tx.demoSessionTutorAssignment?.findMany) {
        const existingTutorAssignments = await tx.demoSessionTutorAssignment.findMany({
          where: {
            tutorId,
            status: TutorAssignmentStatus.ACTIVE,
            session: {
              ...(effectiveBookingId
                ? {
                    booking: {
                      AND: [
                        { id: { not: effectiveBookingId } },
                        { legacyDemoId: { not: effectiveBookingId } },
                      ],
                    },
                  }
                : {}),
              status: { in: [DemoSessionStatus.SCHEDULED, DemoSessionStatus.ASSIGNED, DemoSessionStatus.IN_PROGRESS] },
            },
          },
          include: { session: true },
        });

        for (const a of existingTutorAssignments) {
          const sStart = new Date(a.session.scheduledStart).getTime();
          const sEnd = new Date(a.session.scheduledEnd).getTime();
          if (start.getTime() < sEnd && end.getTime() > sStart) {
            throw new BadRequestException('This tutor already has a demo at this time. Choose another tutor or time.');
          }
        }
      }
    }
  }

  async bookDemo(dto: CreateDemoDto, user: ValidatedUser) {
    // Class schedule is agreed at booking time and saved on the student.
    if (dto.classStartTime && dto.classEndTime && dto.classStartTime >= dto.classEndTime) {
      throw new BadRequestException('The class must end after it starts.');
    }
    const teachingLanguage = dto.teachingLanguage?.trim();
    if (dto.teachingLanguage !== undefined && !teachingLanguage) {
      throw new BadRequestException('Enter the teaching language.');
    }

    const hasHeadAccess = await this.rbac.hasPermissions(user.id, ['demo.manage_team']);
    const canBookAnyLead = hasHeadAccess || await this.rbac.hasPermissions(user.id, ['demo.manage_all']);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      // 0. Idempotency Check
      const deterministicBookingId = dto.idempotencyKey
        ? uuidv5(dto.idempotencyKey, DEMO_BACKFILL_NAMESPACE)
        : null;

      if (deterministicBookingId) {
        const existing = await tx.demoBooking.findUnique({
          where: { id: deterministicBookingId },
          include: {
            sessions: {
              include: { subject: true, grade: true, curriculum: true },
            },
          },
        });
        if (existing) {
          return existing;
        }
      }

      // 1. Lock student to prevent concurrent duplicate/overlapping bookings
      if ((tx as any).$queryRaw) {
        try {
          await (tx as any).$queryRaw`SELECT 1 FROM "students" WHERE "id" = ${dto.studentId} FOR UPDATE`;
        } catch (e) {
          // Fallback if not supported
        }
      }

      // 2. Fetch Student with Lead and Requirements
      let student = tx.student ? await tx.student.findUnique({
        where: { id: dto.studentId },
        include: {
          lead: true,
          requirements: {
            include: { subject: true, grade: true, curriculum: true },
          },
        },
      }) : null;

      // Backward compatibility fallback: if student.findUnique returned null, attempt finding via requirement
      if (!student && dto.requirementId && tx.requirement) {
        const req = await tx.requirement.findUnique({
          where: { id: dto.requirementId },
          include: {
            subject: true,
            grade: true,
            curriculum: true,
            student: {
              include: { lead: true },
            },
          },
        });
        if (req?.student) {
          student = {
            ...req.student,
            id: req.studentId || (req.student as any).id || dto.studentId,
            firstName: req.student.firstName || 'Student',
            lastName: req.student.lastName || '',
            lead: req.student.lead,
            requirements: [
              {
                id: req.id || dto.requirementId || 'req-1',
                studentId: req.studentId || dto.studentId,
                subjectId: req.subjectId,
                curriculumId: req.curriculumId,
                gradeId: req.gradeId,
                subject: req.subject,
                grade: req.grade,
                curriculum: req.curriculum,
              },
            ],
          } as any;
        }
      }

      if (!student) {
        throw new NotFoundException('Student not found');
      }
      if (!student.lead) {
        throw new NotFoundException('The family of this student could not be found. Refresh the page and try again.');
      }

      const lead = student.lead;

      // 3. Status eligibility: a family can have several children and subjects, each with its own demo, so booking
      // stays open at every open stage, Negotiation included (owner decisions 2026-12-10 and 2026-12-28).
      // Once the family is enrolled, a child who is not enrolled yet can still get one (owner decision 2026-12-23), and an
      // enrolled child can get one for a subject added after the enrolment (owner decision 2026-12-28).
      const familyEnrolled = OPEN_ACTIVATION_STATUSES.includes(lead.status);
      const newChild = familyEnrolled && (await isNewChildOfEnrolledFamily(tx, lead.id, student.id));
      const newSubjects = familyEnrolled && !newChild ? await subjectsAddedAfterEnrolment(tx, student.id) : new Set<string>();
      const forEnrolledStudent = newSubjects.size > 0;
      if (forEnrolledStudent) {
        const asked = dto.sessions?.length ? dto.sessions.map((s) => s.requirementId) : [dto.requirementId ?? ''];
        if (!asked.every((id) => newSubjects.has(id))) {
          throw new BadRequestException('This student is already enrolled, so a demo can be booked only for a subject added after the enrolment.');
        }
      }
      if (dto.enrolledStudent && !forEnrolledStudent) {
        throw new BadRequestException('Add the new subject to this enrolled student first, then book its demo.');
      }
      if (!BOOKABLE_LEAD_STATUSES.includes(lead.status) && !newChild && !forEnrolledStudent) {
        throw new BadRequestException(
          lead.status === 'ENROLLED' ? 'In an enrolled family, a demo is only for a child who is not enrolled yet or a newly added subject.' : 'This lead is closed. Reopen it first, then book the demo.',
        );
      }

      // 4. Ownership verification
      if (!canBookAnyLead && lead.assignedToUserId && lead.assignedToUserId !== user.id) {
        throw new ForbiddenException('You can only book demos for your assigned leads');
      }

      // 5. Normalize sessions
      const rawSessions: Array<{
        requirementId: string;
        scheduledStart: Date;
        durationMinutes: number;
      }> = [];

      if (dto.sessions && dto.sessions.length > 0) {
        for (const s of dto.sessions) {
          rawSessions.push({
            requirementId: s.requirementId,
            scheduledStart: new Date(s.scheduledStart),
            durationMinutes: s.durationMinutes,
          });
        }
      } else if (dto.requirementId && dto.scheduledAt && dto.durationMinutes) {
        rawSessions.push({
          requirementId: dto.requirementId,
          scheduledStart: new Date(dto.scheduledAt),
          durationMinutes: dto.durationMinutes,
        });
      } else {
        throw new BadRequestException(
          'Choose the subject, date and time of the demo.',
        );
      }

      // Validate each session requirement belongs to the student
      const reqMap = new Map((student.requirements || []).map((r: any) => [r.id, r]));
      const multiSessionInputs = [];

      for (let i = 0; i < rawSessions.length; i++) {
        const item = rawSessions[i];
        const req = reqMap.get(item.requirementId);
        if (!req) {
          throw new BadRequestException(
            'This subject is no longer on the student. Refresh the page and choose again.',
          );
        }

        const start = new Date(item.scheduledStart);
        const end = new Date(start.getTime() + item.durationMinutes * 60000);

        if (start < new Date() && !hasHeadAccess) {
          throw new BadRequestException(`${rawSessions.length > 1 ? `The time of demo ${i + 1}` : 'This date or time'} has already passed. Choose a later one.`);
        }

        multiSessionInputs.push({
          requirementId: req.id,
          subjectId: req.subjectId,
          curriculumId: req.curriculumId,
          gradeId: req.gradeId,
          scheduledStart: start,
          scheduledEnd: end,
          durationMinutes: item.durationMinutes,
        });
      }

      // Validate session structure and non-overlapping sequence within the booking
      const { orderedSessions } = this.multiSessionService.validateMultiSessionStructure(multiSessionInputs);

      // One open demo per student and subject. A completed, no-show or cancelled demo can be booked again.
      const requirementIds = orderedSessions.map((s) => s.requirementId);
      if (new Set(requirementIds).size !== requirementIds.length) {
        throw new BadRequestException('The same subject is listed twice. Each subject gets one demo.');
      }
      if (tx.demoSession?.findMany) {
        const alreadyOpen = await tx.demoSession.findMany({
          where: {
            requirementId: { in: requirementIds },
            status: { in: [DemoSessionStatus.SCHEDULED, DemoSessionStatus.ASSIGNED, DemoSessionStatus.IN_PROGRESS] },
            booking: { status: { in: OPEN_BOOKING_STATUSES } },
          },
          include: { subject: true, booking: { select: { businessId: true } } },
        });
        if (alreadyOpen.length > 0) {
          const which = alreadyOpen.map((o: any) => `${o.subject?.name ?? 'This subject'} (${o.booking?.businessId ?? 'open demo'})`).join(', ');
          throw new ConflictException(`This student already has an open demo for ${which}. Finish or cancel it before booking again.`);
        }
      }

      // Check external overlaps against existing bookings/demos for this student
      for (const s of orderedSessions) {
        await this.checkOverlap(tx, dto.studentId, null, s.scheduledStart, s.scheduledEnd);
      }

      // Keep the student record in step with what was agreed at booking time. An enrolled child's schedule belongs to the Mentor.
      if (!forEnrolledStudent && tx.student?.update && dto.classStartTime && dto.classEndTime && teachingLanguage) {
        await tx.student.update({
          where: { id: student.id },
          data: {
            classStartTime: dto.classStartTime,
            classEndTime: dto.classEndTime,
            classDays: dto.classDays ?? [],
            teachingLanguage,
          },
        });
      }

      // 6. Coordinator: a family's demos stay with one coordinator. If the lead already has an open demo, the new
      // ones go to the same person; otherwise the next coordinator in the round-robin. Reassigning works as before.
      let coordinatorId: string | null = null;
      if (tx.demoBooking?.findFirst) {
        const family = await tx.demoBooking.findFirst({
          where: { leadId: lead.id, coordinatorId: { not: null }, status: { in: OPEN_BOOKING_STATUSES } },
          orderBy: { createdAt: 'desc' },
          select: { coordinatorId: true },
        });
        coordinatorId = family?.coordinatorId ?? null;
      }
      if (!coordinatorId) {
        try {
          if (tx.roundRobinCoordinatorState) {
            const nextCoordinator = await this.multiSessionService.getRoundRobinNextCoordinator(tx);
            if (nextCoordinator) {
              coordinatorId = nextCoordinator.userId;
              await tx.roundRobinCoordinatorState.update({
                where: { userId: nextCoordinator.userId },
                data: {
                  currentLoad: nextCoordinator.currentLoad + orderedSessions.length,
                  lastReturnedAt: new Date(),
                },
              });
            }
          }
        } catch {
          // Coordinator round-robin is optional / graceful fallback
        }
      }

      // 7. One demo per subject (owner decision 2026-12-10): each subject gets its own booking with one session, so
      // preparation, tutor, link, parent confirmation, completion, no-show and feedback all happen per subject.
      const created: Array<{ legacyDemo: any; booking: any; session: any }> = [];
      for (let i = 0; i < orderedSessions.length; i++) {
        const bookingId =
          i === 0
            ? deterministicBookingId
            : dto.idempotencyKey
              ? uuidv5(`${dto.idempotencyKey}:${i + 1}`, DEMO_BACKFILL_NAMESPACE)
              : null;
        created.push(
          await this.createSubjectDemo(tx, {
            bookingId,
            studentId: student.id,
            leadId: lead.id,
            coordinatorId,
            userId: user.id,
            session: orderedSessions[i],
          }),
        );
      }

      // 8. The lead's status follows all of the family's demos.
      await this.syncLeadDemoStatus(tx, lead.id, user.id, `Demo booked for student ${student.firstName || ''}`, {
        currentStatus: lead.status,
        hasOpenDemo: true,
        note:`${created.map((c) => c.legacyDemo.businessId).join(', ')} (${created.length} subject demo(s))`,
      });

      const first = created[0];
      return {
        ...first.legacyDemo,
        bookingId: first.booking ? first.booking.id : undefined,
        sessions: created.map((c) => c.session).filter(Boolean),
        bookings: created.map((c) => ({
          id: c.booking ? c.booking.id : c.legacyDemo.id,
          businessId: c.legacyDemo.businessId,
          subjectId: c.legacyDemo.subjectId,
          scheduledAt: c.legacyDemo.scheduledAt,
        })),
      };
    });
  }

  /** Creates one subject demo: its booking, the single session, the legacy demo row, the audit and the coordinators' notice. */
  private async createSubjectDemo(
    tx: PrismaTxClient,
    p: {
      bookingId: string | null;
      studentId: string;
      leadId: string;
      coordinatorId: string | null;
      userId: string;
      session: {
        requirementId: string;
        subjectId: string;
        curriculumId: string;
        gradeId: string;
        scheduledStart: Date;
        scheduledEnd: Date;
        durationMinutes: number;
      };
    },
  ) {
    const s = p.session;
    const businessId = await this.idGenerator.nextIdInTx(tx, 'DMO');

    let booking: any = null;
    if (tx.demoBooking) {
      booking = await tx.demoBooking.create({
        data: {
          id: p.bookingId || undefined,
          businessId,
          studentId: p.studentId,
          leadId: p.leadId,
          coordinatorId: p.coordinatorId,
          bookedByUserId: p.userId,
          status: DemoBookingStatus.SCHEDULED,
          operationalStage: DemoOperationalStage.VALID_DEMO,
          scheduledDate: s.scheduledStart,
          totalDurationMin: s.durationMinutes,
        },
      });

      if (tx.demoOperationalStageHistory) {
        await tx.demoOperationalStageHistory.create({
          data: {
            bookingId: booking.id,
            previousStage: null,
            newStage: DemoOperationalStage.VALID_DEMO,
            changedByUserId: p.userId,
            reason: 'Initial demo booking',
          },
        });
      }
    }

    let session: any = null;
    if (tx.demoSession && booking) {
      session = await tx.demoSession.create({
        data: {
          bookingId: booking.id,
          sessionOrder: 1,
          requirementId: s.requirementId,
          subjectId: s.subjectId,
          curriculumId: s.curriculumId,
          gradeId: s.gradeId,
          status: DemoSessionStatus.SCHEDULED,
          scheduledStart: s.scheduledStart,
          scheduledEnd: s.scheduledEnd,
          durationMinutes: s.durationMinutes,
        },
        include: { subject: true, grade: true, curriculum: true },
      });
    }

    // Dual-write to the legacy demos table, which the lists and actions still read.
    const legacyDemo = await tx.demo.create({
      data: {
        id: booking ? booking.id : undefined,
        businessId,
        studentId: p.studentId,
        requirementId: s.requirementId,
        status: DemoStatus.SCHEDULED,
        scheduledAt: s.scheduledStart,
        durationMinutes: s.durationMinutes,
        subjectId: s.subjectId,
        curriculumId: s.curriculumId,
        gradeId: s.gradeId,
        bookedByUserId: p.userId,
      },
    });

    if (tx.demoBooking && booking) {
      await tx.demoBooking.update({ where: { id: booking.id }, data: { legacyDemoId: legacyDemo.id } });
    }

    await this.audit.recordInTx(tx, {
      entityType: 'demo',
      entityId: booking ? booking.id : legacyDemo.id,
      action: 'DEMO_BOOKED',
      actorUserId: p.userId,
      newValue: {
        bookingId: booking ? booking.id : undefined,
        businessId,
        studentId: p.studentId,
        leadId: p.leadId,
        subjectId: s.subjectId,
        sessionsCount: 1,
        legacyDemoId: legacyDemo.id,
      },
    });

    await this.notificationsQueue.add('send', {
      recipientRole: 'DEMO_COORDINATOR',
      type: 'DEMO_BOOKED',
      entityType: booking ? 'demo_booking' : 'demo',
      entityId: booking ? booking.id : legacyDemo.id,
      message: `New Demo Booked: ${businessId}`,
    });

    return { legacyDemo, booking, session };
  }

  /**
   * Keeps the lead's status in step with all of its demos (owner decision 2026-12-10): Demo booked while any demo is
   * still open; Demo completed once none is open and at least one was completed. If every demo ended as a no-show or
   * cancelled, Demo booked goes back to Interested (owner decision 2026-12-28). Negotiation, Enrolled, Paid and closed
   * leads are never moved.
   */
  private async syncLeadDemoStatus(
    tx: PrismaTxClient,
    leadId: string,
    actorUserId: string,
    reason: string,
    opts: { onlyFrom?: LeadStatus[]; note?: string; currentStatus?: LeadStatus; hasOpenDemo?: boolean } = {},
  ) {
    if (!tx.lead) return;
    let current = opts.currentStatus;
    if (current === undefined) {
      const found = tx.lead.findUnique ? await tx.lead.findUnique({ where: { id: leadId }, select: { status: true } }) : null;
      if (!found) return;
      current = found.status as LeadStatus;
    }
    const lead = { status: current };
    if (PROTECTED_LEAD_STATUSES.includes(lead.status)) return;
    if (opts.onlyFrom && !opts.onlyFrom.includes(lead.status)) return;

    // A booking that was just made is open, so there is nothing to count.
    const open = opts.hasOpenDemo
      ? 1
      : await tx.demo.count({ where: { student: { leadId }, status: { in: [DemoStatus.SCHEDULED, DemoStatus.ASSIGNED] } } });
    const completed = open > 0 ? 0 : await tx.demo.count({ where: { student: { leadId }, status: DemoStatus.COMPLETED } });
    const target = open > 0 ? LeadStatus.DEMO_BOOKED : completed > 0 ? LeadStatus.DEMO_COMPLETED : lead.status === LeadStatus.DEMO_BOOKED ? LeadStatus.INTERESTED : null;
    if (!target || target === lead.status) return;

    await tx.lead.update({ where: { id: leadId }, data: { status: target } });
    if (tx.leadStatusHistory) {
      await tx.leadStatusHistory.create({
        data: { leadId, oldStatus: lead.status, newStatus: target, reason, note: opts.note ?? null, changedByUserId: actorUserId },
      });
    }
    await this.audit.recordInTx(tx, {
      entityType: 'Lead',
      entityId: leadId,
      action: 'STATUS_CHANGE',
      actorUserId,
      oldValue: { status: lead.status },
      newValue: { status: target },
    });
  }

  async getDemoActorContext(userId: string) {
    let userPerms = new Set<string>();
    if (this.rbac) {
      if (typeof (this.rbac as any).getPermissionsForUser === 'function') {
        userPerms = await this.rbac.getPermissionsForUser(userId);
      } else if (typeof this.rbac.hasPermissions === 'function') {
        const testCodes = [
          'demo.manage_all',
          'demo.manage_team',
          'demo.manage_operations',
          'demo.read_all',
          'demo.read',
          'demo.read_own',
          'demo.read_assigned',
          'demo.book',
          'demo.assign_tutor',
          'demo.reschedule',
          'demo.reschedule_own',
          'demo.cancel',
          'demo.cancel_own',
          'demo.complete',
          'demo.mark_exceptions',
          'demo.approve_exception',
          'demo.coordinate',
          'demo.reports.company',
          'demo.reports.operational',
        ];
        for (const code of testCodes) {
          if (await this.rbac.hasPermissions(userId, [code])) {
            userPerms.add(code);
          }
        }
      }
    }

    let roles = new Set<string>();
    if (this.prisma?.userRole?.findMany) {
      const userRoles = await this.prisma.userRole.findMany({
        where: { userId },
        include: { role: true },
      });
      roles = new Set(userRoles.map((ur: any) => ur.role?.code).filter(Boolean));
    }

    const isCeo = roles.has('CEO');
    const isDemoHead = roles.has('DEMO_HEAD') || userPerms.has('demo.manage_team');
    const isDemoAdmin = roles.has('DEMO_ADMIN');
    const isAcademicHead = roles.has('ACADEMIC_HEAD');
    const isOperationsManager = roles.has('OPERATIONS_MANAGER');
    const isSalesHead = roles.has('SALES_HEAD') || roles.has('SALES_MANAGER') || userPerms.has('lead.manage_team');
    const isCoordinator = roles.has('DEMO_COORDINATOR') || userPerms.has('demo.coordinate');
    const isTutor = roles.has('TUTOR') || userPerms.has('demo.read_assigned');
    const isSalesCounsellor = roles.has('SALES_COUNSELLOR') || userPerms.has('demo.read_own');

    // Company-wide demo access: CEO, DEMO_HEAD, DEMO_ADMIN, ACADEMIC_HEAD, OPERATIONS_MANAGER,
    // or holding demo.manage_all / demo.read_all
    const isCompanyWide = (
      isCeo ||
      isDemoHead ||
      isDemoAdmin ||
      isAcademicHead ||
      isOperationsManager ||
      userPerms.has('demo.manage_all') ||
      userPerms.has('demo.read_all')
    );

    // The Sales Head follows demos but never changes one (owner decision 2026-12-28), whatever permissions the role holds.
    // Booking a new demo is separate and stays allowed. Someone who also has a demo staff role keeps that role's rights.
    const isViewOnly =
      (roles.has('SALES_HEAD') || roles.has('SALES_MANAGER')) && !DEMO_STAFF_ROLES.some((role) => roles.has(role));

    return {
      isViewOnly,
      perms: userPerms,
      roles,
      isCeo,
      isDemoHead,
      isDemoAdmin,
      isAcademicHead,
      isOperationsManager,
      isSalesHead,
      isCoordinator,
      isTutor,
      isSalesCounsellor,
      isCompanyWide,
    };
  }

  private refuseViewOnly(actor: Awaited<ReturnType<typeof this.getDemoActorContext>>): void {
    if (actor.isViewOnly) throw new ForbiddenException('Sales Head can view demos but not change them.');
  }

  /**
   * The Demo team shares the demo on WhatsApp as well as Sales (owner decision 2026-12-28): the Demo Head and Demo
   * Admin on any demo, a coordinator on the demos they coordinate. What the parent said is saved by Sales only.
   */
  private isDemoTeamFor(
    actor: Awaited<ReturnType<typeof this.getDemoActorContext>>,
    booking: { coordinatorId?: string | null } | null,
    userId: string,
  ): boolean {
    return actor.roles.has('DEMO_HEAD') || actor.isDemoAdmin || Boolean(booking?.coordinatorId && booking.coordinatorId === userId);
  }

  /**
   * Only Sales saves what the parent said (owner decision 2026-12-31): the lead's counsellor, or whoever booked it while
   * the lead has no owner. The CEO may too. The Demo team keeps Complete and No-Show.
   */
  private assertUpdatesParent(
    actor: Awaited<ReturnType<typeof this.getDemoActorContext>>,
    leadOwnerId: string | null | undefined,
    bookedByUserId: string | null | undefined,
    userId: string,
  ): void {
    const isSales = leadOwnerId ? leadOwnerId === userId : Boolean(bookedByUserId && bookedByUserId === userId);
    if (!isSales && !actor.isCeo && !actor.perms.has('lead.manage_all')) {
      throw new ForbiddenException("Only the lead's Sales Counsellor can update the parent status.");
    }
  }

  /** A tutor never sees the coordinator's review of the tutor (internal; owner decision 2026-12-11). */
  private hidesTutorReview(actor: Awaited<ReturnType<typeof this.getDemoActorContext>>): boolean {
    return actor.isTutor && !actor.isCompanyWide && !actor.isCoordinator && !actor.isSalesHead;
  }

  private withoutTutorReview<T>(record: T): T {
    if (!record || typeof record !== 'object') return record;
    const { tutorWentWell: _w, tutorNeedsImprovement: _n, ...rest } = record as Record<string, unknown>;
    return rest as T;
  }

  private stripTutorReview(demo: any): any {
    if (!demo) return demo;
    const out = { ...demo };
    if (out.feedbackRecord) out.feedbackRecord = this.withoutTutorReview(out.feedbackRecord);
    if (Array.isArray(out.feedback)) out.feedback = out.feedback.map((f: any) => this.withoutTutorReview(f));
    if (out.booking?.feedbackRecord) out.booking = { ...out.booking, feedbackRecord: this.withoutTutorReview(out.booking.feedbackRecord) };
    return out;
  }

  async buildDemoVisibilityWhere(actor: Awaited<ReturnType<typeof this.getDemoActorContext>>, userId: string) {
    const where: any = {};

    if (actor.isCompanyWide || actor.isSalesHead) {
      // Company-wide / Sales Head: no scoping restrictions on demos
      return where;
    }

    if (actor.isCoordinator) {
      // Demo Coordinator: restricted to bookings within their coordinator assignment scope
      let coordinatedDemoIds: string[] = [];
      if (this.prisma?.demoBooking?.findMany) {
        const coordinatedBookings = await this.prisma.demoBooking.findMany({
          where: { coordinatorId: userId },
          select: { id: true, legacyDemoId: true },
        });
        coordinatedDemoIds = coordinatedBookings
          .flatMap((b: any) => [b.id, b.legacyDemoId])
          .filter((id: any): id is string => Boolean(id));
      }
      where.id = { in: coordinatedDemoIds };
      return where;
    }

    if (actor.isTutor) {
      // Tutor: restricted to sessions where they are assigned as tutor
      let multiSessionDemoIds: string[] = [];
      if (this.prisma?.demoSessionTutorAssignment?.findMany) {
        const tutorAssignments = await this.prisma.demoSessionTutorAssignment.findMany({
          where: {
            tutorId: userId,
            status: TutorAssignmentStatus.ACTIVE,
          },
          select: {
            session: {
              select: {
                booking: {
                  select: { id: true, legacyDemoId: true },
                },
              },
            },
          },
        });
        multiSessionDemoIds = tutorAssignments
          .flatMap((a: any) => [a.session?.booking?.id, a.session?.booking?.legacyDemoId])
          .filter((id: any): id is string => Boolean(id));
      }

      if (multiSessionDemoIds.length > 0) {
        where.OR = [
          { tutorId: userId },
          { id: { in: multiSessionDemoIds } },
        ];
      } else {
        where.tutorId = userId;
      }
      return where;
    }

    // Default (e.g. Sales Counsellor): restricted to own assigned leads
    where.student = {
      lead: {
        assignedToUserId: userId,
      },
    };

    return where;
  }

  async getDemos(user: ValidatedUser, query?: { view?: string; status?: string; stage?: string }) {
    const actor = await this.getDemoActorContext(user.id);
    const where = await this.buildDemoVisibilityWhere(actor, user.id);

    if (query?.status) {
      where.status = query.status;
    }

    const now = new Date();
    const startOfToday = indiaDayRange().start;
    const endOfToday = new Date(startOfToday.getTime() + 86400000);

    if (query?.view) {
      if (query.view === 'pending') {
        where.status = DemoStatus.SCHEDULED;
        where.tutorId = null;
      } else if (query.view === 'today') {
        where.scheduledAt = { gte: startOfToday, lt: endOfToday };
      } else if (query.view === 'upcoming') {
        where.scheduledAt = { gte: endOfToday };
      } else if (query.view === 'completed') {
        where.status = DemoStatus.COMPLETED;
      }
    }

    const demos = await this.prisma.demo.findMany({
      where,
      orderBy: { scheduledAt: 'asc' },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            currentGrade: true,
            lead: { select: { id: true, assignedToUserId: true, primaryPhone: true, whatsappNumber: true } },
          },
        },
        subject: { select: { id: true, name: true } },
        curriculum: { select: { id: true, name: true } },
        grade: { select: { id: true, name: true } },
        requirement: { select: { id: true, notes: true, subjectId: true, gradeId: true, curriculumId: true } },
        tutor: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
        bookedByUser: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
      },
    });

    // Hydrate demoBooking data for operational stage and workflow details
    let demoBookings: any[] = [];
    if (this.prisma.demoBooking && demos.length > 0) {
      const demoIds = demos.map((d: any) => d.id);
      demoBookings = await this.prisma.demoBooking.findMany({
        where: {
          OR: [
            { id: { in: demoIds } },
            { legacyDemoId: { in: demoIds } },
          ],
        },
        include: {
          coordinator: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
          parentConfirmedByUser: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
          lead: { select: { id: true, assignedToUserId: true, primaryPhone: true, whatsappNumber: true } },
          attendances: true,
          feedbackRecord: true,
          roadmap: true,
          academicPlan: true,
          sessions: {
            include: {
              subject: true,
              grade: true,
              curriculum: true,
              tutorAssignments: {
                where: { status: TutorAssignmentStatus.ACTIVE },
                include: { tutor: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } } },
              },
            },
            orderBy: { sessionOrder: 'asc' },
          },
        },
      });
    }

    const bookingMap = new Map();
    for (const b of demoBookings.map(onlyWritten)) {
      bookingMap.set(b.id, b);
      if (b.legacyDemoId) bookingMap.set(b.legacyDemoId, b);
    }

    let enrichedDemos = demos.map((d: any) => {
      const booking = bookingMap.get(d.id);
      return {
        ...d,
        booking: booking || null,
        operationalStage: booking?.operationalStage || (
          d.status === DemoStatus.COMPLETED
            ? DemoOperationalStage.COMPLETED
            : d.meetingLink
            ? DemoOperationalStage.LINK_SHARED
            : DemoOperationalStage.VALID_DEMO
        ),
        isRescheduled: booking?.isRescheduled || false,
        coordinator: booking?.coordinator || null,
        preparationNotes: booking?.preparationNotes || null,
        meetingLink: booking?.meetingLink || null,
        meetingPlatform: booking?.meetingPlatform || null,
        parentConfirmedAt: booking?.parentConfirmedAt || null,
        parentConfirmedByUserId: booking?.parentConfirmedByUserId || null,
        parentConfirmedByUser: booking?.parentConfirmedByUser || null,
        parentReply: booking?.parentReply || null,
        parentReplyNote: booking?.parentReplyNote || null,
        parentReplyAt: booking?.parentReplyAt || null,
        salesWhatsAppSharedAt: booking?.salesWhatsAppSharedAt || null,
        feedbackRecord: booking?.feedbackRecord || null,
        roadmap: booking?.roadmap || null,
        academicPlan: booking?.academicPlan || null,
        attendances: booking?.attendances || [],
      };
    });

    // Filter by operational stage if requested
    if (query?.stage) {
      enrichedDemos = enrichedDemos.filter((d: any) => d.operationalStage === query.stage);
    }

    // Filter by specific operational views
    if (query?.view === 'ready_for_sales') {
      enrichedDemos = enrichedDemos.filter(
        (d: any) => d.operationalStage === DemoOperationalStage.LINK_SHARED && !d.parentConfirmedAt,
      );
    } else if (query?.view === 'unassigned') {
      enrichedDemos = enrichedDemos.filter(
        (d: any) => !d.coordinator && d.status !== DemoStatus.COMPLETED && d.status !== DemoStatus.CANCELLED,
      );
    } else if (query?.view === 'my_queue') {
      enrichedDemos = enrichedDemos.filter(
        (d: any) =>
          (d.coordinator && d.coordinator.id === user.id) ||
          (d.student?.lead?.assignedToUserId === user.id) ||
          (d.bookedByUser?.id === user.id),
      );
    } else if (query?.view === 'overdue') {
      enrichedDemos = enrichedDemos.filter(
        (d: any) =>
          new Date(d.scheduledAt).getTime() < now.getTime() &&
          d.status !== DemoStatus.COMPLETED &&
          d.status !== DemoStatus.CANCELLED &&
          d.status !== DemoStatus.NO_SHOW,
      );
    }

    if (this.hidesTutorReview(actor)) return enrichedDemos.map((d: any) => this.stripTutorReview(d));
    return enrichedDemos;
  }

  async getSummary(user: ValidatedUser) {
    const actor = await this.getDemoActorContext(user.id);
    const where = await this.buildDemoVisibilityWhere(actor, user.id);

    const now = new Date();
    const startOfToday = indiaDayRange().start;
    const endOfToday = new Date(startOfToday.getTime() + 86400000);

    const [todayCount, upcomingCount, completedTodayCount, cancelledTodayCount, noShowTodayCount, pendingCount] = await Promise.all([
      this.prisma.demo.count({
        where: { ...where, scheduledAt: { gte: startOfToday, lt: endOfToday } },
      }),
      this.prisma.demo.count({
        where: { ...where, scheduledAt: { gte: endOfToday } },
      }),
      this.prisma.demo.count({
        where: { ...where, status: DemoStatus.COMPLETED, scheduledAt: { gte: startOfToday, lt: endOfToday } },
      }),
      this.prisma.demo.count({
        where: { ...where, status: DemoStatus.CANCELLED, scheduledAt: { gte: startOfToday, lt: endOfToday } },
      }),
      this.prisma.demo.count({
        where: { ...where, status: DemoStatus.NO_SHOW, scheduledAt: { gte: startOfToday, lt: endOfToday } },
      }),
      this.prisma.demo.count({
        where: { ...where, status: DemoStatus.SCHEDULED, tutorId: null },
      }),
    ]);

    // Operational stages counts from DemoBooking
    const stageCounts: Record<string, number> = {
      VALID_DEMO: 0,
      PREPARATION: 0,
      TUTOR_ASSIGNED: 0,
      LINK_SHARED: 0,
      PARENT_CONFIRMATION: 0,
      COMPLETED: 0,
      NOT_SHOW: 0,
      CANCELLED: 0,
      RESCHEDULED: 0,
    };
    let readyForSalesCount = 0;
    let unassignedCount = 0;
    let myQueueCount = 0;
    let overdueCount = 0;

    if (this.prisma.demoBooking) {
      // The cards and stage counts cover only the demos this person may see, as the list does. They used to count every
      // booking in the company, so a Sales Counsellor's "Overdue" was the company total and never matched their list.
      let bookingScope: Record<string, unknown> = {};
      if (Object.keys(where).length > 0) {
        const visibleIds = (await this.prisma.demo.findMany({ where, select: { id: true } })).map((d: { id: string }) => d.id);
        bookingScope = { OR: [{ id: { in: visibleIds } }, { legacyDemoId: { in: visibleIds } }] };
      }
      const activeBookings = await this.prisma.demoBooking.findMany({
        where: bookingScope,
        select: {
          id: true,
          operationalStage: true,
          status: true,
          coordinatorId: true,
          parentConfirmedAt: true,
          scheduledDate: true,
          bookedByUserId: true,
          lead: { select: { assignedToUserId: true } },
        },
      });

      for (const b of activeBookings) {
        if (b.operationalStage && stageCounts[b.operationalStage] !== undefined) {
          stageCounts[b.operationalStage]++;
        }
        if (b.operationalStage === DemoOperationalStage.LINK_SHARED && !b.parentConfirmedAt) {
          readyForSalesCount++;
        }
        if (!b.coordinatorId && b.status !== DemoBookingStatus.COMPLETED && b.status !== DemoBookingStatus.CANCELLED) {
          unassignedCount++;
        }
        if (
          (b.coordinatorId === user.id) ||
          (b.lead?.assignedToUserId === user.id) ||
          (b.bookedByUserId === user.id)
        ) {
          myQueueCount++;
        }
        if (
          new Date(b.scheduledDate).getTime() < now.getTime() &&
          b.status !== DemoBookingStatus.COMPLETED &&
          b.status !== DemoBookingStatus.CANCELLED &&
          b.status !== DemoBookingStatus.NO_SHOW
        ) {
          overdueCount++;
        }
      }
    }

    return {
      today: todayCount,
      upcoming: upcomingCount,
      completedToday: completedTodayCount,
      cancelledToday: cancelledTodayCount,
      noShowToday: noShowTodayCount,
      pending: pendingCount,
      readyForSales: readyForSalesCount,
      unassigned: unassignedCount,
      myQueue: myQueueCount,
      overdue: overdueCount,
      stages: stageCounts,
    };
  }

  /**
   * Tutors to suggest for a demo, best match first. Left out are only those who cannot take it: another demo or a class at that
   * very time, blocked time, or a day they are away. Set hours decide the availability match but hide nobody, as the Demo
   * team may still agree a time with the tutor.
   */
  async getTutorSuggestions(id: string, user: ValidatedUser) {
    const demo = await this.prisma.demo.findUnique({
      where: { id },
      include: {
        requirement: true,
        subject: true,
        grade: true,
        curriculum: true,
      },
    });

    if (!demo) throw new NotFoundException('Demo not found');

    const scheduledDate = new Date(demo.scheduledAt);
    const durationMinutes = demo.durationMinutes || 60;
    const end = new Date(scheduledDate.getTime() + durationMinutes * 60000);

    const tutors = await (this.prisma.user as any).findMany({
      where: {
        status: { in: DEMO_TUTOR_USER_STATUSES },
        userRoles: {
          some: {
            role: { code: 'TUTOR' },
          },
        },
      },
      include: {
        employee: {
          include: {
            tutorProfile: {
              include: {
                subjects: { where: { isActive: true } },
                grades: { where: { isActive: true } },
                curricula: { where: { isActive: true } },
                availability: { where: { isActive: true } },
              },
            },
          },
        },
      },
    });

    const busy = await this.tutorsInAnotherDemo(demo.id, (tutors as any[]).map((t) => t.id), scheduledDate, end);
    const from = localMoment(scheduledDate, BUSINESS_TIMEZONE);
    const until = localMoment(end, BUSINESS_TIMEZONE);
    const endMinute = until.date === from.date ? until.minutes : 24 * 60;
    const clock = (t: Date) => minutesToClock(t.getUTCHours() * 60 + t.getUTCMinutes());
    const calendars = await loadCalendars(
      this.prisma as unknown as PrismaTxClient,
      (tutors as any[]).filter((t) => t.employee?.tutorProfile).map((t) => ({
        tutorProfileId: t.employee.tutorProfile.id,
        userId: t.id,
        employeeId: t.employee.id,
        windows: t.employee.tutorProfile.availability.map((s: any): AvailabilityWindow => ({ day: s.dayOfWeek as DayNumber, start: clock(s.startTime), end: clock(s.endTime) })),
      })),
      { from: from.date, to: from.date, withStudentNames: false, timeZone: BUSINESS_TIMEZONE, withoutDemos: true },
    );

    const suggestions = [];

    for (const tutor of (tutors as any[])) {
      if (busy.has(tutor.id)) continue;
      const calendar = calendars.get(tutor.employee?.tutorProfile?.id);
      const day = calendar && resolveDay(calendar, from.date);
      if (day?.closed) continue;
      if (day?.classes.some((c) => c.startMinute < endMinute && from.minutes < c.endMinute)) continue;
      if (day?.blocked.some((b) => b.start < endMinute && from.minutes < b.end)) continue;

      const emp = tutor.employee;
      const profile = emp?.tutorProfile;
      let score = 0;
      const matchReasons: string[] = [];

      if (profile) {
        if (demo.subjectId && profile.subjects?.some((s: any) => s.subjectId === demo.subjectId)) {
          score += 40;
          matchReasons.push('Subject match');
        }
        if (demo.gradeId && profile.grades?.some((g: any) => g.gradeId === demo.gradeId)) {
          score += 30;
          matchReasons.push('Grade match');
        }
        if (demo.curriculumId && profile.curricula?.some((c: any) => c.curriculumId === demo.curriculumId)) {
          score += 20;
          matchReasons.push('Curriculum match');
        }
        // Hours until midnight are stored as 23:59.
        if (day && checkWindow(day, from.minutes, Math.min(endMinute, 24 * 60 - 1)).status === 'AVAILABLE') {
          score += 10;
          matchReasons.push('Availability match');
        } else if (day?.configured) {
          matchReasons.push('Outside their hours');
        }
      }

      suggestions.push({
        id: tutor.id,
        email: tutor.email,
        firstName: emp?.firstName || '',
        lastName: emp?.lastName || '',
        score,
        matchReasons,
        teachingExperience: profile?.teachingExperience || 0,
        isAvailable: true,
      });
    }

    suggestions.sort((a, b) => b.score - a.score);
    return suggestions;
  }

  /** Which of these tutors have another open demo at the same time. An old demo that was never closed does not count. */
  private async tutorsInAnotherDemo(demoId: string, tutorIds: string[], start: Date, end: Date): Promise<Set<string>> {
    const [demos, assignments] = await Promise.all([
      this.prisma.demo.findMany({
        where: { id: { not: demoId }, tutorId: { in: tutorIds }, status: { in: [DemoStatus.SCHEDULED, DemoStatus.ASSIGNED] }, scheduledAt: { lt: end } },
        select: { tutorId: true, scheduledAt: true, durationMinutes: true },
      }),
      this.prisma.demoSessionTutorAssignment.findMany({
        where: {
          tutorId: { in: tutorIds },
          status: TutorAssignmentStatus.ACTIVE,
          session: {
            status: { in: [DemoSessionStatus.SCHEDULED, DemoSessionStatus.ASSIGNED, DemoSessionStatus.IN_PROGRESS] },
            scheduledStart: { lt: end },
            scheduledEnd: { gt: start },
          },
        },
        select: { tutorId: true, session: { select: { booking: { select: { id: true, legacyDemoId: true } } } } },
      }),
    ]);
    const busy = new Set<string>();
    for (const d of demos) if (d.tutorId && d.scheduledAt.getTime() + d.durationMinutes * 60000 > start.getTime()) busy.add(d.tutorId);
    // This demo's own sessions do not count, the same as when a tutor is assigned.
    for (const a of assignments) if (a.session.booking.legacyDemoId !== demoId && a.session.booking.id !== demoId) busy.add(a.tutorId);
    return busy;
  }

  async searchTutors(query: string) {
    const tutors = await (this.prisma.user as any).findMany({
      where: {
        status: { in: DEMO_TUTOR_USER_STATUSES },
        userRoles: {
          some: {
            role: { code: 'TUTOR' },
          },
        },
        OR: query ? [
          { email: { contains: query, mode: 'insensitive' } },
          { employee: { firstName: { contains: query, mode: 'insensitive' } } },
          { employee: { lastName: { contains: query, mode: 'insensitive' } } },
        ] : undefined,
      },
      take: 10,
      include: {
        employee: {
          select: { firstName: true, lastName: true },
        },
      },
    });

    return (tutors as any[]).map((t) => ({
      id: t.id,
      email: t.email,
      firstName: t.employee?.firstName || '',
      lastName: t.employee?.lastName || '',
    }));
  }

  /**
   * What the Demo team checks about a tutor before choosing them. Pay, address, bank and hiring remarks are left out on
   * purpose: the Demo team does not see those.
   */
  async getTutorDetails(tutorId: string) {
    const tutor = await this.prisma.user.findFirst({
      where: { id: tutorId, userRoles: { some: { role: { code: 'TUTOR' } } } },
      select: {
        id: true,
        email: true,
        employee: {
          select: {
            firstName: true,
            lastName: true,
            phone: true,
            tutorProfile: {
              select: {
                tutorCode: true,
                teachingExperience: true,
                bio: true,
                subjects: { where: { isActive: true }, select: { subject: { select: { name: true } } }, orderBy: { subject: { name: 'asc' } } },
                grades: { where: { isActive: true }, select: { grade: { select: { name: true } } }, orderBy: { grade: { sortOrder: 'asc' } } },
                curricula: { where: { isActive: true }, select: { curriculum: { select: { name: true } } }, orderBy: { curriculum: { name: 'asc' } } },
                qualifications: { where: { isActive: true }, select: { name: true, institution: true, yearOfCompletion: true }, orderBy: { yearOfCompletion: 'desc' } },
                availability: { where: { isActive: true }, select: { dayOfWeek: true, startTime: true, endTime: true } },
                personalDetails: { select: { gender: true } },
                tutorLead: { select: { phone: true, phoneNormalized: true, languages: { select: { language: { select: { name: true } } } } } },
              },
            },
          },
        },
      },
    });
    if (!tutor) throw new NotFoundException('Tutor not found');
    const demosCompleted = await this.prisma.demo.count({ where: { tutorId, status: DemoStatus.COMPLETED } });

    const profile = tutor.employee?.tutorProfile;
    const lead = profile?.tutorLead;
    const now = new Date();
    const india = localMoment(now, 'Asia/Kolkata');
    const business = localMoment(now, BUSINESS_TIMEZONE);
    const offset = india.minutes - business.minutes + Math.sign(india.date.localeCompare(business.date)) * 1440;
    return {
      id: tutor.id,
      name: `${tutor.employee?.firstName ?? ''} ${tutor.employee?.lastName ?? ''}`.trim() || tutor.email,
      email: tutor.email,
      phone: tutor.employee?.phone || (lead?.phoneNormalized ? `+${lead.phoneNormalized}` : lead?.phone) || null,
      tutorCode: profile?.tutorCode ?? null,
      gender: profile?.personalDetails?.gender ?? null,
      experienceYears: profile?.teachingExperience ?? null,
      bio: profile?.bio?.trim() || null,
      subjects: profile?.subjects.map((s) => s.subject.name) ?? [],
      grades: profile?.grades.map((g) => g.grade.name) ?? [],
      curricula: profile?.curricula.map((c) => c.curriculum.name) ?? [],
      languages: lead?.languages.map((l) => l.language.name) ?? [],
      qualifications: profile?.qualifications.map((q) => ({ name: q.name, institution: q.institution, year: q.yearOfCompletion })) ?? [],
      weeklyHours: shiftWeeklyHours(profile?.availability ?? [], offset),
      demosCompleted,
    };
  }

  async getDemoById(id: string, user: ValidatedUser) {
    let demo = await this.prisma.demo.findUnique({
      where: { id },
      include: {
        student: { 
          select: { 
            id: true, firstName: true, lastName: true, currentGrade: true, cityLocation: true,
            schoolName: true, notes: true, classStartTime: true, classEndTime: true, classDays: true, teachingLanguage: true,
            lead: { select: { id: true, assignedToUserId: true } }
          } 
        },
        subject: true,
        curriculum: true,
        grade: true,
        requirement: { select: { notes: true } },
        tutor: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
        feedback: true
      }
    });

    // Attach or locate multi-session booking data
    let booking: any = null;
    if (this.prisma.demoBooking) {
      booking = await this.prisma.demoBooking.findFirst({
        where: {
          OR: [
            { id },
            { legacyDemoId: id },
            ...(demo ? [{ id: demo.id }, { legacyDemoId: demo.id }] : []),
          ],
        },
        include: {
          sessions: {
            include: {
              subject: true,
              grade: true,
              curriculum: true,
              tutorAssignments: {
                include: {
                  tutor: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
                },
                orderBy: { assignmentSequence: 'desc' },
              },
              attendances: true,
              exceptions: true,
            },
            orderBy: { sessionOrder: 'asc' },
          },
          attendances: true,
          feedbackRecord: true,
          roadmap: true,
          academicPlan: true,
          rescheduleHistory: true,
          coordinator: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
          stageHistory: {
            include: {
              changedByUser: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
            },
            orderBy: { changedAt: 'desc' },
          },
          meetingLinkHistory: {
            include: {
              sharedByUser: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
            },
            orderBy: { createdAt: 'desc' },
          },
          preparedByUser: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
          linkSharedByUser: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
          parentConfirmedByUser: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
          whatsappOpenedByUser: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
          lead: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              primaryPhone: true,
              whatsappNumber: true,
              status: true,
              assignedToUserId: true,
              assignedToUser: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
            },
          },
        },
      });
    }

    if (!demo && booking && booking.legacyDemoId) {
      demo = await this.prisma.demo.findUnique({
        where: { id: booking.legacyDemoId },
        include: {
          student: { 
            select: { 
              id: true, firstName: true, lastName: true, currentGrade: true, cityLocation: true,
              schoolName: true, notes: true, classStartTime: true, classEndTime: true, classDays: true, teachingLanguage: true,
              lead: { select: { id: true, assignedToUserId: true } }
            } 
          },
          subject: true,
          curriculum: true,
          grade: true,
          requirement: { select: { notes: true } },
          tutor: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
          feedback: true
        }
      });
    }

    if (!demo && !booking) {
      throw new NotFoundException('Demo not found');
    }
    booking = onlyWritten(booking);

    // Role and Scope Authorization
    const actor = await this.getDemoActorContext(user.id);

    if (!actor.isCompanyWide && !actor.isSalesHead) {
      // Check if user is the assigned coordinator for this booking
      const isAssignedCoordinator = Boolean(
        booking?.coordinatorId && booking.coordinatorId === user.id
      );

      // Check if user is assigned tutor
      let isAssignedTutor = false;
      if (actor.isTutor) {
        if (demo?.tutorId === user.id) {
          isAssignedTutor = true;
        } else if (booking?.sessions) {
          isAssignedTutor = booking.sessions.some((s: any) =>
            s.tutorAssignments?.some(
              (a: any) => a.tutorId === user.id && (a.status === 'ACTIVE' || a.status === TutorAssignmentStatus.ACTIVE)
            )
          );
        }
      }

      // Check if user is lead owner or booker
      const isLeadOwner = Boolean(
        (demo?.student?.lead?.assignedToUserId && demo.student.lead.assignedToUserId === user.id) ||
        (booking?.lead?.assignedToUserId && booking.lead.assignedToUserId === user.id)
      );
      const isBooker = Boolean(
        (demo?.bookedByUserId && demo.bookedByUserId === user.id) ||
        (booking?.bookedByUserId && booking.bookedByUserId === user.id)
      );

      if (!isAssignedCoordinator && !isAssignedTutor && !isLeadOwner && !isBooker) {
        if (actor.isCoordinator) {
          throw new ForbiddenException('You can only view demos assigned to you for coordination');
        }
        if (actor.isTutor) {
          throw new ForbiddenException('You can only view your assigned demos');
        }
        throw new ForbiddenException('You can only view demos for your assigned leads');
      }
    }

    // Fetch Audit Logs and Reschedule History
    let auditLogs: any[] = [];
    if ((this.prisma as any).auditEvent) {
      const entityIds = Array.from(new Set([id, demo?.id, booking?.id].filter(Boolean))) as string[];
      const events = await (this.prisma as any).auditEvent.findMany({
        where: {
          entityType: { in: ['demo', 'Demo', 'demo_booking', 'DemoBooking'] },
          entityId: { in: entityIds },
        },
        // The history names the person, never their id.
        include: { actor: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } } },
        orderBy: { timestamp: 'desc' },
      });
      auditLogs = events.map((e: any) => ({
        ...e,
        createdAt: e.timestamp || e.createdAt,
      }));
    }

    // Format tutor details defensively
    const formattedTutor = demo?.tutor ? {
      id: demo.tutor.id,
      email: demo.tutor.email,
      firstName: demo.tutor.employee?.firstName || '',
      lastName: demo.tutor.employee?.lastName || '',
      employee: demo.tutor.employee,
    } : null;

    // Format sessions tutor details defensively
    if (booking?.sessions) {
      booking.sessions = booking.sessions.map((s: any) => ({
        ...s,
        tutorAssignments: (s.tutorAssignments || []).map((ta: any) => ({
          ...ta,
          tutor: ta.tutor ? {
            id: ta.tutor.id,
            email: ta.tutor.email,
            firstName: ta.tutor.employee?.firstName || '',
            lastName: ta.tutor.employee?.lastName || '',
            employee: ta.tutor.employee,
          } : null,
        })),
      }));
    }

    // Build the synthesized or augmented response
    const baseData = demo || {
      id: booking.id,
      businessId: booking.businessId,
      studentId: booking.studentId,
      status: booking.status,
      scheduledAt: booking.scheduledDate,
      durationMinutes: booking.totalDurationMin,
      subjectId: booking.sessions?.[0]?.subjectId,
      subject: booking.sessions?.[0]?.subject,
      gradeId: booking.sessions?.[0]?.gradeId,
      grade: booking.sessions?.[0]?.grade,
      curriculumId: booking.sessions?.[0]?.curriculumId,
      curriculum: booking.sessions?.[0]?.curriculum,
      requirement: null,
      feedback: booking.feedbackRecord ? [booking.feedbackRecord] : [],
      tutor: null,
      student: null,
    };

    const result: any = {
      ...baseData,
      tutor: formattedTutor || baseData.tutor,
      booking: booking || undefined,
      operationalStage: booking?.operationalStage || (baseData.status === DemoStatus.COMPLETED ? DemoOperationalStage.COMPLETED : DemoOperationalStage.VALID_DEMO),
      isRescheduled: booking?.isRescheduled || false,
      coordinator: booking?.coordinator || null,
      preparationNotes: booking?.preparationNotes || null,
      preparedByUserId: booking?.preparedByUserId || null,
      preparedByUser: booking?.preparedByUser || null,
      meetingLink: booking?.meetingLink || null,
      meetingPlatform: booking?.meetingPlatform || null,
      linkSharedAt: booking?.linkSharedAt || null,
      linkSharedByUser: booking?.linkSharedByUser || null,
      parentConfirmedAt: booking?.parentConfirmedAt || null,
      confirmationChannel: booking?.confirmationChannel || null,
      parentConfirmationChannel: booking?.confirmationChannel || null,
      confirmationNotes: booking?.confirmationNotes || null,
      parentConfirmationNotes: booking?.confirmationNotes || null,
      parentConfirmedByUser: booking?.parentConfirmedByUser || null,
      parentReply: booking?.parentReply || null,
      parentReplyNote: booking?.parentReplyNote || null,
      parentReplyAt: booking?.parentReplyAt || null,
      whatsappOpenedAt: booking?.whatsappOpenedAt || null,
      whatsappOpenedByUser: booking?.whatsappOpenedByUser || null,
      stageHistory: booking?.stageHistory || [],
      meetingLinkHistory: booking?.meetingLinkHistory || [],
      auditLogs: auditLogs || [],
      feedbackRecord: booking?.feedbackRecord ?? (Array.isArray(demo?.feedback) ? (demo.feedback[0] ?? null) : (demo?.feedback ?? null)),
      roadmap: booking?.roadmap || null,
      academicPlan: booking?.academicPlan || null,
      attendances: booking?.attendances || [],
    };

    if (result.student && typeof result.student === 'object') {
      const { lead, ...studentWithoutLead } = result.student;
      result.student = studentWithoutLead;
    }

    if (this.hidesTutorReview(actor)) return this.stripTutorReview(result);

    // What happened in the student's other demos. Not for a tutor, who sees only the demos they teach.
    const studentId: string | undefined = demo?.studentId ?? booking?.studentId;
    if (studentId) {
      const ownerId = demo?.student?.lead?.assignedToUserId ?? booking?.lead?.assignedToUserId;
      const all = await studentDemos(this.prisma, studentId, this.opensDemosAs(actor, ownerId, user.id));
      result.otherDemos = all.filter((d) => ![demo?.id, booking?.id, booking?.legacyDemoId].includes(d.id));
    }
    const leadId: string | undefined = booking?.lead?.id ?? demo?.student?.lead?.id;
    result.canOpenLead = Boolean(leadId) && (await this.opensLead(leadId as string, actor, demo?.student?.lead?.assignedToUserId ?? booking?.lead?.assignedToUserId, user.id));
    return result;
  }

  /** The same people getDemoById lets in, for each demo of one student. */
  private opensDemosAs(actor: Awaited<ReturnType<typeof this.getDemoActorContext>>, ownerId: string | null | undefined, userId: string): CanOpenDemo {
    if (actor.isCompanyWide || actor.isSalesHead || ownerId === userId) return () => true;
    return (d) => d.coordinatorId === userId || d.bookedByUserId === userId || (actor.isTutor && d.tutorIds.includes(userId));
  }

  /** Whether the lead page would open: its counsellor, whoever reads every lead, or the Demo team on a family it works with. */
  private async opensLead(leadId: string, actor: Awaited<ReturnType<typeof this.getDemoActorContext>>, ownerId: string | null | undefined, userId: string): Promise<boolean> {
    if (!actor.perms.has('lead.read')) return false;
    if (ownerId === userId || actor.perms.has('lead.read-all')) return true;
    return demoTeamWorksOnLead(this.prisma, leadId, userId, actor.perms);
  }

  async rescheduleDemo(id: string, dto: RescheduleDemoDto, user: ValidatedUser) {
    const actor = await this.getDemoActorContext(user.id);
    this.refuseViewOnly(actor);

    const start = new Date(dto.scheduledAt);
    const end = new Date(start.getTime() + dto.durationMinutes * 60000);

    // Nobody moves a demo to a time that has already passed: it would be overdue the moment it is saved (DMO-0011 on staging,
    // 2026-12-14). Owner decision 2026-12-17; before this, company-wide staff and the Sales Head could.
    if (Number.isNaN(start.getTime()) || start < new Date()) {
      throw new BadRequestException('A demo cannot be moved to a time that has already passed. Choose a later time.');
    }

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const demo = await tx.demo.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          tutorId: true,
          scheduledAt: true,
          bookedByUserId: true,
          studentId: true,
          student: { select: { leadId: true, lead: { select: { assignedToUserId: true } } } },
        },
      });
      if (!demo) throw new NotFoundException('Demo not found');

      let booking: any = null;
      if (tx.demoBooking?.findFirst) {
        booking = await tx.demoBooking.findFirst({
          where: { OR: [{ id }, { legacyDemoId: id }] },
        });
      }

      const terminalStates: DemoStatus[] = [DemoStatus.COMPLETED, DemoStatus.CANCELLED];
      if (terminalStates.includes(demo.status)) {
        throw new BadRequestException('This demo is finished or cancelled, so it cannot be moved.');
      }

      const isAssignedCoordinator = Boolean(booking?.coordinatorId && booking.coordinatorId === user.id);
      const isLeadOwnerOrBooker = Boolean(
        demo.bookedByUserId === user.id ||
        (demo.student?.lead?.assignedToUserId && demo.student.lead.assignedToUserId === user.id)
      );

      if (demo.status === DemoStatus.ASSIGNED && !actor.isCompanyWide && !actor.isSalesHead && !isAssignedCoordinator) {
        throw new ForbiddenException('Only the demo team can move this demo now.');
      }

      if ((demo.status === DemoStatus.SCHEDULED || demo.status === DemoStatus.NO_SHOW) && !actor.isCompanyWide && !actor.isSalesHead && !isAssignedCoordinator && !isLeadOwnerOrBooker) {
        throw new ForbiddenException('You can only move demos you booked.');
      }

      const effectiveBookingId = booking?.id || demo.id;

      // An older booking can hold several subjects, one session each, back to back. Moving it moves every subject by the same
      // amount, keeping each one's order and length; setting them all to the one new start put both subjects on top of each other.
      // Bookings made since 2026-12-10 have one subject each, so moving one never touches another.
      const bookingSessions: Array<{ id: string; scheduledStart: Date; scheduledEnd: Date; durationMinutes: number; tutorAssignments?: unknown[] }> =
        tx.demoSession?.findMany
          ? await tx.demoSession.findMany({
              where: { bookingId: effectiveBookingId },
              include: { tutorAssignments: { where: { status: TutorAssignmentStatus.ACTIVE } } },
              orderBy: { sessionOrder: 'asc' },
            })
          : [];
      // A new time keeps the tutors, so a booking whose subjects all have a tutor stays Assigned instead of falling back to
      // Scheduled (which put it in the No tutor queue).
      const keepsTutors = bookingSessions.length > 0
        ? bookingSessions.every((s) => (s.tutorAssignments?.length ?? 0) > 0)
        : Boolean(demo.tutorId);
      const combined = !dto.sessionId && bookingSessions.length > 1;
      const firstStart = combined ? new Date(Math.min(...bookingSessions.map((x) => new Date(x.scheduledStart).getTime()))) : null;
      const shiftMs = firstStart ? start.getTime() - firstStart.getTime() : 0;
      const lastEnd = combined ? Math.max(...bookingSessions.map((x) => new Date(x.scheduledEnd).getTime())) : 0;
      const spanEnd = combined ? new Date(lastEnd + shiftMs) : end;
      const spanMinutes = combined ? Math.round((spanEnd.getTime() - start.getTime()) / 60000) : dto.durationMinutes;

      await this.checkOverlap(tx, demo.studentId, demo.tutorId, start, spanEnd, demo.id, effectiveBookingId);

      const updated = await tx.demo.update({
        where: { id },
        data: {
          scheduledAt: start,
          durationMinutes: spanMinutes,
          status: demo.status === DemoStatus.NO_SHOW ? (demo.tutorId ? DemoStatus.ASSIGNED : DemoStatus.SCHEDULED) : undefined,
        }
      });

      if (tx.demoBooking) {
        const oldStage = booking?.operationalStage;
        await tx.demoBooking.updateMany({
          where: { id: effectiveBookingId },
          data: {
            scheduledDate: start,
            totalDurationMin: spanMinutes,
            isRescheduled: true,
            operationalStage: DemoOperationalStage.RESCHEDULED,
            parentConfirmedAt: null,
            parentConfirmedByUserId: null,
            parentReply: null,
            parentReplyNote: null,
            parentReplyAt: null,
            parentReplyBy: null,
            confirmationNotes: null,
            confirmationChannel: null,
            linkSharedAt: null,
            linkSharedByUserId: null,
            status: keepsTutors ? DemoBookingStatus.ASSIGNED : DemoBookingStatus.SCHEDULED,
          },
        });

        if (tx.demoBookingRescheduleHistory) {
          await tx.demoBookingRescheduleHistory.create({
            data: {
              bookingId: effectiveBookingId,
              previousDate: demo.scheduledAt,
              newDate: start,
              reason: dto.reason,
              rescheduledByUserId: user.id,
            },
          });
        }

        if (tx.demoOperationalStageHistory) {
          await tx.demoOperationalStageHistory.create({
            data: {
              bookingId: effectiveBookingId,
              previousStage: oldStage,
              newStage: DemoOperationalStage.RESCHEDULED,
              changedByUserId: user.id,
              reason: dto.reason,
            },
          });
        }
      }

      if (tx.demoSession) {
        const targetSessionId = dto.sessionId;
        const sessions = await tx.demoSession.findMany({
          where: {
            bookingId: effectiveBookingId,
            ...(targetSessionId ? { id: targetSessionId } : {}),
          },
          include: {
            tutorAssignments: {
              where: { status: TutorAssignmentStatus.ACTIVE },
            },
          },
          orderBy: { sessionOrder: 'asc' },
        });
        for (const session of sessions) {
          const hasActiveTutor = session.tutorAssignments && session.tutorAssignments.length > 0;
          // Combined booking: each subject keeps its own length and place, shifted together.
          const newStart = combined ? new Date(new Date(session.scheduledStart).getTime() + shiftMs) : start;
          const newEnd = combined ? new Date(new Date(session.scheduledEnd).getTime() + shiftMs) : end;
          await tx.demoSession.update({
            where: { id: session.id },
            data: {
              scheduledStart: newStart,
              scheduledEnd: newEnd,
              durationMinutes: combined ? session.durationMinutes : dto.durationMinutes,
              isRescheduled: true,
              status: hasActiveTutor ? DemoSessionStatus.ASSIGNED : DemoSessionStatus.SCHEDULED,
            },
          });
        }
      }

      await tx.demoRescheduleHistory.create({
        data: {
          demoId: id,
          previousScheduledAt: demo.scheduledAt,
          newScheduledAt: start,
          reason: dto.reason,
          rescheduledByUserId: user.id
        }
      });

      // A missed demo with a new time is open again, so the lead is Demo booked again.
      if (demo.status === DemoStatus.NO_SHOW && demo.student?.leadId) {
        await this.syncLeadDemoStatus(tx, demo.student.leadId, user.id, 'Missed demo given a new time', {
          onlyFrom: DEMO_STAGE_LEAD_STATUSES,
          hasOpenDemo: true,
        });
      }

      await this.audit.recordInTx(tx, {
        entityType: 'demo',
        entityId: id,
        action: 'DEMO_RESCHEDULED',
        actorUserId: user.id,
        oldValue: { scheduledAt: demo.scheduledAt },
        newValue: { scheduledAt: start },
        reason: dto.reason,
      });

      if (demo.tutorId) {
        await this.notificationsQueue.add('send', {
          recipientUserId: demo.tutorId,
          type: 'DEMO_RESCHEDULED',
          entityType: 'demo',
          entityId: demo.id,
          message: 'Your assigned Demo has been rescheduled',
        });
      }

      return updated;
    });
  }

  async editDemo(id: string, dto: EditDemoDto, user: ValidatedUser) {
    const actor = await this.getDemoActorContext(user.id);
    this.refuseViewOnly(actor);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const demo = await tx.demo.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          bookedByUserId: true,
          studentId: true,
          requirementId: true,
          scheduledAt: true,
          durationMinutes: true,
          student: { select: { leadId: true, lead: { select: { assignedToUserId: true } } } },
        },
      });
      if (!demo) throw new NotFoundException('Demo not found');

      let booking: any = null;
      if (tx.demoBooking?.findFirst) {
        booking = await tx.demoBooking.findFirst({
          where: { OR: [{ id }, { legacyDemoId: id }] },
          include: { sessions: { select: { id: true, requirementId: true } } },
        });
      }

      const terminalStates: DemoStatus[] = [DemoStatus.COMPLETED, DemoStatus.NO_SHOW, DemoStatus.CANCELLED];
      if (terminalStates.includes(demo.status)) {
        throw new BadRequestException('This demo is finished or cancelled, so it cannot be edited.');
      }

      const isAssignedCoordinator = Boolean(booking?.coordinatorId && booking.coordinatorId === user.id);
      const isLeadOwnerOrBooker = Boolean(
        demo.bookedByUserId === user.id ||
        (demo.student?.lead?.assignedToUserId && demo.student.lead.assignedToUserId === user.id)
      );

      if (!actor.isCompanyWide && !actor.isSalesHead && !isAssignedCoordinator && !isLeadOwnerOrBooker) {
        throw new ForbiddenException('You can only edit demos for your assigned leads');
      }

      if (demo.status === DemoStatus.ASSIGNED && !actor.isCompanyWide && !actor.isSalesHead && !isAssignedCoordinator) {
        throw new ForbiddenException('Only the demo team can change this demo now.');
      }

      if (!actor.isCompanyWide && !actor.isSalesHead && !isAssignedCoordinator && demo.bookedByUserId !== user.id) {
        throw new ForbiddenException('You can only change demos you booked.');
      }

      const studentId = dto.studentId || demo.studentId;
      const requirementId = dto.requirementId || demo.requirementId;
      const studentChanged = studentId !== demo.studentId;
      if (!studentChanged && requirementId === demo.requirementId) {
        return demo; // Nothing to update
      }

      const requirement = await tx.requirement.findUnique({
        where: { id: requirementId },
        select: {
          studentId: true,
          subjectId: true,
          curriculumId: true,
          gradeId: true,
          removedAt: true,
          student: { select: { leadId: true } },
        },
      });
      if (!requirement || requirement.studentId !== studentId || requirement.removedAt) {
        throw new BadRequestException('Choose one of this student\'s subjects.');
      }
      // The booking, its history and the parent's messages belong to one family.
      if (requirement.student.leadId !== demo.student?.leadId) {
        throw new BadRequestException('The student must be from the same family as this demo.');
      }

      const sessions: { id: string; requirementId: string }[] = booking?.sessions ?? [];
      if (studentChanged && sessions.length > 1) {
        throw new BadRequestException('This demo has several subjects, so its student cannot be changed. Cancel it and book a new demo.');
      }

      const open = await tx.demoSession.findFirst({
        where: {
          requirementId,
          status: { in: [DemoSessionStatus.SCHEDULED, DemoSessionStatus.ASSIGNED, DemoSessionStatus.IN_PROGRESS] },
          booking: { status: { in: OPEN_BOOKING_STATUSES } },
        },
        include: { subject: true, booking: { select: { businessId: true } } },
      });
      if (open) {
        throw new ConflictException(
          `This student already has an open demo for ${open.subject?.name ?? 'this subject'} (${open.booking?.businessId ?? 'open demo'}).`,
        );
      }

      if (studentChanged) {
        const end = new Date(new Date(demo.scheduledAt).getTime() + demo.durationMinutes * 60000);
        await this.checkOverlap(tx, studentId, null, demo.scheduledAt, end, demo.id, booking?.id || demo.id);
      }

      const updateData = { studentId, requirementId };
      // The demo, its booking and its subject session each keep a copy of the student or subject.
      const subjectData = {
        requirementId,
        subjectId: requirement.subjectId,
        curriculumId: requirement.curriculumId,
        gradeId: requirement.gradeId,
      };
      const updated = await tx.demo.update({
        where: { id },
        data: { studentId, ...subjectData },
      });
      if (booking && studentChanged) {
        await tx.demoBooking.update({ where: { id: booking.id }, data: { studentId } });
      }
      const session = sessions.find((s) => s.requirementId === demo.requirementId);
      if (session) {
        await tx.demoSession.update({ where: { id: session.id }, data: subjectData });
      }

      await this.audit.recordInTx(tx, {
        entityType: 'demo',
        entityId: id,
        action: 'DEMO_EDITED',
        actorUserId: user.id,
        oldValue: { studentId: demo.studentId, requirementId: demo.requirementId },
        newValue: updateData,
        reason: 'Details updated manually'
      });

      return updated;
    });
  }

  async assignTutor(id: string, dto: AssignTutorDto, user: ValidatedUser) {
    const actor = await this.getDemoActorContext(user.id);
    this.refuseViewOnly(actor);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const demo = await tx.demo.findUnique({ where: { id } });
      if (!demo) throw new NotFoundException('Demo not found');

      let booking: any = null;
      if (tx.demoBooking?.findFirst) {
        booking = await tx.demoBooking.findFirst({
          where: { OR: [{ id }, { legacyDemoId: id }] },
        });
      }

      const terminalStates: DemoStatus[] = [DemoStatus.COMPLETED, DemoStatus.NO_SHOW, DemoStatus.CANCELLED];
      if (terminalStates.includes(demo.status)) {
        throw new BadRequestException('This demo is finished or cancelled, so it does not need a tutor.');
      }

      // Preparation Prerequisite Gate:
      // Preparation instructions ("How to take the class", min 15 chars) must be completed before assigning tutor
      if (!booking?.preparationNotes || booking.preparationNotes.trim().length < 15) {
        throw new BadRequestException(
          'Write the class guidelines first (at least 15 letters), then choose the tutor.'
        );
      }

      const isAssignedCoordinator = Boolean(booking?.coordinatorId && booking.coordinatorId === user.id);
      if (!actor.isCompanyWide && !isAssignedCoordinator) {
        throw new ForbiddenException('Only the Demo Head, Demo Admin or this demo\'s coordinator can choose the tutor.');
      }

      const end = new Date(new Date(demo.scheduledAt).getTime() + demo.durationMinutes * 60000);
      const effectiveBookingId = booking?.id || demo.id;
      await this.checkOverlap(tx, demo.studentId, dto.tutorId, demo.scheduledAt, end, demo.id, effectiveBookingId);

      const oldTutorId = demo.tutorId;
      // Changing the tutor of a scheduled demo (owner decision 2026-12-11) goes through this same step.
      if (oldTutorId && oldTutorId === dto.tutorId && !dto.sessionId) {
        throw new BadRequestException('This tutor is already assigned to this demo. Choose a different tutor.');
      }
      const changeReason = dto.reason?.trim() || undefined;

      const updated = await tx.demo.update({
        where: { id },
        data: {
          tutorId: dto.tutorId,
          status: DemoStatus.ASSIGNED
        }
      });

      if (tx.demoBooking) {
        await tx.demoBooking.updateMany({
          where: { id: effectiveBookingId },
          data: { status: DemoBookingStatus.ASSIGNED },
        });
      }

      if (tx.demoSession) {
        const sessions = await tx.demoSession.findMany({
          where: {
            bookingId: effectiveBookingId,
            ...(dto.sessionId ? { id: dto.sessionId } : {}),
          },
          orderBy: { sessionOrder: 'asc' },
        });

        for (const session of sessions) {
          await this.multiSessionService.assignOrReplaceSessionTutor(
            tx,
            session.id,
            dto.tutorId,
            user.id,
            changeReason ?? (oldTutorId ? 'Tutor changed by the Demo team' : 'Assigned by Coordinator')
          );
        }

        // Check if all sessions in the booking now have an active tutor
        const allSessions = await tx.demoSession.findMany({
          where: { bookingId: effectiveBookingId },
          include: {
            tutorAssignments: {
              where: { status: TutorAssignmentStatus.ACTIVE },
            },
          },
        });

        const allAssigned = allSessions.length > 0 && allSessions.every((s) => (s.tutorAssignments?.length ?? 0) > 0);
        if (allAssigned && typeof tx.demoBooking?.findUnique === 'function') {
          const currentBooking = await tx.demoBooking.findUnique({
            where: { id: effectiveBookingId },
          });

          // Only an earlier stage moves forward to Tutor Assigned. Changing the tutor after the link was shared or the
          // parent confirmed keeps the demo where it is instead of sending it back.
          const stagesBeforeTutor: DemoOperationalStage[] = [
            DemoOperationalStage.VALID_DEMO,
            DemoOperationalStage.PREPARATION,
            DemoOperationalStage.RESCHEDULED,
          ];
          if (currentBooking && stagesBeforeTutor.includes(currentBooking.operationalStage)) {
            const oldStage = currentBooking.operationalStage;
            const newStage = DemoOperationalStage.TUTOR_ASSIGNED;

            if (oldStage !== newStage) {
              await tx.demoBooking.update({
                where: { id: effectiveBookingId },
                data: { operationalStage: newStage },
              });

              if (tx.demoOperationalStageHistory) {
                await tx.demoOperationalStageHistory.create({
                  data: {
                    bookingId: effectiveBookingId,
                    previousStage: oldStage,
                    newStage: newStage,
                    changedByUserId: user.id,
                    reason: 'All active sessions assigned to tutors',
                  },
                });
              }
            }
          }
        }
      }

      await this.audit.recordInTx(tx, {
        entityType: 'demo',
        entityId: id,
        action: oldTutorId ? 'DEMO_TUTOR_REASSIGNED' : 'DEMO_TUTOR_ASSIGNED',
        actorUserId: user.id,
        oldValue: { tutorId: oldTutorId },
        newValue: { tutorId: dto.tutorId, ...(changeReason ? { reason: changeReason } : {}) },
      });

      await this.notificationsQueue.add('send', {
        recipientUserId: dto.tutorId,
        type: 'DEMO_ASSIGNED',
        entityType: 'demo',
        entityId: id,
        message: 'You have been assigned a new Demo',
      });
      // The tutor taken off the demo is told too, so they do not join it.
      if (oldTutorId && oldTutorId !== dto.tutorId) {
        await this.notificationsQueue.add('send', {
          recipientUserId: oldTutorId,
          type: 'DEMO_UNASSIGNED',
          entityType: 'demo',
          entityId: id,
          message: 'You have been taken off a demo. Another tutor will take it.',
        });
      }

      return updated;
    });
  }

  async completeDemo(id: string, dto: CompleteDemoDto, user: ValidatedUser) {
    const updated = await this.completeDemoInTx(id, dto, user);
    // A family that paid before the demo is enrolled as soon as the demo is completed (owner decision 2026-12-22).
    if (updated?.studentId) await this.paymentAlerts?.demoCompleted(updated.studentId, user.id);
    return updated;
  }

  private async completeDemoInTx(id: string, dto: CompleteDemoDto, user: ValidatedUser) {
    const actor = await this.getDemoActorContext(user.id);
    this.refuseViewOnly(actor);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const demo = await tx.demo.findUnique({
        where: { id },
        include: {
          student: {
            include: {
              lead: true,
            },
          },
        },
      });
      if (!demo) throw new NotFoundException('Demo not found');

      let booking: any = null;
      if (tx.demoBooking?.findFirst) {
        booking = await tx.demoBooking.findFirst({
          where: { OR: [{ id }, { legacyDemoId: id }] },
        });
      }

      const targetBookingId = booking ? booking.id : id;

      if (demo.status !== DemoStatus.ASSIGNED && demo.status !== DemoStatus.COMPLETED) {
        throw new BadRequestException('Choose a tutor first. Only a demo with a tutor can be completed.');
      }

      const isAssignedCoordinator = Boolean(booking?.coordinatorId && booking.coordinatorId === user.id);
      const isAssignedTutor = demo.tutorId === user.id;

      if (!actor.isCompanyWide && !isAssignedCoordinator && !isAssignedTutor) {
        throw new ForbiddenException('You do not have permission to complete demos');
      }
      if (demo.tutorId !== user.id && !actor.isCompanyWide && !isAssignedCoordinator) {
        throw new ForbiddenException('You can only complete your own demos.');
      }
      // A demo can only be completed once it has started (a 14 Dec demo was completed on 12 Dec in staging testing).
      if (demo.status !== DemoStatus.COMPLETED) assertDemoStarted(demo.scheduledAt, 'completed');

      // 1. Record Attendances if multi-session table exists
      if (tx.demoAttendance) {
        // Parent attendance
        const existingParentAttendance = await tx.demoAttendance.findFirst({
          where: { bookingId: targetBookingId, participantType: DemoParticipantType.PARENT },
        });
        if (!existingParentAttendance) {
          await tx.demoAttendance.create({
            data: {
              bookingId: targetBookingId,
              participantType: DemoParticipantType.PARENT,
              status: dto.attendances?.parentStatus || DemoAttendanceStatus.PRESENT,
              markedByUserId: user.id,
            },
          });
        }

        // Coordinator attendance
        const existingCoordinatorAttendance = await tx.demoAttendance.findFirst({
          where: { bookingId: targetBookingId, participantType: DemoParticipantType.COORDINATOR },
        });
        if (!existingCoordinatorAttendance) {
          await tx.demoAttendance.create({
            data: {
              bookingId: targetBookingId,
              participantType: DemoParticipantType.COORDINATOR,
              status: dto.attendances?.coordinatorStatus || DemoAttendanceStatus.PRESENT,
              markedByUserId: user.id,
            },
          });
        }

        // Tutor session attendances
        if (tx.demoSession) {
          const sessions = await tx.demoSession.findMany({
            where: { bookingId: targetBookingId },
            include: {
              tutorAssignments: {
                where: { status: TutorAssignmentStatus.ACTIVE },
              },
            },
          });

          for (const session of sessions) {
            const activeAssignment = session.tutorAssignments[0];
            if (activeAssignment) {
              const existingTutorAttendance = await tx.demoAttendance.findFirst({
                where: {
                  bookingId: targetBookingId,
                  sessionId: session.id,
                  assignmentId: activeAssignment.id,
                  participantType: DemoParticipantType.TUTOR,
                },
              });

              if (!existingTutorAttendance) {
                await tx.demoAttendance.create({
                  data: {
                    bookingId: targetBookingId,
                    sessionId: session.id,
                    assignmentId: activeAssignment.id,
                    participantType: DemoParticipantType.TUTOR,
                    userId: activeAssignment.tutorId,
                    status: dto.attendances?.tutorStatus || DemoAttendanceStatus.PRESENT,
                    markedByUserId: user.id,
                  },
                });
              }
            }
          }
        }
      }

      // 2. Feedback Record (no fabricated sample sentences or pre-selected default ratings)
      if (tx.demoFeedbackRecord) {
        await tx.demoFeedbackRecord.upsert({
          where: { bookingId: targetBookingId },
          create: {
            bookingId: targetBookingId,
            rating: dto.rating,
            comments: dto.comments,
            studentPerformance: dto.studentPerformance || dto.comments,
            strengths: dto.strengths || null,
            weaknesses: dto.weaknesses || null,
            tutorRecommendations: dto.tutorRecommendations || null,
            tutorRating: dto.tutorRating || dto.rating,
            academicAssessment: dto.academicAssessment || null,
            engagementLevel: dto.engagementLevel || null,
            learningBehaviour: dto.learningBehaviour || null,
            coordinatorRemarks: dto.coordinatorRemarks || null,
            parentFeedback: dto.parentFeedback || null,
            parentConcerns: dto.parentConcerns || null,
            parentInterestLevel: dto.parentInterestLevel || null,
            tutorWentWell: dto.tutorWentWell?.trim() || null,
            tutorNeedsImprovement: dto.tutorNeedsImprovement?.trim() || null,
            submittedByUserId: user.id,
          },
          update: {
            rating: dto.rating !== undefined ? dto.rating : undefined,
            comments: dto.comments !== undefined ? dto.comments : undefined,
            studentPerformance: dto.studentPerformance !== undefined ? dto.studentPerformance : (dto.comments !== undefined ? dto.comments : undefined),
            strengths: dto.strengths !== undefined ? (dto.strengths || null) : undefined,
            weaknesses: dto.weaknesses !== undefined ? (dto.weaknesses || null) : undefined,
            tutorRecommendations: dto.tutorRecommendations !== undefined ? (dto.tutorRecommendations || null) : undefined,
            tutorRating: dto.tutorRating !== undefined ? dto.tutorRating : (dto.rating !== undefined ? dto.rating : undefined),
            academicAssessment: dto.academicAssessment !== undefined ? (dto.academicAssessment || null) : undefined,
            engagementLevel: dto.engagementLevel !== undefined ? (dto.engagementLevel || null) : undefined,
            learningBehaviour: dto.learningBehaviour !== undefined ? (dto.learningBehaviour || null) : undefined,
            coordinatorRemarks: dto.coordinatorRemarks !== undefined ? (dto.coordinatorRemarks || null) : undefined,
            parentFeedback: dto.parentFeedback !== undefined ? (dto.parentFeedback || null) : undefined,
            parentConcerns: dto.parentConcerns !== undefined ? (dto.parentConcerns || null) : undefined,
            parentInterestLevel: dto.parentInterestLevel !== undefined ? (dto.parentInterestLevel || null) : undefined,
            tutorWentWell: dto.tutorWentWell !== undefined ? (dto.tutorWentWell.trim() || null) : undefined,
            tutorNeedsImprovement: dto.tutorNeedsImprovement !== undefined ? (dto.tutorNeedsImprovement.trim() || null) : undefined,
          },
        });
      }

      // 3. Post-demo Academic Roadmap. What the coordinator leaves empty stays empty; old ready-made text goes on saving again.
      const oldRoadmap = readyMadeRoadmap(tx.demoRoadmap?.findUnique ? await tx.demoRoadmap.findUnique({ where: { bookingId: targetBookingId } }) : null);
      const oldPlan = readyMadePlan(tx.demoAcademicPlan?.findUnique ? await tx.demoAcademicPlan.findUnique({ where: { bookingId: targetBookingId } }) : null);
      if (tx.demoRoadmap) {
        await tx.demoRoadmap.upsert({
          where: { bookingId: targetBookingId },
          create: {
            bookingId: targetBookingId,
            recommendationPlan: dto.recommendationPlan || '',
            recommendedClassCount: dto.recommendedClassCount || 0,
            recommendedFrequency: dto.recommendedFrequency || '',
            preferredDurationMin: dto.preferredDurationMin || 60,
            preferredTiming: dto.preferredTiming || '',
            recommendedSubjects: dto.recommendedSubjects || null,
            remarks: dto.roadmapRemarks || null,
          },
          update: {
            recommendationPlan: dto.recommendationPlan ?? oldRoadmap.recommendationPlan,
            recommendedClassCount: dto.recommendedClassCount ?? oldRoadmap.recommendedClassCount,
            recommendedFrequency: dto.recommendedFrequency ?? oldRoadmap.recommendedFrequency,
            preferredDurationMin: dto.preferredDurationMin !== undefined ? dto.preferredDurationMin : undefined,
            preferredTiming: dto.preferredTiming ?? oldRoadmap.preferredTiming,
            recommendedSubjects: dto.recommendedSubjects !== undefined ? dto.recommendedSubjects : undefined,
            remarks: dto.roadmapRemarks !== undefined ? dto.roadmapRemarks : undefined,
          },
        });
      }

      // 4. Post-demo Academic Plan
      if (tx.demoAcademicPlan) {
        await tx.demoAcademicPlan.upsert({
          where: { bookingId: targetBookingId },
          create: {
            bookingId: targetBookingId,
            learningGoal: dto.learningGoal || '',
            targetChapters: dto.targetChapters || '',
            studyApproach: dto.studyApproach || '',
            milestones: dto.milestones || null,
          },
          update: {
            learningGoal: dto.learningGoal ?? oldPlan.learningGoal,
            targetChapters: dto.targetChapters ?? oldPlan.targetChapters,
            studyApproach: dto.studyApproach ?? oldPlan.studyApproach,
            milestones: dto.milestones ?? oldPlan.milestones,
          },
        });
      }

      // 5. Update Sessions & Verify Completion Gate
      if (tx.demoBooking) {
        if (tx.demoSession) {
          await tx.demoSession.updateMany({
            where: { bookingId: targetBookingId },
            data: { status: DemoSessionStatus.COMPLETED },
          });
        }

        const fullBooking = await tx.demoBooking.findUnique({
          where: { id: targetBookingId },
          include: {
            attendances: true,
            sessions: {
              include: {
                attendances: true,
                exceptions: true,
              },
            },
            feedbackRecord: true,
            roadmap: true,
            academicPlan: true,
          },
        });

        if (fullBooking) {
          const oldStage = fullBooking.operationalStage;
          if (oldStage !== DemoOperationalStage.COMPLETED) {
            const gateResult = this.multiSessionService.verifyBookingCompletionGate(fullBooking);
            if (!gateResult.canComplete) {
              throw new BadRequestException('Before completing this demo: ' + gateResult.pendingReasons.join('; ') + '.');
            }

            await tx.demoBooking.update({
              where: { id: targetBookingId },
              data: {
                status: DemoBookingStatus.COMPLETED,
                operationalStage: DemoOperationalStage.COMPLETED,
              },
            });

            if (tx.demoOperationalStageHistory) {
              await tx.demoOperationalStageHistory.create({
                data: {
                  bookingId: targetBookingId,
                  previousStage: oldStage,
                  newStage: DemoOperationalStage.COMPLETED,
                  changedByUserId: user.id,
                  reason: 'Authoritative completion gate satisfied',
                },
              });
            }
          }
        }
      }

      // 6. Update legacy Demo
      const updated = await tx.demo.update({
        where: { id },
        data: { status: DemoStatus.COMPLETED },
      });

      // 7. Legacy feedback record (upsert to allow reopening/updating saved evaluations)
      if (tx.demoFeedback?.upsert) {
        await tx.demoFeedback.upsert({
          where: { demoId: id },
          create: {
            demoId: id,
            rating: dto.rating,
            comments: dto.comments,
            submittedByUserId: user.id,
          },
          update: {
            rating: dto.rating,
            comments: dto.comments,
            submittedByUserId: user.id,
          },
        });
      } else if (tx.demoFeedback?.create) {
        await tx.demoFeedback.create({
          data: {
            demoId: id,
            rating: dto.rating,
            comments: dto.comments,
            submittedByUserId: user.id,
          },
        });
      }

      // 8. ATOMIC LEAD STATUS TRANSITION: the lead becomes Demo completed only once all of its demos are finished
      // (owner decision 2026-12-10). Negotiation, Enrolled and Paid are never moved back.
      const lead = demo.student?.lead;
      if (lead && lead.id) {
        await this.syncLeadDemoStatus(tx, lead.id, user.id, `Demo completed for student ${demo.student?.firstName || ''}`, {
          currentStatus: lead.status,
          note: dto.comments,
        });
      }

      await this.audit.recordInTx(tx, {
        entityType: 'demo',
        entityId: id,
        action: 'DEMO_STATUS_CHANGED',
        actorUserId: user.id,
        oldValue: { status: demo.status },
        newValue: { status: DemoStatus.COMPLETED },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'demo',
        entityId: id,
        action: 'DEMO_FEEDBACK_SUBMITTED',
        actorUserId: user.id,
        newValue: { rating: dto.rating, comments: dto.comments },
      });

      await this.notificationsQueue.add('send', {
        recipientUserId: demo.bookedByUserId,
        type: 'DEMO_COMPLETED',
        entityType: 'demo',
        entityId: id,
        message: 'A Demo has been completed',
      });

      return updated;
    });
  }

  /**
   * Corrects the report of a completed demo (feedback, roadmap, academic plan) without completing it again.
   * Sales (the lead's owner, or lead.read-all; never the Sales Head, who only views demos) and the Demo team (the demo's coordinator, or Demo Head/Admin with
   * lead.work.demo) can do this until the student is handed over to Mentoring (owner decision 2026-12-10).
   */
  async updateReport(id: string, dto: UpdateDemoReportDto, user: ValidatedUser) {
    this.refuseViewOnly(await this.getDemoActorContext(user.id));
    const permissions = await this.rbac.getPermissionsForUser(user.id);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      await tx.$executeRaw`SELECT 1 FROM demo_bookings WHERE id = ${id} OR legacy_demo_id = ${id} FOR UPDATE`;
      const booking = await tx.demoBooking.findFirst({
        where: { OR: [{ id }, { legacyDemoId: id }] },
        include: { lead: { select: { assignedToUserId: true } }, feedbackRecord: true, roadmap: true, academicPlan: true },
      });
      if (!booking) throw new NotFoundException('Demo not found');

      const isSales = permissions.has('lead.read-all') || booking.lead.assignedToUserId === user.id;
      const isDemoTeam =
        booking.coordinatorId === user.id || (permissions.has(DEMO_LEAD_WORK_PERMISSION) && permissions.has('demo.read_all'));
      if (!isSales && !isDemoTeam) throw new ForbiddenException('You cannot change the report of this demo');

      if (booking.status !== DemoBookingStatus.COMPLETED) {
        throw new BadRequestException('Only a completed demo has a report to correct.');
      }
      if (!booking.feedbackRecord || !booking.roadmap || !booking.academicPlan) {
        throw new BadRequestException('This demo has no report yet.');
      }
      const handedOver = await tx.enrollmentHandover.findUnique({ where: { studentId: booking.studentId }, select: { id: true } });
      if (handedOver) {
        throw new ForbiddenException('This student has been handed over to Mentoring. Corrections are now made in Mentoring.');
      }

      const pick = <T extends object>(source: T, keys: readonly (keyof T & string)[], values: Record<string, unknown>) => {
        const data: Record<string, unknown> = {};
        const before: Record<string, unknown> = {};
        for (const key of keys) {
          const next = values[key];
          if (next === undefined) continue;
          const value = typeof next === 'string' ? next.trim() || null : next;
          if (JSON.stringify(value) === JSON.stringify(source[key])) continue;
          data[key] = value;
          before[key] = source[key];
        }
        return { data, before };
      };

      const values = dto as Record<string, unknown>;
      const feedback = pick(booking.feedbackRecord, [
        'rating', 'comments', 'studentPerformance', 'strengths', 'weaknesses', 'tutorRecommendations', 'tutorRating',
        'academicAssessment', 'engagementLevel', 'learningBehaviour', 'coordinatorRemarks', 'parentFeedback',
        'parentConcerns', 'parentInterestLevel', 'tutorWentWell', 'tutorNeedsImprovement',
      ], values);
      // Compared with what the editor saw: ready-made text counts as empty.
      const oldRoadmap = readyMadeRoadmap(booking.roadmap);
      const oldPlan = readyMadePlan(booking.academicPlan);
      const roadmap = pick({ ...booking.roadmap, ...oldRoadmap }, [
        'recommendationPlan', 'recommendedClassCount', 'recommendedFrequency', 'preferredDurationMin', 'preferredTiming',
        'recommendedSubjects', 'remarks',
      ], { ...values, remarks: values.roadmapRemarks });
      const plan = pick({ ...booking.academicPlan, ...oldPlan }, ['learningGoal', 'targetChapters', 'studyApproach', 'milestones'], values);

      // The rating and the main comment stay required, as when the demo was completed.
      if ('comments' in feedback.data && !feedback.data.comments) throw new BadRequestException('The comments cannot be empty.');
      if ('rating' in feedback.data && feedback.data.rating === null) throw new BadRequestException('The rating cannot be empty.');
      // The roadmap and the plan are optional. Their columns are not, so an emptied field is saved as '' or 0.
      for (const key of ['recommendationPlan', 'recommendedFrequency', 'preferredTiming']) if (roadmap.data[key] === null) roadmap.data[key] = '';
      for (const key of ['recommendedClassCount', 'preferredDurationMin']) if (roadmap.data[key] === null) roadmap.data[key] = 0;
      for (const key of ['learningGoal', 'targetChapters', 'studyApproach']) if (plan.data[key] === null) plan.data[key] = '';

      const changed = Object.keys(feedback.data).length + Object.keys(roadmap.data).length + Object.keys(plan.data).length;
      if (changed === 0) return { id: booking.id, changed: 0 };

      if (Object.keys(feedback.data).length) await tx.demoFeedbackRecord.update({ where: { bookingId: booking.id }, data: feedback.data });
      if (Object.keys(roadmap.data).length) await tx.demoRoadmap.update({ where: { bookingId: booking.id }, data: { ...oldRoadmap, ...roadmap.data } });
      if (Object.keys(plan.data).length) await tx.demoAcademicPlan.update({ where: { bookingId: booking.id }, data: { ...oldPlan, ...plan.data } });

      await this.audit.recordInTx(tx, {
        entityType: 'demo',
        entityId: booking.id,
        action: 'DEMO_REPORT_EDITED',
        actorUserId: user.id,
        oldValue: { ...feedback.before, ...roadmap.before, ...plan.before },
        newValue: { ...feedback.data, ...roadmap.data, ...plan.data },
      });

      return { id: booking.id, changed };
    });
  }

  async cancelDemo(id: string, dto: CancelDemoDto, user: ValidatedUser) {
    const actor = await this.getDemoActorContext(user.id);
    this.refuseViewOnly(actor);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const demo = await tx.demo.findUnique({
        where: { id },
        include: {
          student: { select: { leadId: true, lead: { select: { assignedToUserId: true } } } },
        },
      });
      if (!demo) throw new NotFoundException('Demo not found');

      let booking: any = null;
      if (tx.demoBooking?.findFirst) {
        booking = await tx.demoBooking.findFirst({
          where: { OR: [{ id }, { legacyDemoId: id }] },
        });
      }

      const terminalStates: DemoStatus[] = [DemoStatus.COMPLETED, DemoStatus.NO_SHOW, DemoStatus.CANCELLED];
      if (terminalStates.includes(demo.status)) {
        throw new BadRequestException('This demo is already finished or cancelled.');
      }

      const isAssignedCoordinator = Boolean(booking?.coordinatorId && booking.coordinatorId === user.id);
      const isLeadOwnerOrBooker = Boolean(
        demo.bookedByUserId === user.id ||
        (demo.student?.lead?.assignedToUserId && demo.student.lead.assignedToUserId === user.id)
      );

      if (demo.status === DemoStatus.ASSIGNED && !actor.isCompanyWide && !actor.isSalesHead && !isAssignedCoordinator) {
        throw new ForbiddenException('Only the demo team can cancel this demo now.');
      }

      if (demo.status === DemoStatus.SCHEDULED && !actor.isCompanyWide && !actor.isSalesHead && !isAssignedCoordinator && !isLeadOwnerOrBooker) {
        throw new ForbiddenException('You can only cancel demos you booked.');
      }

      const updated = await this.writeCancellation(tx, demo, booking as { id: string; operationalStage?: DemoOperationalStage | null } | null, user.id, dto.reason);

      // If this was the family's last open demo, the lead is now Demo completed, or Interested when none was completed.
      if (demo.student?.leadId) {
        await this.syncLeadDemoStatus(tx, demo.student.leadId, user.id, 'Demo cancelled; all demos for this lead are finished', {
          onlyFrom: DEMO_STAGE_LEAD_STATUSES,
        });
      }

      return updated;
    });
  }

  /** Writes one demo's cancellation: demo, booking, sessions, stage history, audit and the tutor's notice. The caller checks who may do it. */
  private async writeCancellation(
    tx: PrismaTxClient,
    demo: { id: string; status: DemoStatus; tutorId: string | null },
    booking: { id: string; operationalStage?: DemoOperationalStage | null } | null,
    actorUserId: string,
    reason: string,
  ) {
    const updated = await tx.demo.update({
      where: { id: demo.id },
      data: { 
        status: DemoStatus.CANCELLED,
        cancelledAt: new Date(),
        cancelReason: reason
      }
    });

    if (tx.demoBooking) {
      const oldStage = booking?.operationalStage;
      await tx.demoBooking.updateMany({
        where: { id: booking?.id || demo.id },
        data: {
          status: DemoBookingStatus.CANCELLED,
          operationalStage: DemoOperationalStage.CANCELLED,
          cancelledAt: new Date(),
          cancelReason: reason,
        },
      });

      if (tx.demoOperationalStageHistory) {
        await tx.demoOperationalStageHistory.create({
          data: {
            bookingId: booking?.id || demo.id,
            previousStage: oldStage,
            newStage: DemoOperationalStage.CANCELLED,
            changedByUserId: actorUserId,
            reason,
          },
        });
      }
    }

    if (tx.demoSession) {
      await tx.demoSession.updateMany({
        where: { bookingId: booking?.id || demo.id },
        data: { status: DemoSessionStatus.CANCELLED },
      });
    }

    await this.audit.recordInTx(tx, {
      entityType: 'demo',
      entityId: demo.id,
      action: 'DEMO_CANCELLED',
      actorUserId: actorUserId,
      oldValue: { status: demo.status },
      newValue: { status: DemoStatus.CANCELLED },
      reason
    });

    if (demo.tutorId) {
      await this.notificationsQueue.add('send', {
        recipientUserId: demo.tutorId,
        type: 'DEMO_CANCELLED',
        entityType: 'demo',
        entityId: demo.id,
        message: 'Your assigned Demo has been cancelled',
      });
    }

    return updated;
  }

  /**
   * Cancels every demo of a family that is still open, when Sales closes the lead and asks for it (owner decision
   * 2026-12-28). It runs in the caller's transaction; LeadService has already checked who may close the lead. The
   * coordinators are told as well, because they did not cancel these demos themselves.
   */
  async cancelOpenDemosForLead(tx: PrismaTxClient, leadId: string, actorUserId: string, reason: string): Promise<number> {
    const demos = await tx.demo.findMany({
      where: { student: { leadId }, status: { in: [DemoStatus.SCHEDULED, DemoStatus.ASSIGNED] } },
      select: { id: true, businessId: true, status: true, tutorId: true },
    });
    for (const demo of demos) {
      const booking = await tx.demoBooking.findFirst({ where: { OR: [{ id: demo.id }, { legacyDemoId: demo.id }] } });
      await this.writeCancellation(tx, demo, booking, actorUserId, reason);
      if (booking?.coordinatorId && booking.coordinatorId !== actorUserId) {
        await this.notificationsQueue.add('send', {
          recipientUserId: booking.coordinatorId,
          type: 'DEMO_CANCELLED',
          entityType: 'demo',
          entityId: demo.id,
          message: `Demo ${demo.businessId} was cancelled because Sales closed the lead`,
        });
      }
    }
    return demos.length;
  }

  async markNoShow(id: string, dto: NoShowDemoDto, user: ValidatedUser) {
    const actor = await this.getDemoActorContext(user.id);
    this.refuseViewOnly(actor);
    
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const demo = await tx.demo.findUnique({ where: { id } });
      if (!demo) throw new NotFoundException('Demo not found');

      let booking: any = null;
      if (tx.demoBooking?.findFirst) {
        booking = await tx.demoBooking.findFirst({
          where: { OR: [{ id }, { legacyDemoId: id }] },
        });
      }

      if (demo.status !== DemoStatus.ASSIGNED && demo.status !== DemoStatus.SCHEDULED) {
        throw new BadRequestException('This demo is already finished, missed or cancelled.');
      }

      const isAssignedCoordinator = Boolean(booking?.coordinatorId && booking.coordinatorId === user.id);
      const isAssignedTutor = demo.tutorId === user.id;
      const isDemoStaff = actor.isCompanyWide || isAssignedCoordinator || isAssignedTutor;
      // The family tells its Sales Counsellor first, so they can mark it too (owner request 2026-12-29).
      const isSalesOwner = !isDemoStaff && (await this.isSalesOwnerOf(tx, demo, user.id));

      if (!isDemoStaff && !isSalesOwner) {
        throw new ForbiddenException('You do not have permission to mark demos as No-Show');
      }
      if (demo.tutorId && demo.tutorId !== user.id && !actor.isCompanyWide && !isAssignedCoordinator && !isSalesOwner) {
        throw new ForbiddenException('You can only mark your own demos as missed.');
      }
      // Nobody can be a no-show before the demo starts; a single subject session is judged by its own start.
      let noShowStart: Date | string | null = demo.scheduledAt;
      if (dto.sessionId && tx.demoSession?.findUnique) {
        const session = await tx.demoSession.findUnique({ where: { id: dto.sessionId }, select: { scheduledStart: true } });
        if (session?.scheduledStart) noShowStart = session.scheduledStart;
      }
      assertDemoStarted(noShowStart, 'marked as a no-show');

      const isSessionLevel = Boolean(dto.sessionId);
      let shouldUpdateBookingToNoShow = !isSessionLevel;

      if (tx.demoSession && isSessionLevel) {
        // Update ONLY target session to NO_SHOW; sibling sessions untouched
        await tx.demoSession.updateMany({
          where: {
            bookingId: booking?.id || id,
            id: dto.sessionId,
          },
          data: { status: DemoSessionStatus.NO_SHOW },
        });

        if (tx.demoSession.findMany) {
          const allSessions = await tx.demoSession.findMany({
            where: { bookingId: booking?.id || id },
          });
          const hasActiveSibling = allSessions.some(
            (s: any) => s.id !== dto.sessionId && (
              s.status === DemoSessionStatus.SCHEDULED ||
              s.status === DemoSessionStatus.ASSIGNED ||
              s.status === DemoSessionStatus.IN_PROGRESS
            ),
          );
          shouldUpdateBookingToNoShow = !hasActiveSibling;
        }
      } else if (tx.demoSession && !isSessionLevel) {
        // Explicit booking-level action: mark all sessions as NO_SHOW
        await tx.demoSession.updateMany({
          where: { bookingId: booking?.id || id },
          data: { status: DemoSessionStatus.NO_SHOW },
        });
        shouldUpdateBookingToNoShow = true;
      }

      let updated = demo;
      if (shouldUpdateBookingToNoShow) {
        updated = await tx.demo.update({
          where: { id },
          data: { status: DemoStatus.NO_SHOW },
        });

        if (tx.demoBooking) {
          const oldStage = booking?.operationalStage;
          await tx.demoBooking.updateMany({
            where: { id: booking?.id || id },
            data: {
              status: DemoBookingStatus.NO_SHOW,
              operationalStage: DemoOperationalStage.NOT_SHOW,
            },
          });

          if (tx.demoOperationalStageHistory) {
            await tx.demoOperationalStageHistory.create({
              data: {
                bookingId: booking?.id || id,
                previousStage: oldStage,
                newStage: DemoOperationalStage.NOT_SHOW,
                changedByUserId: user.id,
                reason: dto.reason,
              },
            });
          }
        }
      }

      // If this was the family's last open demo, the lead is now Demo completed, or Interested when none was completed.
      if (shouldUpdateBookingToNoShow && tx.student?.findUnique) {
        const owner = await tx.student.findUnique({ where: { id: demo.studentId }, select: { leadId: true } });
        if (owner?.leadId) {
          await this.syncLeadDemoStatus(tx, owner.leadId, user.id, 'Demo marked no-show; all demos for this lead are finished', {
            onlyFrom: DEMO_STAGE_LEAD_STATUSES,
          });
        }
      }

      await this.audit.recordInTx(tx, {
        entityType: 'demo',
        entityId: id,
        action: isSessionLevel && !shouldUpdateBookingToNoShow ? 'DEMO_SESSION_NO_SHOW' : 'DEMO_STATUS_CHANGED',
        actorUserId: user.id,
        oldValue: { status: demo.status },
        newValue: {
          status: shouldUpdateBookingToNoShow ? DemoStatus.NO_SHOW : demo.status,
          ...(dto.sessionId ? { sessionId: dto.sessionId } : {}),
        },
        reason: dto.reason,
      });

      if (demo.bookedByUserId) {
        await this.notificationsQueue.add('send', {
          recipientUserId: demo.bookedByUserId,
          type: 'DEMO_NO_SHOW',
          entityType: 'demo',
          entityId: id,
          message: isSessionLevel ? 'A Demo session has been marked No-Show' : 'A Demo has been marked No-Show',
        });
      }
      if (isSalesOwner) {
        await this.notificationsQueue.add('send', { type: 'DEMO_NO_SHOW_BY_SALES', entityType: 'demo', entityId: id });
      }

      return updated;
    });
  }

  async reviewSessionException(
    exceptionId: string,
    dto: { decision: DemoExceptionStatus; reviewNotes?: string },
    user: ValidatedUser,
  ) {
    this.refuseViewOnly(await this.getDemoActorContext(user.id));
    let roles: string[] = [];
    if (this.prisma?.userRole?.findMany) {
      const userRoles = await this.prisma.userRole.findMany({
        where: { userId: user.id },
        include: { role: true },
      });
      roles = userRoles.map((ur: any) => ur.role?.code).filter(Boolean);
    }

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const result = await this.multiSessionService.reviewSessionException(
        tx,
        exceptionId,
        dto.decision,
        { userId: user.id, roles },
        dto.reviewNotes,
      );

      await this.audit.recordInTx(tx, {
        entityType: 'demo_session_exception',
        entityId: exceptionId,
        action: 'DEMO_SESSION_EXCEPTION_REVIEWED',
        actorUserId: user.id,
        newValue: {
          resolutionStatus: dto.decision,
          reviewNotes: dto.reviewNotes,
        },
      });

      return result;
    });
  }

  async savePreparation(id: string, dto: SavePreparationDto, user: ValidatedUser) {
    const actor = await this.getDemoActorContext(user.id);
    this.refuseViewOnly(actor);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      let booking: any = null;
      if (tx.demoBooking) {
        booking = await tx.demoBooking.findFirst({
          where: { OR: [{ id }, { legacyDemoId: id }] },
        });
      }
      if (!booking) throw new NotFoundException('Demo booking not found');

      if (booking.status === DemoBookingStatus.CANCELLED || booking.status === DemoBookingStatus.COMPLETED) {
        throw new BadRequestException('This demo is finished or cancelled, so its guidelines cannot be changed.');
      }

      const isAssignedCoordinator = Boolean(booking.coordinatorId && booking.coordinatorId === user.id);
      if (!actor.isCompanyWide && !isAssignedCoordinator) {
        throw new ForbiddenException('Only the Demo Head, Demo Admin or this demo\'s coordinator can write the guidelines.');
      }

      const oldStage = booking.operationalStage;
      let newStage = oldStage;
      if (oldStage === DemoOperationalStage.VALID_DEMO) {
        newStage = DemoOperationalStage.PREPARATION;
      }

      const updated = await tx.demoBooking.update({
        where: { id: booking.id },
        data: {
          preparationNotes: dto.preparationNotes,
          preparationCompletedAt: new Date(),
          preparedByUserId: user.id,
          operationalStage: newStage,
        },
      });

      if (oldStage !== newStage && tx.demoOperationalStageHistory) {
        await tx.demoOperationalStageHistory.create({
          data: {
            bookingId: booking.id,
            previousStage: oldStage,
            newStage: newStage,
            changedByUserId: user.id,
            reason: 'Preparation instructions saved',
          },
        });
      }

      await this.audit.recordInTx(tx, {
        entityType: 'DemoBooking',
        entityId: booking.id,
        action: 'DEMO_PREPARATION_SAVED',
        actorUserId: user.id,
        newValue: {
          preparationNotes: dto.preparationNotes,
          operationalStage: newStage,
        },
      });

      return updated;
    });
  }

  async recordMeetingLink(id: string, dto: RecordMeetingLinkDto, user: ValidatedUser) {
    const actor = await this.getDemoActorContext(user.id);
    this.refuseViewOnly(actor);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      let booking: any = null;
      if (tx.demoBooking) {
        booking = await tx.demoBooking.findFirst({
          where: { OR: [{ id }, { legacyDemoId: id }] },
        });
      }
      if (!booking) throw new NotFoundException('Demo booking not found');

      if (booking.status === DemoBookingStatus.CANCELLED || booking.status === DemoBookingStatus.COMPLETED) {
        throw new BadRequestException('This demo is finished or cancelled, so it does not need a meeting link.');
      }

      const isAssignedCoordinator = Boolean(booking.coordinatorId && booking.coordinatorId === user.id);
      if (!actor.isCompanyWide && !isAssignedCoordinator) {
        throw new ForbiddenException('Only the Demo Head, Demo Admin or this demo\'s coordinator can add the meeting link.');
      }

      let platform = dto.meetingPlatform || 'GOOGLE_MEET';
      if (dto.meetingLink.includes('meet.google.com')) {
        platform = 'GOOGLE_MEET';
      } else if (dto.meetingLink.includes('zoom.us')) {
        platform = 'ZOOM';
      } else if (dto.meetingLink.includes('teams.microsoft.com')) {
        platform = 'TEAMS';
      }

      const now = new Date();
      const oldStage = booking.operationalStage;
      let newStage = oldStage;
      if (
        oldStage === DemoOperationalStage.VALID_DEMO ||
        oldStage === DemoOperationalStage.PREPARATION ||
        oldStage === DemoOperationalStage.TUTOR_ASSIGNED ||
        oldStage === DemoOperationalStage.RESCHEDULED
      ) {
        newStage = DemoOperationalStage.LINK_SHARED;
      }

      const updated = await tx.demoBooking.update({
        where: { id: booking.id },
        data: {
          meetingLink: dto.meetingLink,
          meetingPlatform: platform,
          linkSharedAt: now,
          linkSharedByUserId: user.id,
          operationalStage: newStage,
        },
      });

      if (dto.sessionId && tx.demoSession) {
        await tx.demoSession.update({
          where: { id: dto.sessionId },
          data: {
            meetingLink: dto.meetingLink,
            meetingPlatform: platform,
            linkSharedAt: now,
            linkSharedByUserId: user.id,
          },
        });
      }

      if (tx.demoMeetingLinkHistory) {
        await tx.demoMeetingLinkHistory.create({
          data: {
            bookingId: booking.id,
            sessionId: dto.sessionId || null,
            meetingLink: dto.meetingLink,
            meetingPlatform: platform,
            sharedByUserId: user.id,
            reason: dto.changeReason || 'Meeting link provided',
          },
        });
      }

      if (oldStage !== newStage && tx.demoOperationalStageHistory) {
        await tx.demoOperationalStageHistory.create({
          data: {
            bookingId: booking.id,
            previousStage: oldStage,
            newStage: newStage,
            changedByUserId: user.id,
            reason: 'Meeting link recorded and shared internally',
          },
        });
      }

      await this.audit.recordInTx(tx, {
        entityType: 'DemoBooking',
        entityId: booking.id,
        action: 'DEMO_MEETING_LINK_RECORDED',
        actorUserId: user.id,
        newValue: {
          meetingLink: dto.meetingLink,
          meetingPlatform: platform,
          operationalStage: newStage,
        },
      });

      return updated;
    });
  }

  buildWhatsAppMessage(payload: {
    parentName?: string | null;
    studentName: string;
    sessions: Array<{
      subjectName: string;
      tutorName?: string | null;
    }>;
    scheduledDate: Date | string;
    meetingLink: string;
    coordinatorName?: string | null;
  }): string {
    const trimmedParent = (payload.parentName || '').trim();
    const greeting = trimmedParent ? `Hello ${trimmedParent},` : 'Hello sir,';
    const studentName = (payload.studentName || 'Student').trim();

    let subjectText = 'General';
    let tutorText = 'To be assigned';

    if (payload.sessions && payload.sessions.length > 0) {
      if (payload.sessions.length === 1) {
        subjectText = payload.sessions[0].subjectName || 'General';
        tutorText = payload.sessions[0].tutorName || 'To be assigned';
      } else {
        subjectText = payload.sessions.map((s) => s.subjectName || 'General').join(', ');
        const allSameTutor = payload.sessions.every(
          (s) => (s.tutorName || '').trim() === (payload.sessions[0].tutorName || '').trim(),
        );
        if (allSameTutor && payload.sessions[0].tutorName) {
          tutorText = payload.sessions[0].tutorName;
        } else {
          tutorText = payload.sessions
            .map((s) => `${s.tutorName || 'To be assigned'} (${s.subjectName || 'General'})`)
            .join(', ');
        }
      }
    }

    const dateObj = new Date(payload.scheduledDate);
    // The one place that shows UAE time: the families are there. India time is given beside it.
    const rawDateText = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Dubai',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(dateObj);
    const dateText = rawDateText.replace(/,\s*(\d{4})/, ' $1');

    const timeText = formatDualTime(dateObj, 'Asia/Dubai');

    const linkText = (payload.meetingLink || '').trim();
    const coordinatorName = (payload.coordinatorName || '').trim() || 'Academic Operations';

    return [
      greeting,
      '',
      'Greetings from Elscore Academy!',
      '',
      `A demo class has been scheduled for *${studentName}*`,
      '',
      `📚 Subject: ${subjectText}`,
      `👩‍🏫 Tutor: ${tutorText}`,
      `📅 Date: ${dateText}`,
      `⏰ Time: ${timeText}`,
      '',
      `🔗 Meet Link: ${linkText}`,
      '',
      'See you there!',
      '',
      'Regards,',
      `${coordinatorName}, Coordinator`,
      'Elscore Academy',
    ].join('\n');
  }

  /** The same message for several demos of one family: one greeting, then the details of each demo. */
  buildFamilyWhatsAppMessage(
    parentName: string | null,
    demos: Array<Pick<Parameters<DemoService['buildWhatsAppMessage']>[0], 'studentName' | 'sessions' | 'scheduledDate' | 'meetingLink' | 'coordinatorName'>>,
  ): string {
    // The details of each demo are the lines of its own message, so the two can never differ.
    const details = demos.map((demo) => {
      const lines = this.buildWhatsAppMessage({ ...demo, parentName }).split('\n');
      const from = lines.findIndex((l) => l.startsWith('📚'));
      const to = lines.findIndex((l) => l.startsWith('🔗'));
      return [`*${(demo.studentName || 'Student').trim()}*`, ...lines.slice(from, to + 1).filter(Boolean), ''];
    });
    const coordinators = new Set(demos.map((d) => (d.coordinatorName || '').trim()).filter(Boolean));
    return [
      parentName?.trim() ? `Hello ${parentName.trim()},` : 'Hello sir,',
      '',
      'Greetings from Elscore Academy!',
      '',
      `${demos.length} demo classes have been scheduled.`,
      '',
      ...details.flat(),
      'See you there!',
      '',
      'Regards,',
      ...(coordinators.size === 1 ? [`${[...coordinators][0]}, Coordinator`] : []),
      'Elscore Academy',
    ].join('\n');
  }

  validateAndFormatPhone(rawPhone?: string | null): {
    rawPhone: string;
    cleanPhone: string;
    isValidPhone: boolean;
    phoneError: string | null;
    waNumber: string | null;
  } {
    const raw = (rawPhone || '').trim();
    const clean = raw.replace(/\D/g, '');
    if (!clean || clean.length < 10) {
      return {
        rawPhone: raw,
        cleanPhone: clean,
        isValidPhone: false,
        phoneError: 'Parent phone number is missing or invalid (minimum 10 digits required).',
        waNumber: null,
      };
    }
    const waNumber = clean.length === 10 ? `91${clean}` : clean;
    return {
      rawPhone: raw,
      cleanPhone: clean,
      isValidPhone: true,
      phoneError: null,
      waNumber,
    };
  }

  /** The open demos of the same family that this person may share, soonest first, for one message or one answer (owner request 2027-01-01). */
  async getFamilyDemos(id: string, user: ValidatedUser) {
    const actor = await this.getDemoActorContext(user.id);
    const booking = await this.prisma.demoBooking.findFirst({ where: { OR: [{ id }, { legacyDemoId: id }] }, select: { leadId: true } });
    if (!booking) return [];
    const family = await this.prisma.demoBooking.findMany({
      where: { leadId: booking.leadId, status: { in: OPEN_BOOKING_STATUSES } },
      orderBy: { scheduledDate: 'asc' },
      include: {
        lead: { select: { assignedToUserId: true } },
        student: { select: { firstName: true, lastName: true } },
        sessions: { select: { subject: { select: { name: true } } }, orderBy: { sessionOrder: 'asc' } },
      },
    });
    const canManageSales = Boolean(actor.isCeo || actor.isSalesHead || actor.perms?.has('lead.manage_all'));
    return family
      .filter((b: any) => {
        const owner = b.lead?.assignedToUserId;
        return canManageSales || (owner ? owner === user.id : b.bookedByUserId === user.id) || this.isDemoTeamFor(actor, b, user.id);
      })
      .map((b: any) => ({
        id: b.id,
        legacyDemoId: b.legacyDemoId,
        studentName: [b.student?.firstName, b.student?.lastName].filter(Boolean).join(' ') || 'Student',
        subject: b.sessions.map((s: any) => s.subject?.name).filter(Boolean).join(', ') || 'Demo',
        scheduledAt: b.scheduledDate,
        operationalStage: b.operationalStage,
        parentConfirmedAt: b.parentConfirmedAt,
        whatsappOpenedAt: b.whatsappOpenedAt,
      }));
  }

  /** One message for this demo and others of the same family. Each demo is checked as if it was sent alone. */
  async getWhatsAppPreview(id: string, user: ValidatedUser, withIds: string[] = []) {
    const first = await this.previewOneDemo(id, user);
    const others = [];
    for (const other of new Set(withIds)) {
      const preview = await this.previewOneDemo(other, user);
      if (preview.demoId === first.demoId) continue;
      if (!preview.leadId || preview.leadId !== first.leadId) {
        throw new BadRequestException('Only demos of the same family can go in one message.');
      }
      others.push(preview);
    }
    if (others.length === 0) return first;

    const demos = [first, ...others].sort((a, b) => new Date(a.scheduledDate).getTime() - new Date(b.scheduledDate).getTime());
    const message = this.buildFamilyWhatsAppMessage(first.parentName, demos);
    const waUrl = first.isValidPhone ? `https://wa.me/${first.waNumber}?text=${encodeURIComponent(message)}` : null;
    return { ...first, message, waUrl, whatsappUrl: waUrl };
  }

  private async previewOneDemo(id: string, user: ValidatedUser) {
    const actor = await this.getDemoActorContext(user.id);
    let booking: any = null;
    let demo: any = null;

    if (this.prisma.demoBooking) {
      booking = await this.prisma.demoBooking.findFirst({
        where: { OR: [{ id }, { legacyDemoId: id }] },
        include: {
          student: true,
          lead: true,
          coordinator: { select: { id: true, email: true, employee: true } },
          sessions: {
            include: {
              subject: true,
              tutorAssignments: {
                where: { status: TutorAssignmentStatus.ACTIVE },
                include: { tutor: { include: { employee: true } } },
              },
            },
            orderBy: { sessionOrder: 'asc' },
          },
        },
      });
    }

    if (!booking) {
      demo = await this.prisma.demo.findUnique({
        where: { id },
        include: {
          student: { include: { lead: true } },
          subject: true,
          tutor: { include: { employee: true } },
        },
      });
    }

    if (!booking && !demo) throw new NotFoundException('Demo not found');

    const lead = booking?.lead || demo?.student?.lead;
    const leadOwnerId = lead?.assignedToUserId;
    const isLeadOwner = Boolean(leadOwnerId && leadOwnerId === user.id);
    const isBooker = Boolean(
      !leadOwnerId && (
        (booking?.bookedByUserId && booking.bookedByUserId === user.id) ||
        (demo?.bookedByUserId && demo.bookedByUserId === user.id)
      )
    );
    const canManageSales = Boolean(actor.isCeo || actor.isSalesHead || actor.perms?.has('lead.manage_all'));

    if (!isLeadOwner && !isBooker && !canManageSales && !this.isDemoTeamFor(actor, booking, user.id)) {
      throw new ForbiddenException("Only the lead's Sales Counsellor, the Demo team or the CEO can view and send the parent message");
    }

    const currentStatus = booking?.status || demo?.status;
    if (currentStatus === DemoBookingStatus.CANCELLED || currentStatus === DemoBookingStatus.COMPLETED) {
      throw new BadRequestException('This demo is finished or cancelled, so there is no message to send.');
    }

    const stage = booking?.operationalStage || (
      demo?.status === DemoStatus.COMPLETED
        ? DemoOperationalStage.COMPLETED
        : demo?.meetingLink
        ? DemoOperationalStage.LINK_SHARED
        : DemoOperationalStage.VALID_DEMO
    );
    if (stage !== DemoOperationalStage.LINK_SHARED && stage !== DemoOperationalStage.PARENT_CONFIRMATION) {
      throw new BadRequestException('The demo team must add the meeting link first.');
    }

    const meetingLink = booking?.meetingLink || demo?.meetingLink;
    if (!meetingLink) {
      throw new BadRequestException('The demo team must add the meeting link first.');
    }

    const parentName = (lead?.parentName || [lead?.firstName, lead?.lastName].filter(Boolean).join(' ')).trim() || null;
    const studentName = [booking?.student?.firstName || demo?.student?.firstName, booking?.student?.lastName || demo?.student?.lastName].filter(Boolean).join(' ').trim() || 'Student';

    let sessionsList: Array<{ subjectName: string; tutorName?: string | null }> = [];
    if (booking?.sessions && booking.sessions.length > 0) {
      sessionsList = booking.sessions.map((s: any) => {
        const activeAssignment = (s.tutorAssignments || []).find((ta: any) => ta.status === TutorAssignmentStatus.ACTIVE || ta.status === 'ACTIVE');
        const tutor = activeAssignment?.tutor;
        const tutorName = tutor
          ? [tutor.employee?.firstName, tutor.employee?.lastName].filter(Boolean).join(' ').trim() || tutor.email?.split('@')[0]
          : null;
        return {
          subjectName: s.subject?.name || 'General',
          tutorName,
        };
      });
    } else {
      const legacyTutor = demo?.tutor;
      const tutorName = legacyTutor
        ? [legacyTutor.employee?.firstName, legacyTutor.employee?.lastName].filter(Boolean).join(' ').trim() || legacyTutor.email?.split('@')[0]
        : null;
      sessionsList = [{
        subjectName: demo?.subject?.name || 'General',
        tutorName,
      }];
    }

    const coordinator = booking?.coordinator;
    const coordinatorName = coordinator
      ? [coordinator.employee?.firstName, coordinator.employee?.lastName].filter(Boolean).join(' ').trim() || coordinator.email?.split('@')[0]
      : 'Academic Operations';

    const scheduledDate = booking?.scheduledDate || demo?.scheduledAt;
    const message = this.buildWhatsAppMessage({
      parentName,
      studentName,
      sessions: sessionsList,
      scheduledDate,
      meetingLink,
      coordinatorName,
    });

    const phoneInfo = this.validateAndFormatPhone(lead?.whatsappNumber || lead?.primaryPhone);
    const waUrl = phoneInfo.isValidPhone ? `https://wa.me/${phoneInfo.waNumber}?text=${encodeURIComponent(message)}` : null;

    return {
      success: true,
      demoId: booking?.id || demo?.id,
      leadId: lead?.id ?? null,
      parentName,
      studentName,
      sessions: sessionsList,
      scheduledDate,
      meetingLink,
      coordinatorName,
      rawPhone: phoneInfo.rawPhone,
      cleanPhone: phoneInfo.cleanPhone,
      isValidPhone: phoneInfo.isValidPhone,
      phoneError: phoneInfo.phoneError,
      waNumber: phoneInfo.waNumber,
      message,
      waUrl,
      whatsappUrl: waUrl,
      whatsappOpenedAt: booking?.whatsappOpenedAt || null,
      parentConfirmedAt: booking?.parentConfirmedAt || null,
    };
  }

  /** Records that one message was opened for this demo and the others of the family named with it. */
  async recordWhatsAppOutreach(id: string, user: ValidatedUser, withIds: string[] = []) {
    if (withIds.length === 0) return this.recordOneWhatsAppOutreach(id, user);
    this.refuseViewOnly(await this.getDemoActorContext(user.id));
    // Every demo is checked before the first one is marked.
    const preview = await this.getWhatsAppPreview(id, user, withIds);
    const first = await this.recordOneWhatsAppOutreach(id, user);
    for (const other of new Set(withIds)) if (other !== id) await this.recordOneWhatsAppOutreach(other, user);
    return { ...first, message: preview.message, waUrl: preview.waUrl, whatsappUrl: preview.waUrl };
  }

  private async recordOneWhatsAppOutreach(id: string, user: ValidatedUser) {
    const actor = await this.getDemoActorContext(user.id);
    this.refuseViewOnly(actor);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      let booking: any = null;
      let demo: any = null;

      if (tx.demoBooking) {
        booking = await tx.demoBooking.findFirst({
          where: { OR: [{ id }, { legacyDemoId: id }] },
          include: {
            student: true,
            lead: true,
            coordinator: { select: { id: true, email: true, employee: true } },
            sessions: {
              include: {
                subject: true,
                tutorAssignments: {
                  where: { status: TutorAssignmentStatus.ACTIVE },
                  include: { tutor: { include: { employee: true } } },
                },
              },
              orderBy: { sessionOrder: 'asc' },
            },
          },
        });
      }

      if (!booking) {
        demo = await tx.demo.findUnique({
          where: { id },
          include: {
            student: { include: { lead: true } },
            subject: true,
            tutor: { include: { employee: true } },
          },
        });
      }

      if (!booking && !demo) throw new NotFoundException('Demo not found');

      const lead = booking?.lead || demo?.student?.lead;
      const leadOwnerId = lead?.assignedToUserId;
      const isLeadOwner = Boolean(leadOwnerId && leadOwnerId === user.id);
      const isBooker = Boolean(
        !leadOwnerId && (
          (booking?.bookedByUserId && booking.bookedByUserId === user.id) ||
          (demo?.bookedByUserId && demo.bookedByUserId === user.id)
        )
      );
      const canManageSales = Boolean(actor.isCeo || actor.isSalesHead || actor.perms?.has('lead.manage_all'));

      if (!isLeadOwner && !isBooker && !canManageSales && !this.isDemoTeamFor(actor, booking, user.id)) {
        throw new ForbiddenException("Only the lead's Sales Counsellor, the Demo team or the CEO can share this demo with the parent");
      }

      const currentStatus = booking?.status || demo?.status;
      if (currentStatus === DemoBookingStatus.CANCELLED || currentStatus === DemoBookingStatus.COMPLETED) {
        throw new BadRequestException('This demo is finished or cancelled, so there is no message to send.');
      }

      const stage = booking?.operationalStage || (
        demo?.status === DemoStatus.COMPLETED
          ? DemoOperationalStage.COMPLETED
          : demo?.meetingLink
          ? DemoOperationalStage.LINK_SHARED
          : DemoOperationalStage.VALID_DEMO
      );
      if (stage !== DemoOperationalStage.LINK_SHARED && stage !== DemoOperationalStage.PARENT_CONFIRMATION) {
        throw new BadRequestException('The demo team must add the meeting link first.');
      }

      const meetingLink = booking?.meetingLink || demo?.meetingLink;
      if (!meetingLink) {
        throw new BadRequestException('The demo team must add the meeting link first.');
      }

      const parentName = (lead?.parentName || [lead?.firstName, lead?.lastName].filter(Boolean).join(' ')).trim() || null;
      const studentName = [booking?.student?.firstName || demo?.student?.firstName, booking?.student?.lastName || demo?.student?.lastName].filter(Boolean).join(' ').trim() || 'Student';

      let sessionsList: Array<{ subjectName: string; tutorName?: string | null }> = [];
      if (booking?.sessions && booking.sessions.length > 0) {
        sessionsList = booking.sessions.map((s: any) => {
          const activeAssignment = (s.tutorAssignments || []).find((ta: any) => ta.status === TutorAssignmentStatus.ACTIVE || ta.status === 'ACTIVE');
          const tutor = activeAssignment?.tutor;
          const tutorName = tutor
            ? [tutor.employee?.firstName, tutor.employee?.lastName].filter(Boolean).join(' ').trim() || tutor.email?.split('@')[0]
            : null;
          return {
            subjectName: s.subject?.name || 'General',
            tutorName,
          };
        });
      } else {
        const legacyTutor = demo?.tutor;
        const tutorName = legacyTutor
          ? [legacyTutor.employee?.firstName, legacyTutor.employee?.lastName].filter(Boolean).join(' ').trim() || legacyTutor.email?.split('@')[0]
          : null;
        sessionsList = [{
          subjectName: demo?.subject?.name || 'General',
          tutorName,
        }];
      }

      const coordinator = booking?.coordinator;
      const coordinatorName = coordinator
        ? [coordinator.employee?.firstName, coordinator.employee?.lastName].filter(Boolean).join(' ').trim() || coordinator.email?.split('@')[0]
        : 'Academic Operations';

      const scheduledDate = booking?.scheduledDate || demo?.scheduledAt;
      const message = this.buildWhatsAppMessage({
        parentName,
        studentName,
        sessions: sessionsList,
        scheduledDate,
        meetingLink,
        coordinatorName,
      });

      const phoneInfo = this.validateAndFormatPhone(lead?.whatsappNumber || lead?.primaryPhone);
      const waUrl = phoneInfo.isValidPhone ? `https://wa.me/${phoneInfo.waNumber}?text=${encodeURIComponent(message)}` : null;

      const now = new Date();
      if (booking && tx.demoBooking) {
        await tx.demoBooking.update({
          where: { id: booking.id },
          data: {
            whatsappOpenedAt: now,
            whatsappOpenedByUserId: user.id,
          },
        });
      }

      await this.audit.recordInTx(tx, {
        entityType: 'DemoBooking',
        entityId: booking?.id || demo?.id,
        action: 'DEMO_WHATSAPP_SHARED',
        actorUserId: user.id,
        newValue: {
          phone: phoneInfo.cleanPhone,
          whatsappOpenedAt: now,
        },
      });

      return {
        success: true,
        waUrl,
        whatsappUrl: waUrl,
        message,
        phone: phoneInfo.cleanPhone,
        isValidPhone: phoneInfo.isValidPhone,
        phoneError: phoneInfo.phoneError,
        parentName,
        studentName,
        sessions: sessionsList,
        scheduledDate,
        meetingLink,
        coordinatorName,
      };
    });
  }

  async confirmParentMeeting(id: string, dto: ConfirmParentMeetingDto, user: ValidatedUser) {
    const actor = await this.getDemoActorContext(user.id);
    this.refuseViewOnly(actor);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      let booking: any = null;
      let demo: any = null;

      if (tx.demoBooking) {
        booking = await tx.demoBooking.findFirst({
          where: { OR: [{ id }, { legacyDemoId: id }] },
          include: { lead: true },
        });
      }

      if (!booking) {
        demo = await tx.demo.findUnique({
          where: { id },
          include: { student: { include: { lead: true } } },
        });
      }

      if (!booking && !demo) throw new NotFoundException('Demo booking not found');

      const lead = booking?.lead || demo?.student?.lead;
      this.assertUpdatesParent(actor, lead?.assignedToUserId, booking?.bookedByUserId ?? demo?.bookedByUserId, user.id);

      const currentStatus = booking?.status || demo?.status;
      if (currentStatus === DemoBookingStatus.CANCELLED || currentStatus === DemoBookingStatus.COMPLETED) {
        throw new BadRequestException('This demo is already finished or cancelled.');
      }

      const currentStage = booking?.operationalStage || (
        demo?.status === DemoStatus.COMPLETED
          ? DemoOperationalStage.COMPLETED
          : demo?.meetingLink
          ? DemoOperationalStage.LINK_SHARED
          : DemoOperationalStage.VALID_DEMO
      );
      if (currentStage !== DemoOperationalStage.LINK_SHARED && currentStage !== DemoOperationalStage.PARENT_CONFIRMATION) {
        throw new BadRequestException('The demo team must add the meeting link first.');
      }

      const meetingLink = booking?.meetingLink || demo?.meetingLink;
      if (!meetingLink) {
        throw new BadRequestException('The demo team must add the meeting link first.');
      }

      const oldStage = booking?.operationalStage || DemoOperationalStage.LINK_SHARED;
      const newStage = DemoOperationalStage.PARENT_CONFIRMATION;

      let updated: any = null;
      if (booking && tx.demoBooking) {
        updated = await tx.demoBooking.update({
          where: { id: booking.id },
          data: {
            confirmationChannel: dto.confirmationChannel,
            parentConfirmedAt: new Date(),
            parentConfirmedByUserId: user.id,
            confirmationNotes: dto.confirmationNotes || null,
            parentReply: null,
            parentReplyNote: null,
            parentReplyAt: null,
            parentReplyBy: null,
            operationalStage: newStage,
          },
        });

        if (oldStage !== newStage && tx.demoOperationalStageHistory) {
          await tx.demoOperationalStageHistory.create({
            data: {
              bookingId: booking.id,
              previousStage: oldStage,
              newStage: newStage,
              changedByUserId: user.id,
              reason: `Parent confirmed via ${dto.confirmationChannel}`,
            },
          });
        }
      } else {
        updated = demo;
      }

      await this.audit.recordInTx(tx, {
        entityType: 'DemoBooking',
        entityId: booking?.id || demo?.id,
        action: 'DEMO_PARENT_CONFIRMED',
        actorUserId: user.id,
        newValue: {
          channel: dto.confirmationChannel,
          notes: dto.confirmationNotes,
          operationalStage: newStage,
        },
      });

      return updated;
    });
  }

  /** The counsellor who owns the lead, or the person who booked the demo while the lead has no owner. */
  private async isSalesOwnerOf(tx: PrismaTxClient, demo: { studentId: string; bookedByUserId?: string | null }, userId: string): Promise<boolean> {
    const student = await tx.student?.findUnique({ where: { id: demo.studentId }, select: { lead: { select: { assignedToUserId: true } } } });
    const owner = student?.lead?.assignedToUserId;
    return owner ? owner === userId : Boolean(student && demo.bookedByUserId === userId);
  }

  /**
   * Saves what the parent said when it was not yes: no answer, another time, or not coming. The demo itself stays as it
   * is; the Demo team is told when there is something for them to do. A parent who had confirmed is no longer confirmed.
   */
  async recordParentReply(id: string, dto: ParentReplyDto, user: ValidatedUser) {
    const actor = await this.getDemoActorContext(user.id);
    this.refuseViewOnly(actor);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const booking = await tx.demoBooking.findFirst({
        where: { OR: [{ id }, { legacyDemoId: id }] },
        include: { lead: { select: { assignedToUserId: true } } },
      });
      if (!booking) throw new NotFoundException('Demo booking not found');

      const owner = booking.lead?.assignedToUserId;
      this.assertUpdatesParent(actor, owner, booking.bookedByUserId, user.id);
      if (!OPEN_BOOKING_STATUSES.includes(booking.status)) {
        throw new BadRequestException('This demo is already completed, missed or cancelled');
      }
      if (dto.reply === 'NO_ANSWER' && booking.parentConfirmedAt) {
        throw new BadRequestException('The parent has already confirmed this demo');
      }

      const wasConfirmed = booking.operationalStage === DemoOperationalStage.PARENT_CONFIRMATION;
      const note = dto.note?.trim() || null;
      const updated = await tx.demoBooking.update({
        where: { id: booking.id },
        data: {
          parentReply: dto.reply,
          parentReplyNote: note,
          parentReplyAt: new Date(),
          parentReplyBy: user.id,
          ...(dto.reply === 'NO_ANSWER'
            ? {}
            : { parentConfirmedAt: null, parentConfirmedByUserId: null, confirmationChannel: null, confirmationNotes: null }),
          ...(wasConfirmed ? { operationalStage: DemoOperationalStage.LINK_SHARED } : {}),
        },
      });
      const demoId = booking.legacyDemoId || booking.id;
      await this.audit.recordInTx(tx, {
        entityType: 'demo',
        entityId: demoId,
        action: `DEMO_PARENT_${dto.reply}`,
        actorUserId: user.id,
        oldValue: { parentReply: booking.parentReply, parentConfirmedAt: booking.parentConfirmedAt },
        newValue: { parentReply: dto.reply },
        reason: note ?? undefined,
      });

      if (dto.reply !== 'NO_ANSWER') {
        await this.notificationsQueue.add('send', { type: 'DEMO_PARENT_REPLY', entityType: 'demo', entityId: demoId });
      }
      return updated;
    });
  }

  async reassignCoordinator(id: string, dto: ReassignCoordinatorDto, user: ValidatedUser) {
    const actor = await this.getDemoActorContext(user.id);
    this.refuseViewOnly(actor);

    if (!actor.isCompanyWide && !actor.isSalesHead && !actor.isCoordinator) {
      throw new ForbiddenException('Only the Demo Head, Demo Admin or this demo\'s coordinator can change the coordinator.');
    }

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      let booking: any = null;
      if (tx.demoBooking) {
        booking = await tx.demoBooking.findFirst({
          where: { OR: [{ id }, { legacyDemoId: id }] },
        });
      }
      if (!booking) throw new NotFoundException('Demo booking not found');

      const oldCoordinatorId = booking.coordinatorId;

      const newCoordinator = await tx.user.findUnique({
        where: { id: dto.coordinatorId },
        include: { employee: true },
      });
      if (!newCoordinator || newCoordinator.status !== UserStatus.ACTIVE) {
        throw new BadRequestException('This coordinator no longer works here. Choose another.');
      }

      const updated = await tx.demoBooking.update({
        where: { id: booking.id },
        data: { coordinatorId: dto.coordinatorId },
      });

      if (tx.roundRobinCoordinatorState) {
        if (oldCoordinatorId) {
          const oldState = await tx.roundRobinCoordinatorState.findUnique({
            where: { userId: oldCoordinatorId },
          });
          if (oldState && oldState.currentLoad > 0) {
            await tx.roundRobinCoordinatorState.update({
              where: { userId: oldCoordinatorId },
              data: { currentLoad: oldState.currentLoad - 1 },
            });
          }
        }

        const newState = await tx.roundRobinCoordinatorState.findUnique({
          where: { userId: dto.coordinatorId },
        });
        if (newState) {
          await tx.roundRobinCoordinatorState.update({
            where: { userId: dto.coordinatorId },
            data: { currentLoad: newState.currentLoad + 1 },
          });
        }
      }

      await this.audit.recordInTx(tx, {
        entityType: 'DemoBooking',
        entityId: booking.id,
        action: 'DEMO_COORDINATOR_REASSIGNED',
        actorUserId: user.id,
        oldValue: { coordinatorId: oldCoordinatorId },
        newValue: { coordinatorId: dto.coordinatorId, reason: dto.reason },
      });

      return updated;
    });
  }

  async getCoordinators() {
    return this.prisma.user.findMany({
      where: {
        status: UserStatus.ACTIVE,
        userRoles: {
          some: {
            role: { code: { in: ['DEMO_COORDINATOR', 'DEMO_HEAD', 'DEMO_ADMIN'] } },
          },
        },
      },
      select: {
        id: true,
        email: true,
        employee: {
          select: {
            firstName: true,
            lastName: true,
          },
        },
      },
      orderBy: { email: 'asc' },
    });
  }
}
