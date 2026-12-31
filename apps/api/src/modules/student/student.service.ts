import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DemoStatus, EnrollmentState, Prisma } from '@prisma/client';

import { AuditService } from '../../common/audit/audit.service';
import { IdGeneratorService } from '../../common/id-generator/id-generator.service';
import { demoTeamWorksOnLead } from '../../common/lead-access/demo-lead-access';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';
import { RbacService } from '../../common/rbac/rbac.service';
import { PaymentAlertsService } from '../finance/income/payment-alerts.service';
import { MentoringHandoverService } from '../mentoring/mentoring-handover.service';
import { MentoringWorkflowService } from '../mentoring/mentoring-workflow.service';
import { isNewChildOfEnrolledFamily } from '../mentoring/second-child';

import { CreateRequirementDto } from './dto/create-requirement.dto';
import { CreateStudentDto } from './dto/create-student.dto';
import { UpdateRequirementDto } from './dto/update-requirement.dto';
import { UpdateStudentDto } from './dto/update-student.dto';
import {
  StudentDeletionBlocker,
  studentDeletionBlockedMessage,
} from './student-deletion-message';

@Injectable()
export class StudentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly idGen: IdGeneratorService,
    private readonly mentoringHandover: MentoringHandoverService,
    @Optional() private readonly rbac?: RbacService,
    @Optional() private readonly paymentAlerts?: PaymentAlertsService,
    @Optional() private readonly mentoringWorkflow?: MentoringWorkflowService,
  ) {}

  /**
   * Serialises against a concurrent handover for the same lead and rejects Sales edits to a student
   * that has already been handed over to Mentoring.
   */
  private async lockLeadAndAssertEditable(tx: PrismaTxClient, leadId: string, studentId?: string | null) {
    await tx.$executeRaw`SELECT 1 FROM leads WHERE id = ${leadId} FOR UPDATE`;
    if (studentId) await this.mentoringHandover.assertStudentEditableBySales(tx, studentId);
  }

  private async checkLeadOwnership(leadId: string, userId: string, hasReadAll: boolean): Promise<'SALES' | 'DEMO_TEAM'> {
    const lead = await this.prisma.lead.findUnique({
      where: { id: leadId },
      select: { assignedToUserId: true },
    });
    if (!lead) throw new NotFoundException('Lead not found');

    if (!hasReadAll && lead.assignedToUserId !== userId) {
      // The Demo team works on the families whose demos it handles (lead.work.demo). What it may change is still
      // decided by the endpoint permission, and handed-over students stay locked (assertStudentEditableBySales).
      const permissions = this.rbac ? await this.rbac.getPermissionsForUser(userId) : new Set<string>();
      if (await demoTeamWorksOnLead(this.prisma, leadId, userId, permissions)) return 'DEMO_TEAM';
      throw new ForbiddenException('You do not have access to this lead');
    }
    return 'SALES';
  }

  async create(dto: CreateStudentDto, userId: string, hasReadAll: boolean) {
    await this.checkLeadOwnership(dto.leadId, userId, hasReadAll);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const businessId = await this.idGen.nextIdInTx(tx, 'STU');

      const student = await tx.student.create({
        data: {
          ...dto,
          businessId,
        },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'Student',
        entityId: student.id,
        action: 'CREATE',
        actorUserId: userId,
        newValue: student,
      });

      return student;
    });
  }

  /**
   * The Sales Head lets a second child of an enrolled family join without a demo, with a reason (owner decision
   * 2026-12-23). If the child already paid, they are enrolled straight away.
   */
  async skipDemo(id: string, reason: string, userId: string): Promise<{ enrolled: boolean }> {
    const why = reason.trim();
    if (!why) throw new BadRequestException('Say why no demo is needed.');
    const leadId = await this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const found = await tx.student.findUnique({ where: { id }, select: { leadId: true } });
      if (!found) throw new NotFoundException('Student not found');
      await this.lockLeadAndAssertEditable(tx, found.leadId, id);
      const student = await tx.student.findUniqueOrThrow({
        where: { id },
        select: { demoSkippedAt: true, demos: { where: { status: DemoStatus.COMPLETED }, take: 1, select: { id: true } } },
      });
      if (student.demoSkippedAt) throw new ConflictException('The demo was already skipped for this student.');
      if (student.demos.length > 0) throw new ConflictException('This student already completed a demo.');
      if (!(await isNewChildOfEnrolledFamily(tx, found.leadId, id))) {
        throw new BadRequestException('A demo can be skipped only for another child of a family that is already enrolled.');
      }
      await tx.student.update({ where: { id }, data: { demoSkippedAt: new Date(), demoSkippedById: userId, demoSkippedReason: why } });
      await this.audit.recordInTx(tx, { entityType: 'Student', entityId: id, action: 'DEMO_SKIPPED', actorUserId: userId, reason: why });
      return found.leadId;
    });
    await this.paymentAlerts?.demoSkipped(leadId, userId);
    return { enrolled: await this.mentoringHandover.isHandedOver(this.prisma, id) };
  }

  /** Enrols this child before any payment. Sales only: the lead's owner, or whoever sees every lead. */
  async enrolBeforePayment(id: string, userId: string, hasReadAll: boolean): Promise<{ enrolled: true }> {
    const student = await this.prisma.student.findUnique({ where: { id }, select: { leadId: true } });
    if (!student) throw new NotFoundException('Student not found');
    if ((await this.checkLeadOwnership(student.leadId, userId, hasReadAll)) !== 'SALES') {
      throw new ForbiddenException('Only Sales can enrol a student.');
    }
    await this.mentoringHandover.enrolBeforePayment(id, userId);
    return { enrolled: true };
  }

  async findAll() {
    return this.prisma.student.findMany();
  }

  async findOne(id: string, userId: string, hasReadAll: boolean) {
    const student = await this.prisma.student.findUnique({
      where: { id },
      include: { requirements: { include: { subject: true, grade: true, curriculum: true } } },
    });
    if (!student) throw new NotFoundException('Student not found');

    await this.checkLeadOwnership(student.leadId, userId, hasReadAll);
    return student;
  }

  async update(id: string, dto: UpdateStudentDto, userId: string, hasReadAll: boolean) {
    const student = await this.prisma.student.findUnique({ where: { id } });
    if (!student) throw new NotFoundException('Student not found');
    await this.checkLeadOwnership(student.leadId, userId, hasReadAll);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      await this.lockLeadAndAssertEditable(tx, student.leadId, id);

      const updated = await tx.student.update({
        where: { id },
        data: dto.teachingLanguage !== undefined ? { ...dto, teachingLanguage: dto.teachingLanguage.trim().replace(/\s+/g, ' ') } : dto,
      });

      await this.audit.recordInTx(tx, {
        entityType: 'Student',
        entityId: id,
        action: 'UPDATE',
        actorUserId: userId,
        oldValue: student,
        newValue: updated,
      });

      return updated;
    });
  }

  async createRequirement(studentId: string, dto: CreateRequirementDto, userId: string, hasReadAll: boolean) {
    const student = await this.prisma.student.findUnique({ where: { id: studentId } });
    if (!student) throw new NotFoundException('Student not found');
    const access = await this.checkLeadOwnership(student.leadId, userId, hasReadAll);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      await this.lockLeadAndAssertEditable(tx, student.leadId);
      // An enrolled student stays locked, but Sales may still add a subject the parent asks for (owner decision 2026-12-28).
      if (access === 'SALES' && this.mentoringWorkflow && (await this.mentoringHandover.isHandedOver(tx, studentId))) {
        const added = await this.mentoringWorkflow.addSubjectFromSales(tx, studentId, userId, dto);
        await this.audit.recordInTx(tx, { entityType: 'Requirement', entityId: added.id, action: 'CREATE', actorUserId: userId, newValue: added });
        return added;
      }
      await this.mentoringHandover.assertStudentEditableBySales(tx, studentId);
      await this.assertNewSubject(tx, studentId, dto.subjectId);

      const businessId = await this.idGen.nextIdInTx(tx, 'RQT');

      const requirement = await tx.requirement.create({
        data: {
          ...dto,
          studentId,
          businessId,
        },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'Requirement',
        entityId: requirement.id,
        action: 'CREATE',
        actorUserId: userId,
        newValue: requirement,
      });

      // A student added to an already-enrolled lead is handed over as soon as it has a requirement.
      await this.mentoringHandover.ensureHandoverIfEnrolledInTx(tx, student.leadId, userId);

      return requirement;
    });
  }

  /** A student has each subject once. One the Mentor removed can be added again. */
  private async assertNewSubject(tx: PrismaTxClient, studentId: string, subjectId: string) {
    const current = await tx.requirement.findMany({ where: { studentId, removedAt: null }, select: { subjectId: true } });
    if (current.some((r) => r.subjectId === subjectId)) throw new ConflictException('This student already has this subject.');
  }

  async updateRequirement(id: string, dto: UpdateRequirementDto, userId: string, hasReadAll: boolean) {
    const req = await this.prisma.requirement.findUnique({ where: { id }, include: { student: true } });
    if (!req) throw new NotFoundException('This subject could not be found. Refresh the page and try again.');
    await this.checkLeadOwnership(req.student.leadId, userId, hasReadAll);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      await this.lockLeadAndAssertEditable(tx, req.student.leadId, req.studentId);
      if (dto.subjectId && dto.subjectId !== req.subjectId) await this.assertNewSubject(tx, req.studentId, dto.subjectId);

      const updated = await tx.requirement.update({
        where: { id },
        data: dto,
      });

      await this.audit.recordInTx(tx, {
        entityType: 'Requirement',
        entityId: id,
        action: 'UPDATE',
        actorUserId: userId,
        oldValue: req,
        newValue: updated,
      });

      return updated;
    });
  }

  async deleteRequirement(id: string, userId: string, hasReadAll: boolean): Promise<void> {
    const req = await this.prisma.requirement.findUnique({ where: { id }, include: { student: true } });
    if (!req) throw new NotFoundException('This subject could not be found. Refresh the page and try again.');
    await this.checkLeadOwnership(req.student.leadId, userId, hasReadAll);

    await this.prisma.$transaction(async (tx: PrismaTxClient) => {
      // A handed-over student's subjects are Mentoring's now, as for every other edit here.
      await this.lockLeadAndAssertEditable(tx, req.student.leadId, req.studentId);
      const demoCount = await tx.demo.count({ where: { requirementId: id } });
      if (demoCount > 0) {
        throw new ConflictException(
          'This subject has ' + (demoCount === 1 ? 'a demo' : demoCount + ' demos') + ' booked, so it cannot be deleted.',
        );
      }
      try {
        await tx.requirement.delete({ where: { id } });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError
          && (error.code === 'P2003' || error.code === 'P2014')
        ) {
          throw new ConflictException('This subject is in use, so it cannot be deleted.');
        }
        throw error;
      }
      await this.audit.recordInTx(tx, {
        entityType: 'Requirement',
        entityId: id,
        action: 'DELETE',
        actorUserId: userId,
        oldValue: req,
      });
    });
  }

  async saveBundle(leadId: string, studentId: string | null, dto: any, userId: string, hasReadAll: boolean) {
    await this.checkLeadOwnership(leadId, userId, hasReadAll);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      await this.lockLeadAndAssertEditable(tx, leadId, studentId);

      let student;
      const { subjectIds, ...studentData } = dto;

      if (studentId) {
        const existing = await tx.student.findUnique({ where: { id: studentId } });
        if (!existing) throw new NotFoundException('Student not found');
        if (existing.leadId !== leadId) {
          throw new ForbiddenException('This student is in another family. Refresh the page and try again.');
        }
        student = await tx.student.update({ where: { id: studentId }, data: studentData });
      } else {
        const businessId = await this.idGen.nextIdInTx(tx, 'STU');
        student = await tx.student.create({ data: { ...studentData, leadId, businessId } });
      }

      if (Array.isArray(subjectIds)) {
        const curriculumId = studentData.curriculumId;
        const gradeId = studentData.gradeId;
        const existingReqs = await tx.requirement.findMany({ where: { studentId: student.id } });
        const existingSubjectIds = existingReqs.map((r: any) => r.subjectId);

        const subjectsToAdd = [...new Set<string>(subjectIds)].filter((id) => !existingSubjectIds.includes(id));
        const subjectsToRemove = existingSubjectIds.filter((id: string) => !subjectIds.includes(id));

        if (subjectsToRemove.length > 0) {
          await tx.requirement.deleteMany({
            where: { studentId: student.id, subjectId: { in: subjectsToRemove } }
          });
        }

        const subjectsToUpdate = existingSubjectIds.filter((id: string) => subjectIds.includes(id));
        if (subjectsToUpdate.length > 0) {
          await tx.requirement.updateMany({
            where: { studentId: student.id, subjectId: { in: subjectsToUpdate } },
            data: { curriculumId, gradeId }
          });
        }

        for (const subId of subjectsToAdd) {
          const reqBusinessId = await this.idGen.nextIdInTx(tx, 'RQT');
          await tx.requirement.create({
            data: {
               businessId: reqBusinessId,
               studentId: student.id,
               subjectId: subId,
               curriculumId,
               gradeId
            }
          });
        }
      }

      // A student added to an already-enrolled lead is handed over as soon as it has a requirement.
      await this.mentoringHandover.ensureHandoverIfEnrolledInTx(tx, leadId, userId);

      return tx.student.findUnique({
        where: { id: student.id },
        include: {
          requirements: {
            include: { subject: true, grade: true, curriculum: true },
          },
        },
      });
    });
  }

  async deleteStudent(id: string, reason: string, userId: string, hasReadAll: boolean): Promise<void> {
    const existing = await this.prisma.student.findUnique({
      where: { id },
      select: { id: true, leadId: true },
    });
    if (!existing) throw new NotFoundException('Student not found');
    await this.checkLeadOwnership(existing.leadId, userId, hasReadAll);

    await this.prisma.$transaction(async (tx: PrismaTxClient) => {
      // FOR UPDATE conflicts with the key-share lock taken by a child insert,
      // so a protected record cannot commit between the checks and the delete.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "students" WHERE "id" = ${id} FOR UPDATE
      `;
      if (locked.length === 0) throw new NotFoundException('Student not found');

      const student = await tx.student.findUnique({ where: { id } });
      if (!student) throw new NotFoundException('Student not found');

      const lead = await tx.lead.findUnique({
        where: { id: student.leadId },
        select: { assignedToUserId: true },
      });
      if (!lead) throw new NotFoundException('Lead not found');
      if (!hasReadAll && lead.assignedToUserId !== userId) {
        throw new ForbiddenException('You do not have access to this lead');
      }

      const blockers = await this.collectDeletionBlockers(tx, student.id, student.enrollmentState);
      if (blockers.length > 0) {
        throw this.studentInUse(blockers);
      }

      const requirementCount = await tx.requirement.count({ where: { studentId: student.id } });

      try {
        await tx.student.delete({ where: { id: student.id } });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError
          && (error.code === 'P2003' || error.code === 'P2014')
        ) {
          throw new ConflictException({
            code: 'STUDENT_IN_USE',
            message: studentDeletionBlockedMessage([]),
            blockers: [],
          });
        }
        throw error;
      }

      const displayName = [student.firstName, student.lastName].filter(Boolean).join(' ');
      const summary = {
        businessId: student.businessId,
        leadId: student.leadId,
        displayName,
        enrollmentState: student.enrollmentState,
        requirementCount,
      };

      await this.audit.recordInTx(tx, {
        entityType: 'Student',
        entityId: student.id,
        action: 'DELETE',
        actorUserId: userId,
        reason,
        oldValue: {
          id: student.id,
          ...summary,
        },
        newValue: summary,
        metadata: summary,
      });
    });
  }

  private async collectDeletionBlockers(
    tx: PrismaTxClient,
    studentId: string,
    enrollmentState: EnrollmentState,
  ): Promise<StudentDeletionBlocker[]> {
    const [demos, quotations, invoices, targetCredits, attendance] = await Promise.all([
      tx.demo.count({ where: { studentId } }),
      tx.quotation.count({ where: { studentId } }),
      tx.invoice.count({ where: { studentId } }),
      tx.targetCreditLedger.count({ where: { studentId } }),
      tx.studentAttendance.count({ where: { studentId } }),
    ]);

    const blockers: StudentDeletionBlocker[] = [];
    if (demos > 0) blockers.push('DEMO');
    if (quotations > 0) blockers.push('QUOTATION');
    if (invoices > 0) blockers.push('INVOICE');
    if (targetCredits > 0) blockers.push('TARGET_CREDIT');
    if (attendance > 0) blockers.push('ATTENDANCE');
    if (enrollmentState === EnrollmentState.ENROLLED) blockers.push('ENROLLED');
    if (enrollmentState === EnrollmentState.NOT_ENROLLING) blockers.push('NOT_ENROLLING');
    return blockers;
  }

  private studentInUse(blockers: StudentDeletionBlocker[]): ConflictException {
    return new ConflictException({
      code: 'STUDENT_IN_USE',
      message: studentDeletionBlockedMessage(blockers),
      blockers,
    });
  }
}
