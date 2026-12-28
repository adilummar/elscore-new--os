import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { DemoStatus, EnrollmentState, HoursPeriod, LeadStatus, Prisma } from '@prisma/client';

import { AuditService } from '../../common/audit/audit.service';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';

import { liveSalesValues } from './handover-sales-live';
import { wouldExceed } from './mentor-capacity';
import { MentoringAllocationService } from './mentoring-allocation.service';
import { MentoringCapacityService } from './mentoring-capacity.service';
import { loadLockedActivation } from './mentoring-guards';
import { MentoringHistoryService } from './mentoring-history.service';
import { reconcileSectionVerifications } from './section-verification';

/** The only Sales status transition that starts a Mentoring handover. PAID never does. */
export const HANDOVER_TRIGGER_STATUS: LeadStatus = LeadStatus.ENROLLED;

/**
 * Statuses in which a lead can hold an open Mentoring activation. Moving out of these to any other
 * status is blocked while an activation is open.
 */
export const OPEN_ACTIVATION_STATUSES: readonly LeadStatus[] = [LeadStatus.ENROLLED, LeadStatus.PAID];

export const MONTHLY_HOURS_LOCKED_MESSAGE =
  'This student has been handed over to Mentoring, so monthly hours can no longer be changed through a quotation. Request the correction through Mentoring, then generate the quotation using the verified hours.';

export const STUDENT_LOCKED_MESSAGE =
  'This student has been handed over to Mentoring. Sales can still add a subject or another child. Other changes are made by the Mentor.';

/** Stage 1 is created at handover; the remaining six stages belong to the WP3 workflow engine. */
const STAGE_ONE = { stageNumber: 1, key: 'ADMISSION_HANDOVER' } as const;

/** Information Mentoring needs that the Sales admission record does not collect. */
const NOT_COLLECTED_IN_SALES = [
  'parent.relationship',
  'tutor.assignments',
  'academic.previousPerformance',
  'timetable.schedule',
  'examination.upcoming',
  'parentExpectations',
  'studentEngagement',
] as const;

interface TransferredField {
  field: string;
  source: 'LEAD' | 'STUDENT' | 'REQUIREMENT';
  value: unknown;
}

interface MissingField {
  field: string;
  reason: 'NOT_COLLECTED_IN_SALES' | 'NOT_PROVIDED';
}

/** Enrolled means paid (owner decision 2026-12-22). */
export const NOT_PAID_MESSAGE =
  'A lead can be enrolled only after Finance has verified a payment. Send the agreed quotation to Finance with the payment details; the student is enrolled automatically when it is verified.';

export const NO_DEMO_MESSAGE = 'A student can be enrolled only after a demo of their own is completed.';

export interface EnrolResult {
  state: 'ENROLLED' | 'NOTHING_TO_DO' | 'NO_DEMO' | 'NO_SUBJECTS';
  studentIds: string[];
}

export interface HandoverResult {
  created: Array<{ studentId: string; handoverId: string; activationId: string }>;
  alreadyHandedOver: string[];
  skippedWithoutRequirements: string[];
  /** Brothers and sisters whose own payment is not verified yet stay with Sales. */
  skippedUnpaid: string[];
  /** Paid, but without a completed demo of their own, and nobody skipped it (owner decision 2026-12-23). */
  skippedWithoutDemo: string[];
}

/** Just enough of a student's demos to know whether one is completed. */
const DEMO_DONE = { where: { status: DemoStatus.COMPLETED }, take: 1, select: { id: true } } as const;

function demoDone(student: { demoSkippedAt: Date | null; demos: unknown[] }): boolean {
  return student.demoSkippedAt !== null || student.demos.length > 0;
}

function text(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

@Injectable()
export class MentoringHandoverService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly allocation: MentoringAllocationService,
  ) {}

  /**
   * True when moving the lead to `nextStatus` is not allowed because Mentoring has already
   * started for one of its students. Sales must have the activation cancelled first.
   */
  async assertCanLeaveEnrolled(tx: PrismaTxClient, leadId: string, nextStatus: LeadStatus): Promise<void> {
    if (OPEN_ACTIVATION_STATUSES.includes(nextStatus)) return;

    const open = await tx.mentoringActivation.count({
      where: { leadId, status: { not: 'CANCELLED' } },
    });
    if (open > 0) {
      throw new ConflictException(
        'This lead has an open Mentoring activation. Cancel the activation before changing the lead out of ENROLLED/PAID.',
      );
    }
  }

  /**
   * Students of this lead whose payment Finance has verified. Money given back in full does not count.
   * A quotation accepted before payments were linked to quotations counts as paid: it has no bill to look at.
   */
  async paidStudentIds(client: Pick<PrismaTxClient, 'invoice' | 'quotation'>, leadId: string): Promise<Set<string>> {
    const [bills, accepted] = await Promise.all([
      client.invoice.findMany({
        where: { student: { leadId }, status: { not: 'VOIDED' } },
        select: {
          studentId: true,
          collections: { where: { status: 'POSTED' }, select: { amount: true, refunds: { where: { status: 'APPROVED' }, select: { amount: true } } } },
          payments: { where: { status: 'SUCCESS' }, select: { amount: true, refunds: { where: { status: 'EXECUTED' }, select: { amount: true } } } },
        },
      }),
      client.quotation.findMany({ where: { leadId, financeAcceptedAt: { not: null }, invoices: { none: {} } }, select: { studentId: true } }),
    ]);
    const kept = new Map<string, Prisma.Decimal>();
    for (const b of bills) {
      for (const p of [...b.collections, ...b.payments]) {
        const net = p.refunds.reduce((left, r) => left.sub(r.amount), new Prisma.Decimal(p.amount));
        kept.set(b.studentId, (kept.get(b.studentId) ?? new Prisma.Decimal(0)).add(net));
      }
    }
    return new Set([...[...kept].filter(([, net]) => net.gt(0)).map(([id]) => id), ...accepted.map((q) => q.studentId)]);
  }

  /**
   * Enrols a lead by itself once a payment is verified and the paid child has a completed demo, and hands the
   * paid students to Mentoring. A demo of a brother or sister does not count (owner decision 2026-12-23). Safe to call again: it does nothing when there is nothing new.
   */
  async enrolPaidLead(leadId: string, actorUserId: string, reason: string): Promise<EnrolResult> {
    return this.prisma.$transaction(async (tx: PrismaTxClient): Promise<EnrolResult> => {
      await tx.$executeRaw`SELECT 1 FROM leads WHERE id = ${leadId} FOR UPDATE`;
      const paid = await this.paidStudentIds(tx, leadId);
      const waiting = await tx.student.findMany({
        where: { leadId, id: { in: [...paid] }, enrollmentHandover: null },
        select: { id: true, demoSkippedAt: true, demos: DEMO_DONE, _count: { select: { requirements: true } } },
      });
      if (waiting.length === 0) return { state: 'NOTHING_TO_DO', studentIds: [] };
      if (waiting.every((s) => s._count.requirements === 0)) return { state: 'NO_SUBJECTS', studentIds: [] };
      if (!waiting.some((s) => s._count.requirements > 0 && demoDone(s))) return { state: 'NO_DEMO', studentIds: [] };

      if (!(await this.hasBeenEnrolled(tx, leadId))) {
        const lead = await tx.lead.findUniqueOrThrow({ where: { id: leadId }, select: { status: true } });
        await tx.lead.update({ where: { id: leadId }, data: { status: LeadStatus.ENROLLED } });
        await tx.leadStatusHistory.create({
          data: { leadId, oldStatus: lead.status, newStatus: LeadStatus.ENROLLED, reason, changedByUserId: actorUserId },
        });
        await this.audit.recordInTx(tx, {
          entityType: 'Lead',
          entityId: leadId,
          action: 'STATUS_CHANGE',
          actorUserId,
          reason,
          oldValue: { status: lead.status },
          newValue: { status: LeadStatus.ENROLLED },
        });
      }
      const result = await this.ensureHandoverInTx(tx, leadId, actorUserId, { strict: false });
      return { state: result.created.length > 0 ? 'ENROLLED' : 'NOTHING_TO_DO', studentIds: result.created.map((c) => c.studentId) };
    });
  }

  /**
   * Idempotent: creates the handover, activation and Stage 1 for every student of the lead that
   * has a verified payment, at least one requirement, a completed (or skipped) demo and no handover yet. Safe to call repeatedly and concurrently.
   * Runs inside the caller's transaction so the lead status and the handover commit together.
   */
  async ensureHandoverInTx(
    tx: PrismaTxClient,
    leadId: string,
    actorUserId: string,
    options: { strict?: boolean } = {},
  ): Promise<HandoverResult> {
    const strict = options.strict ?? true;
    // Serialise concurrent ENROLLED/retry requests for the same lead.
    await tx.$executeRaw`SELECT 1 FROM leads WHERE id = ${leadId} FOR UPDATE`;

    const lead = await tx.lead.findUnique({
      where: { id: leadId },
      include: {
        students: {
          orderBy: { createdAt: 'asc' },
          include: {
            enrollmentHandover: { select: { id: true } },
            demos: DEMO_DONE,
            curriculum: { select: { code: true, name: true } },
            grade: { select: { code: true, name: true } },
            requirements: {
              orderBy: { createdAt: 'asc' },
              include: {
                subject: { select: { code: true, name: true } },
                curriculum: { select: { code: true, name: true } },
                grade: { select: { code: true, name: true } },
              },
            },
          },
        },
      },
    });
    if (!lead) throw new BadRequestException('Lead not found');

    const result: HandoverResult = { created: [], alreadyHandedOver: [], skippedWithoutRequirements: [], skippedUnpaid: [], skippedWithoutDemo: [] };
    const paid = await this.paidStudentIds(tx, leadId);

    const eligible = lead.students.filter((s) => s.requirements.length > 0);
    const hasAnyHandover = lead.students.some((s) => s.enrollmentHandover);
    if (strict && eligible.length === 0 && !hasAnyHandover) {
      throw new BadRequestException(
        'Cannot hand over to Mentoring: add at least one student with at least one subject requirement first.',
      );
    }

    if (strict && !hasAnyHandover && !eligible.some((s) => paid.has(s.id))) throw new BadRequestException(NOT_PAID_MESSAGE);
    if (strict && !hasAnyHandover && !eligible.some((s) => paid.has(s.id) && demoDone(s))) throw new BadRequestException(NO_DEMO_MESSAGE);

    for (const student of lead.students) {
      if (student.enrollmentHandover) {
        result.alreadyHandedOver.push(student.id);
        continue;
      }
      if (!paid.has(student.id)) {
        result.skippedUnpaid.push(student.id);
        continue;
      }
      if (student.requirements.length === 0) {
        result.skippedWithoutRequirements.push(student.id);
        continue;
      }
      if (!demoDone(student)) {
        result.skippedWithoutDemo.push(student.id);
        continue;
      }

      const transferred: TransferredField[] = [];
      const missing: MissingField[] = NOT_COLLECTED_IN_SALES.map((field) => ({
        field,
        reason: 'NOT_COLLECTED_IN_SALES' as const,
      }));
      const take = (field: string, source: TransferredField['source'], value: unknown) => {
        if (value === null || value === undefined || value === '') {
          missing.push({ field, reason: 'NOT_PROVIDED' });
        } else {
          transferred.push({ field, source, value });
        }
      };

      take('student.firstName', 'STUDENT', text(student.firstName));
      take('student.lastName', 'STUDENT', text(student.lastName));
      take('student.dateOfBirth', 'STUDENT', student.dateOfBirth?.toISOString().slice(0, 10));
      take('student.gender', 'STUDENT', text(student.gender));
      take('student.schoolName', 'STUDENT', text(student.schoolName));
      // Sales records grade and curriculum on each subject requirement, and the class language when booking a demo.
      const live = liveSalesValues({
        gradeName: student.grade?.name,
        curriculumName: student.curriculum?.name,
        currentGrade: student.currentGrade,
        teachingLanguage: student.teachingLanguage,
        requirements: student.requirements.map((r) => ({ gradeName: r.grade?.name, curriculumName: r.curriculum?.name })),
      });
      take('student.grade', 'STUDENT', live['student.grade']);
      take('student.curriculum', 'STUDENT', live['student.curriculum']);
      take('academic.preferredLanguage', 'STUDENT', live['academic.preferredLanguage']);
      take('student.cityLocation', 'STUDENT', text(student.cityLocation));
      take('student.notes', 'STUDENT', text(student.notes));

      const parentName = [text(lead.firstName), text(lead.lastName)].filter(Boolean).join(' ');
      take('parent.name', 'LEAD', parentName || null);
      take('parent.primaryPhone', 'LEAD', text(lead.primaryPhone));
      // One alternate / emergency number: the second Sales number is used when the first is empty.
      take('parent.altPhone1', 'LEAD', text(lead.altPhone1) ?? text(lead.altPhone2));
      take('parent.whatsappNumber', 'LEAD', text(lead.whatsappNumber));

      const requirements = student.requirements.map((r) => ({
        requirementId: r.id,
        subject: r.subject.name,
        curriculum: r.curriculum.name,
        grade: r.grade.name,
        monthlyHours: r.monthlyHours?.toString() ?? null,
        hoursPeriod: r.hoursPeriod,
        syllabus: text(r.syllabus),
        notes: text(r.notes),
      }));
      transferred.push({ field: 'academic.subjects', source: 'REQUIREMENT', value: requirements });

      const sourceSnapshot = {
        capturedAt: new Date().toISOString(),
        lead: {
          id: lead.id,
          businessId: lead.businessId,
          firstName: lead.firstName,
          lastName: lead.lastName,
          primaryPhone: lead.primaryPhone,
          altPhone1: lead.altPhone1,
          altPhone2: lead.altPhone2,
          whatsappNumber: lead.whatsappNumber,
          status: lead.status,
        },
        student: {
          id: student.id,
          businessId: student.businessId,
          firstName: student.firstName,
          lastName: student.lastName,
          dateOfBirth: student.dateOfBirth?.toISOString() ?? null,
          gender: student.gender,
          schoolName: student.schoolName,
          currentGrade: student.currentGrade,
          cityLocation: student.cityLocation,
          notes: student.notes,
          teachingLanguage: student.teachingLanguage ?? null,
          curriculum: student.curriculum?.name ?? null,
          grade: student.grade?.name ?? null,
        },
        requirements,
      };

      const now = new Date();
      const handover = await tx.enrollmentHandover.create({
        data: {
          leadId: lead.id,
          studentId: student.id,
          status: 'COMPLETED',
          completedAt: now,
          triggeredByUserId: actorUserId,
          sourceSnapshot: sourceSnapshot,
          transferredFields: transferred as unknown as Prisma.InputJsonValue,
          missingFields: missing as unknown as Prisma.InputJsonValue,
        },
      });

      const activation = await tx.mentoringActivation.create({
        data: {
          leadId: lead.id,
          studentId: student.id,
          handoverId: handover.id,
          status: 'AWAITING_ALLOCATION',
          currentStage: STAGE_ONE.stageNumber,
          stages: {
            create: [{ stageNumber: STAGE_ONE.stageNumber, key: STAGE_ONE.key, status: 'NOT_STARTED' }],
          },
        },
      });

      await tx.student.update({
        where: { id: student.id },
        data: { enrollmentState: EnrollmentState.ENROLLED },
      });

      // Automatic Mentor allocation (or the allocation queue) happens in the same transaction.
      await this.allocation.autoAllocateInTx(tx, activation.id, actorUserId);

      await this.audit.recordInTx(tx, {
        entityType: 'EnrollmentHandover',
        entityId: handover.id,
        action: 'CREATE',
        actorUserId,
        newValue: {
          leadId: lead.id,
          studentId: student.id,
          activationId: activation.id,
          transferredFieldCount: transferred.length,
          missingFieldCount: missing.length,
        },
      });

      result.created.push({ studentId: student.id, handoverId: handover.id, activationId: activation.id });
    }

    return result;
  }

  /**
   * A lead "has been enrolled" when it is ENROLLED, or PAID after having been ENROLLED.
   * A lead that reached PAID without ever being ENROLLED is not eligible for Mentoring.
   */
  async hasBeenEnrolled(client: Pick<PrismaTxClient, 'lead' | 'leadStatusHistory'>, leadId: string): Promise<boolean> {
    const lead = await client.lead.findUnique({ where: { id: leadId }, select: { status: true } });
    if (!lead) return false;
    if (lead.status === LeadStatus.ENROLLED) return true;
    if (lead.status !== LeadStatus.PAID) return false;
    const enrolledBefore = await client.leadStatusHistory.count({
      where: { leadId, newStatus: LeadStatus.ENROLLED },
    });
    return enrolledBefore > 0;
  }

  /**
   * Called after Sales adds or changes a student/requirement under a lead. If the lead is already
   * enrolled, hands over any newly eligible student automatically. Never throws for "nothing eligible".
   */
  async ensureHandoverIfEnrolledInTx(tx: PrismaTxClient, leadId: string, actorUserId: string): Promise<HandoverResult | null> {
    await tx.$executeRaw`SELECT 1 FROM leads WHERE id = ${leadId} FOR UPDATE`;
    if (!(await this.hasBeenEnrolled(tx, leadId))) return null;
    return this.ensureHandoverInTx(tx, leadId, actorUserId, { strict: false });
  }

  /** True once a handover exists for the student. The record is never deleted, so this is permanent. */
  async isHandedOver(client: Pick<PrismaTxClient, 'enrollmentHandover'>, studentId: string): Promise<boolean> {
    const handover = await client.enrollmentHandover.findUnique({ where: { studentId }, select: { id: true } });
    return handover !== null;
  }

  /** Sales may not change a student (or their requirements) once the student has been handed over. */
  async assertStudentEditableBySales(client: Pick<PrismaTxClient, 'enrollmentHandover'>, studentId: string): Promise<void> {
    const handover = await client.enrollmentHandover.findUnique({
      where: { studentId },
      select: { id: true },
    });
    if (handover) throw new ForbiddenException(STUDENT_LOCKED_MESSAGE);
  }

  /**
   * Sales adds a subject the parent asked for after the student went to Mentoring (owner request 2026-12-28). The same rules as when the
   * Mentor adds one: hours are needed, a subject is not taken twice, and the hours must fit the Mentor's limit. The Mentor is told, and
   * sets its schedule and tutor.
   */
  async addSubjectFromSalesInTx(
    tx: PrismaTxClient,
    studentId: string,
    dto: { subjectId: string; curriculumId: string; gradeId: string; monthlyHours?: number | null; hoursPeriod?: HoursPeriod; syllabus?: string; notes?: string },
    businessId: string,
    userId: string,
  ) {
    const found = await tx.mentoringActivation.findUnique({ where: { studentId }, select: { id: true } });
    if (!found) throw new ForbiddenException(STUDENT_LOCKED_MESSAGE);
    const activation = await loadLockedActivation(tx, found.id);
    if (activation.status === 'STUDENT_STOPPED' || activation.status === 'CANCELLED') throw new ConflictException('This student has stopped. Ask the Mentor to restart them, then add the subject.');
    const hours = Number(dto.monthlyHours ?? 0);
    if (!(hours > 0)) throw new BadRequestException('Enter the hours agreed with the parent.');
    const subject = await tx.subject.findUnique({ where: { id: dto.subjectId } });
    if (!subject) throw new BadRequestException('That subject is not in the subject list.');
    if (await tx.requirement.findFirst({ where: { studentId, subjectId: dto.subjectId, removedAt: null }, select: { id: true } })) {
      throw new ConflictException(`${subject.name} is already one of this student's subjects.`);
    }
    const mentorId = activation.currentMentorUserId;
    if (mentorId) {
      const cap = await new MentoringCapacityService(this.prisma).capacityOf(tx, mentorId);
      if (wouldExceed(cap.limitHours, cap.allocatedHours, hours)) {
        throw new ConflictException("These hours do not fit the Mentor's monthly limit. Ask the Mentoring Head to raise it or add the subject.");
      }
    }
    const requirement = await tx.requirement.create({ data: { ...dto, studentId, businessId } });
    await new MentoringHistoryService(this.audit).record(tx, {
      activationId: activation.id,
      type: 'MENTORING_SUBJECT_ADDED',
      actorUserId: userId,
      payload: { requirementId: requirement.id, subjectId: subject.id, subjectName: subject.name, monthlyHours: hours, hoursPeriod: requirement.hoursPeriod, source: 'SALES' },
    });
    await reconcileSectionVerifications(tx, activation.id, userId);
    if (mentorId && mentorId !== userId) {
      const student = await tx.student.findUnique({ where: { id: studentId }, select: { firstName: true, lastName: true } });
      const name = [student?.firstName, student?.lastName].filter(Boolean).join(' ').trim() || 'a student';
      await tx.notification.create({
        data: { recipientUserId: mentorId, type: 'MENTORING_SUBJECT_ADDED_BY_SALES', entityType: 'MentoringActivation', entityId: activation.id, action: `/mentoring/students/${activation.id}`, message: `Sales added ${subject.name} for ${name}. Set its schedule and tutor.`, dedupeKey: `subject-added:${requirement.id}` },
      });
    }
    return requirement;
  }

  /** Safe retry for a lead whose handover is missing or incomplete (idempotent). */
  async retryForLead(leadId: string, actorUserId: string): Promise<HandoverResult> {
    const lead = await this.prisma.lead.findUnique({ where: { id: leadId }, select: { id: true } });
    if (!lead) throw new BadRequestException('Lead not found');
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      await tx.$executeRaw`SELECT 1 FROM leads WHERE id = ${leadId} FOR UPDATE`;
      if (!(await this.hasBeenEnrolled(tx, leadId))) {
        throw new BadRequestException('The lead must have been ENROLLED before it can be handed over to Mentoring.');
      }
      return this.ensureHandoverInTx(tx, leadId, actorUserId);
    });
  }

  /** Read-only handover status for the Sales lead page. */
  async getStatusForLead(leadId: string) {
    const students = await this.prisma.student.findMany({
      where: { leadId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        businessId: true,
        firstName: true,
        lastName: true,
        enrollmentState: true,
        _count: { select: { requirements: true } },
        enrollmentHandover: {
          select: {
            id: true,
            status: true,
            completedAt: true,
            missingFields: true,
            lastError: true,
            activation: { select: { id: true, status: true, currentStage: true } },
          },
        },
      },
    });

    return students.map((s) => ({
      studentId: s.id,
      studentBusinessId: s.businessId,
      studentName: [s.firstName, s.lastName].filter(Boolean).join(' '),
      enrollmentState: s.enrollmentState,
      requirementCount: s._count.requirements,
      handover: s.enrollmentHandover
        ? {
            id: s.enrollmentHandover.id,
            status: s.enrollmentHandover.status,
            completedAt: s.enrollmentHandover.completedAt,
            missingFieldCount: Array.isArray(s.enrollmentHandover.missingFields)
              ? s.enrollmentHandover.missingFields.length
              : 0,
            lastError: s.enrollmentHandover.lastError,
            activation: s.enrollmentHandover.activation,
          }
        : null,
    }));
  }
}
