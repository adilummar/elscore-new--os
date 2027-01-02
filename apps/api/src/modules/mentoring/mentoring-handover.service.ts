import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DemoStatus, EnrollmentState, LeadStatus, Prisma } from '@prisma/client';

import { AuditService } from '../../common/audit/audit.service';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';

import { liveSalesValues } from './handover-sales-live';
import { MentoringAllocationService } from './mentoring-allocation.service';
import { MentoringPaymentService } from './mentoring-payment.service';
import { FIRST_SALE_OPEN } from './unpaid-start';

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
] as const;

/** A closed lead: Sales reopens it before enrolling anyone. */
const NOT_OPEN: readonly LeadStatus[] = [LeadStatus.NOT_INTERESTED, LeadStatus.LOST, LeadStatus.JUNK];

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
  'The family is enrolled by itself once Finance verifies the payment. Press Parent paid on the quotation to send it to Finance.';

export const CHOOSE_CHILD_MESSAGE =
  'More than one child has a completed demo and no payment yet. Open the Students tab and press Enrol before payment on the child who is starting.';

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
    @Optional() private readonly payments?: MentoringPaymentService,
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
        'A Mentor is already starting this student. Ask Mentoring to cancel that first, then change the lead status.',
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

      await this.markEnrolled(tx, leadId, actorUserId, reason);
      const result = await this.ensureHandoverInTx(tx, leadId, actorUserId, { strict: false });
      return { state: result.created.length > 0 ? 'ENROLLED' : 'NOTHING_TO_DO', studentIds: result.created.map((c) => c.studentId) };
    });
  }

  private async markEnrolled(tx: PrismaTxClient, leadId: string, actorUserId: string, reason: string): Promise<void> {
    if (await this.hasBeenEnrolled(tx, leadId)) return;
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

  /**
   * Sales enrols one child before any payment (owner decision 2026-12-30). Classes may start, for 3 hours in total;
   * MentoringPaymentService pauses them after that until Finance verifies a payment. The caller has checked who asks.
   */
  async enrolBeforePayment(studentId: string, actorUserId: string): Promise<{ activationId: string }> {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const found = await tx.student.findUnique({ where: { id: studentId }, select: { leadId: true } });
      if (!found) throw new NotFoundException('Student not found');
      await tx.$executeRaw`SELECT 1 FROM leads WHERE id = ${found.leadId} FOR UPDATE`;
      const student = await tx.student.findUniqueOrThrow({
        where: { id: studentId },
        select: {
          demoSkippedAt: true,
          demos: DEMO_DONE,
          enrollmentHandover: { select: { id: true } },
          lead: { select: { status: true, isArchived: true } },
          _count: { select: { requirements: { where: { removedAt: null } } } },
        },
      });
      if (student.enrollmentHandover) throw new ConflictException('This student is already enrolled.');
      if (student.lead.isArchived || NOT_OPEN.includes(student.lead.status)) throw new BadRequestException('This lead is closed. Reopen it first.');
      if (student._count.requirements === 0) throw new BadRequestException('Add at least one subject first.');
      if (!demoDone(student)) throw new BadRequestException(NO_DEMO_MESSAGE);

      await this.markEnrolled(tx, found.leadId, actorUserId, 'Enrolled before payment');
      const result = await this.ensureHandoverInTx(tx, found.leadId, actorUserId, { strict: false, unpaidStudentId: studentId });
      const mine = result.created.find((c) => c.studentId === studentId);
      if (!mine) throw new ConflictException('This student could not be enrolled. Refresh and try again.');
      return { activationId: mine.activationId };
    });
  }

  /**
   * Idempotent: creates the handover, activation and Stage 1 for every student of the lead that
   * has a verified payment, at least one requirement, a completed (or skipped) demo and no handover yet. `unpaidStudentId` is let in without the payment;
   * `allowUnpaid` does the same when only one child can be meant. Safe to call repeatedly and concurrently.
   * Runs inside the caller's transaction so the lead status and the handover commit together.
   */
  async ensureHandoverInTx(
    tx: PrismaTxClient,
    leadId: string,
    actorUserId: string,
    options: { strict?: boolean; unpaidStudentId?: string; allowUnpaid?: boolean } = {},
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

    let unpaidStudentId = options.unpaidStudentId;
    if (options.allowUnpaid && !hasAnyHandover && !eligible.some((s) => paid.has(s.id))) {
      const ready = eligible.filter(demoDone);
      if (ready.length === 0) throw new BadRequestException(NO_DEMO_MESSAGE);
      if (ready.length > 1) throw new BadRequestException(CHOOSE_CHILD_MESSAGE);
      unpaidStudentId = ready[0].id;
    }
    if (strict && !hasAnyHandover && !unpaidStudentId && !eligible.some((s) => paid.has(s.id))) throw new BadRequestException(NOT_PAID_MESSAGE);
    if (strict && !hasAnyHandover && !unpaidStudentId && !eligible.some((s) => paid.has(s.id) && demoDone(s))) throw new BadRequestException(NO_DEMO_MESSAGE);

    for (const student of lead.students) {
      if (student.enrollmentHandover) {
        result.alreadyHandedOver.push(student.id);
        continue;
      }
      const unpaid = !paid.has(student.id);
      if (unpaid && student.id !== unpaidStudentId) {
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
        notes: student.notes,
        requirements: student.requirements.map((r) => ({ gradeName: r.grade?.name, curriculumName: r.curriculum?.name })),
      });
      take('student.grade', 'STUDENT', live['student.grade']);
      take('student.curriculum', 'STUDENT', live['student.curriculum']);
      take('academic.preferredLanguage', 'STUDENT', live['academic.preferredLanguage']);
      take('student.cityLocation', 'STUDENT', text(student.cityLocation));
      take('student.notes', 'STUDENT', text(student.notes));
      // The learning profile: named parts of the same notes.
      take('parentExpectations', 'STUDENT', live.parentExpectations);
      take('studentEngagement', 'STUDENT', live.studentEngagement);
      take('student.learningConcerns', 'STUDENT', live['student.learningConcerns']);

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
          ...(unpaid ? { enrolledUnpaidAt: now } : {}),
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
          ...(unpaid ? { enrolledBeforePayment: true } : {}),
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

  /**
   * Handed over and past the first sale: from here on the Mentor quotes and collects. A student enrolled before any
   * payment is still Sales' first sale until Finance verifies one (owner decision 2026-12-30).
   */
  async isPastFirstSale(client: Pick<PrismaTxClient, 'enrollmentHandover'>, studentId: string): Promise<boolean> {
    if (!(await this.isHandedOver(client, studentId))) return false;
    return (await client.enrollmentHandover.count({ where: { studentId, ...FIRST_SALE_OPEN } })) === 0;
  }

  /** Sales may not change a student (or their requirements) once the student has been handed over. */
  async assertStudentEditableBySales(client: Pick<PrismaTxClient, 'enrollmentHandover'>, studentId: string): Promise<void> {
    const handover = await client.enrollmentHandover.findUnique({
      where: { studentId },
      select: { id: true },
    });
    if (handover) throw new ForbiddenException(STUDENT_LOCKED_MESSAGE);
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
            enrolledUnpaidAt: true,
            missingFields: true,
            lastError: true,
            activation: { select: { id: true, status: true, currentStage: true, currentMentorUserId: true } },
          },
        },
      },
    });

    const mentorIds = students.map((s) => s.enrollmentHandover?.activation?.currentMentorUserId).filter((id): id is string => !!id);
    const mentors = new Map<string, string>();
    if (mentorIds.length > 0) {
      for (const e of await this.prisma.employee.findMany({ where: { userId: { in: [...new Set(mentorIds)] } }, select: { userId: true, firstName: true, lastName: true } })) {
        mentors.set(e.userId, `${e.firstName} ${e.lastName}`.trim());
      }
    }
    // Classes done are the ones the Mentor verified as held.
    const activationIds = students.map((s) => s.enrollmentHandover?.activation?.id).filter((id): id is string => !!id);
    const done = new Map<string, number>();
    if (activationIds.length > 0) {
      const counts = await this.prisma.mentoringClassSession.groupBy({
        by: ['activationId'],
        where: { activationId: { in: activationIds }, status: 'VERIFIED', verifiedMinutes: { gt: 0 } },
        _count: { _all: true },
      });
      for (const c of counts) done.set(c.activationId, c._count._all);
    }
    const unpaid = this.payments
      ? await this.payments.unpaidStarts(students.flatMap((s) => (s.enrollmentHandover?.enrolledUnpaidAt && s.enrollmentHandover.activation ? [{ id: s.enrollmentHandover.activation.id, studentId: s.id }] : [])))
      : new Map<string, never>();
    const activationOf = (a: { id: string; status: string; currentStage: number; currentMentorUserId: string | null } | null) =>
      a && {
        id: a.id,
        status: a.status,
        currentStage: a.currentStage,
        mentorName: a.currentMentorUserId ? mentors.get(a.currentMentorUserId) ?? null : null,
        classesDone: done.get(a.id) ?? 0,
        /** Enrolled before payment and still unpaid: class time used, and since when classes are paused. */
        unpaidStart: unpaid.get(a.id) ?? null,
      };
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
            activation: activationOf(s.enrollmentHandover.activation),
          }
        : null,
    }));
  }
}
