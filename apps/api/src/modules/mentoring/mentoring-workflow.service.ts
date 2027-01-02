import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ChecklistItemState, MentoringStageStatus, Prisma } from '@prisma/client';

import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';
import { StudentDemoView, studentDemos } from '../demo/student-demos';

import { ChecklistSummary, canBeUnavailable, isMeaningfulReason, summarizeChecklist } from './checklist-groups';
import { LANGUAGE_KEY, TEACHING_LANGUAGE_KEY, withLegacyRows, withLegacyValues } from './handover-legacy';
import { salesFieldsOf } from './handover-sales-live';
import { wouldExceed } from './mentor-capacity';
import { MentoringAccessService, MentoringScope } from './mentoring-access.service';
import { MentoringAllocationService } from './mentoring-allocation.service';
import { MentoringCapacityService } from './mentoring-capacity.service';
import { MEETING_OPEN_STATUSES, SUBJECT_RUNNING_MESSAGE, assertMeetingStarted, assertSubjectsOpen, assertWorkable, loadLockedActivation, runningSubjectIds } from './mentoring-guards';
import {
  HANDOVER_FIELDS,
  HANDOVER_FIELD_LABELS,
  PROFILE_FIELD_KEYS,
  getHandoverField,
  isMeaningfulValue,
  stableJson,
  validateHandoverFieldValue,
} from './mentoring-handover-fields';
import { MentoringHistoryService } from './mentoring-history.service';
import { PLAN_STAGE as LEARNING_PLAN_STAGE, learningPlanProblems } from './mentoring-learning-plan.service';
import { ensureChecklistRows, ensureStageRows, openStage, unresolvedMandatoryItems } from './mentoring-stage.helpers';
import { MentoringTutorService } from './mentoring-tutor.service';
import { TIMETABLE_STAGE } from './class-eligibility';
import { LEGACY_STAGE1_ITEMS, TOTAL_STAGES, getChecklistDefinition, getStageDefinition, STAGES } from './mentoring.constants';
import { isSectionId, reconcileSectionVerifications, sectionStates, setSectionVerification as setSectionVerificationInTx } from './section-verification';
import { isFieldCollected, SUBJECT_ROW_FIELDS, subjectsWithoutRow } from './subject-rows';
import { DEFAULT_SESSION_MINUTES, FREQUENCIES, Frequency, Reference, ScheduleReferences, ScheduleValue, agreedHours, agreedHoursProblem, conflictMessage, findConflicts, isScheduleValue } from './subject-schedule';

export interface HoldInput {
  reason: string;
  pendingAction?: string;
  responsibleUserId: string;
  followUpAt: Date;
  dependency?: string;
}

export interface ChecklistUpdateInput {
  state?: ChecklistItemState;
  value?: unknown;
  note?: string | null;
  reason?: string | null;
  evidenceRef?: string | null;
}

export interface AddSubjectInput {
  subjectId?: unknown;
  monthlyHours?: unknown;
  hoursPeriod?: unknown;
  overCapacityReason?: unknown;
}

const PARENT_CONTACT_FIELDS = new Set(['parent.primaryPhone', 'parent.altPhone1', 'parent.altPhone2', 'parent.whatsappNumber']);

@Injectable()
export class MentoringWorkflowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: MentoringAccessService,
    private readonly history: MentoringHistoryService,
    private readonly tutors: MentoringTutorService,
  ) {}

  // ─── Shared helpers ────────────────────────────────────────────────────────

  private async loadLocked(tx: PrismaTxClient, activationId: string) {
    return loadLockedActivation(tx, activationId);
  }

  private stageOf(activation: { stages: Array<{ stageNumber: number; id: string; status: MentoringStageStatus }> }, n: number) {
    if (!getStageDefinition(n)) throw new BadRequestException('Unknown stage');
    const stage = activation.stages.find((s) => s.stageNumber === n);
    if (!stage) throw new ConflictException(`Stage ${n} has not been created yet`);
    return stage;
  }

  private assertMentor(activation: { currentMentorUserId: string | null }, userId: string) {
    MentoringAllocationService.assertAssignedMentor(activation, userId);
  }

  private assertMentorOrHead(activation: { currentMentorUserId: string | null }, scope: MentoringScope) {
    if (!scope.all && activation.currentMentorUserId !== scope.userId) {
      throw new ForbiddenException('Only the assigned Mentor or the Mentoring Head can do this');
    }
  }

  private assertWorkable(activation: { status: string }) {
    assertWorkable(activation);
  }

  /** Nothing is saved before the Mentor has started Stage 2 (see mentoring-guards.ts). */
  private assertMeetingStarted(activation: { stages: Array<{ stageNumber: number; status: MentoringStageStatus }> }) {
    assertMeetingStarted(activation);
  }

  /** Refuses a save or confirmation made against a value that someone else has since changed. */
  private assertNotStale(basedOn: unknown, current: unknown) {
    const norm = (v: unknown) => (isMeaningfulValue(v) ? stableJson(v) : 'null');
    if (norm(basedOn) !== norm(current)) {
      throw new ConflictException('This information was changed by someone else since you opened it. Load the latest value and try again.');
    }
  }

  /** The value the page shows for each handover field: the Mentoring value when there is one, otherwise the Sales value. */
  private async effectiveHandoverValues(tx: PrismaTxClient, handoverId: string): Promise<Map<string, unknown>> {
    await tx.enrollmentHandover.findUniqueOrThrow({ where: { id: handoverId }, select: { id: true } });
    const out = new Map<string, unknown>();
    const { transferred } = await salesFieldsOf(tx, handoverId);
    for (const entry of transferred) if (entry && typeof entry.field === 'string') out.set(entry.field, entry.value);
    const rows = await tx.enrollmentHandoverField.findMany({ where: { handoverId } });
    for (const row of withLegacyRows(rows)) out.set(row.fieldKey, row.value);
    return withLegacyValues(out);
  }

  /** Group and overall completion of a stage's checklist, calculated from the stored rows and exceptions. */
  private async summaryOf(tx: PrismaTxClient, stageId: string, stageNumber: number): Promise<ChecklistSummary> {
    const [rows, exceptions] = await Promise.all([
      tx.stageChecklistResponse.findMany({ where: { stageId } }),
      tx.workflowException.findMany({ where: { stageId }, select: { itemKey: true } }),
    ]);
    return summarizeChecklist(getChecklistDefinition(stageNumber), rows, new Set(exceptions.map((e) => e.itemKey)));
  }

  /**
   * Writes the history of one change to a requirement: the student, the meeting (this stage), the group, the requirement, the earlier and new
   * status and value, the reason and who did it. Then, if the change made a group or the whole checklist complete (or reopened it), says so in
   * a separate entry, so the history shows exactly why a group or the checklist became complete.
   */
  private async recordChecklistChange(
    tx: PrismaTxClient,
    p: {
      activation: { id: string; studentId: string };
      stageId: string;
      stageNumber: number;
      def: { key: string; label: string; group?: string; groupLabel?: string };
      userId: string;
      type: string;
      fromStatus?: string | null;
      toStatus?: string | null;
      reason?: string | null;
      before: ChecklistSummary;
      detail?: Record<string, unknown>;
    },
  ) {
    const after = await this.summaryOf(tx, p.stageId, p.stageNumber);
    await this.history.record(tx, {
      activationId: p.activation.id,
      stageId: p.stageId,
      type: p.type,
      actorUserId: p.userId,
      fromStatus: p.fromStatus ?? null,
      toStatus: p.toStatus ?? null,
      reason: p.reason ?? null,
      payload: {
        studentId: p.activation.studentId,
        meetingStageId: p.stageId,
        stageNumber: p.stageNumber,
        itemKey: p.def.key,
        itemLabel: p.def.label,
        group: p.def.group ?? null,
        groupLabel: p.def.groupLabel ?? null,
        ...(p.detail ?? {}),
      },
    });
    for (const g of after.groups) {
      const was = p.before.groups.find((x) => x.key === g.key);
      if (!was || was.complete === g.complete) continue;
      await this.history.record(tx, {
        activationId: p.activation.id,
        stageId: p.stageId,
        type: g.complete ? 'CHECKLIST_GROUP_COMPLETED' : 'CHECKLIST_GROUP_REOPENED',
        actorUserId: p.userId,
        reason: p.reason ?? null,
        payload: { studentId: p.activation.studentId, meetingStageId: p.stageId, stageNumber: p.stageNumber, group: g.key, groupLabel: g.label, completed: g.completed, unavailable: g.unavailable, excepted: g.excepted, total: g.total, triggeredByItem: p.def.key },
      });
    }
    if (p.before.complete !== after.complete) {
      await this.history.record(tx, {
        activationId: p.activation.id,
        stageId: p.stageId,
        type: after.complete ? 'CHECKLIST_COMPLETED' : 'CHECKLIST_REOPENED',
        actorUserId: p.userId,
        payload: { studentId: p.activation.studentId, meetingStageId: p.stageId, stageNumber: p.stageNumber, groupsComplete: after.groupsComplete, groupsTotal: after.groupsTotal, triggeredByItem: p.def.key },
      });
    }
    return after;
  }

  /** Moves a stage between IN_PROGRESS and PENDING_REVIEW depending on whether mandatory items are resolved. */
  private async reevaluateStage(tx: PrismaTxClient, stageId: string) {
    const stage = await tx.mentoringStage.findUniqueOrThrow({ where: { id: stageId } });
    if (stage.status !== 'IN_PROGRESS' && stage.status !== 'PENDING_REVIEW') return stage.status;
    const [rows, exceptions] = await Promise.all([
      tx.stageChecklistResponse.findMany({ where: { stageId } }),
      tx.workflowException.findMany({ where: { stageId }, select: { itemKey: true } }),
    ]);
    const unresolved = unresolvedMandatoryItems(getChecklistDefinition(stage.stageNumber), rows, new Set(exceptions.map((e) => e.itemKey)));
    const target: MentoringStageStatus = unresolved.length === 0 ? 'PENDING_REVIEW' : 'IN_PROGRESS';
    if (target !== stage.status) {
      await tx.mentoringStage.update({
        where: { id: stageId },
        data: { status: target, pendingReviewAt: target === 'PENDING_REVIEW' ? new Date() : null },
      });
    }
    return target;
  }

  // ─── Stage execution (assigned Mentor) ─────────────────────────────────────

  async startStage(activationId: string, stageNumber: number, userId: string) {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await this.loadLocked(tx, activationId);
      this.assertMentor(activation, userId);
      this.assertWorkable(activation);
      await ensureStageRows(tx, activationId);
      const fresh = await this.loadLocked(tx, activationId);
      const stage = this.stageOf(fresh, stageNumber);

      if (stage.status === 'IN_PROGRESS' || stage.status === 'PENDING_REVIEW') return { stageNumber, status: stage.status };
      if (stage.status !== 'NOT_STARTED') throw new ConflictException(`Stage ${stageNumber} cannot be started (${stage.status})`);
      for (let n = 1; n < stageNumber; n++) {
        if (this.stageOf(fresh, n).status !== 'COMPLETED') {
          throw new ConflictException(`Stage ${n} must be completed before stage ${stageNumber} can start`);
        }
      }

      await openStage(tx, activationId, stageNumber);
      await this.history.record(tx, {
        activationId,
        stageId: stage.id,
        type: 'STAGE_STARTED',
        actorUserId: userId,
        fromStatus: 'NOT_STARTED',
        toStatus: 'IN_PROGRESS',
        payload: { stageNumber },
      });
      return { stageNumber, status: 'IN_PROGRESS' as const };
    });
  }

  async updateChecklistItem(activationId: string, stageNumber: number, itemKey: string, input: ChecklistUpdateInput, userId: string) {
    const def = getChecklistDefinition(stageNumber).find((d) => d.key === itemKey);
    if (!def) throw new BadRequestException('Unknown checklist item for this stage');
    if (input.state && (input.state === 'UNAVAILABLE' || input.state === 'NOT_APPLICABLE')) {
      // The Meeting with Parents checklist (stage 2) asks for a reason that says something, and lets only requirements about information that can
      // be missing be marked unavailable. Every other requirement there needs an authorised exception. Other stages keep their earlier rule.
      const strict = stageNumber === 2;
      if (strict ? !isMeaningfulReason(input.reason) : !input.reason?.trim()) {
        throw new BadRequestException('A reason is required when an item is marked unavailable or not applicable. Say why in a few words.');
      }
      if (strict && !canBeUnavailable(def)) {
        throw new ConflictException('This requirement cannot be marked unavailable. Complete it, or ask the Mentoring Head to authorise an exception.');
      }
    }

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await this.loadLocked(tx, activationId);
      this.assertMentor(activation, userId);
      this.assertWorkable(activation);
      const stage = this.stageOf(activation, stageNumber);
      if (stage.status !== 'IN_PROGRESS' && stage.status !== 'PENDING_REVIEW') {
        throw new ConflictException(`Stage ${stageNumber} is not open for editing (${stage.status})`);
      }

      await ensureChecklistRows(tx, stage.id, stageNumber);
      const row = await tx.stageChecklistResponse.findUniqueOrThrow({ where: { stageId_itemKey: { stageId: stage.id, itemKey } } });

      const nextState = input.state ?? row.state;
      const checklistBefore = await this.summaryOf(tx, stage.id, stageNumber);

      // A requirement that depends on information cannot be completed while that information is missing. The Mentor
      // either collects it or marks the requirement unavailable with a reason. Having the value never completes it.
      if (input.state === 'VERIFIED' && row.state !== 'VERIFIED' && def.fields?.length) {
        const values = await this.effectiveHandoverValues(tx, activation.handoverId);
        const subjects = def.compulsory ? await this.currentSubjectNames(tx, activation.studentId) : [];
        const missing = def.fields.filter((key) => !isFieldCollected(key, values.get(key), subjects));
        if (missing.length > 0 && def.compulsory) throw new ConflictException(missing.map((key) => this.missingRowsMessage(key, values.get(key), subjects)).join(' '));
        if (missing.length > 0) {
          const names = missing.map((key) => HANDOVER_FIELD_LABELS[key] ?? key).join(', ');
          throw new ConflictException(`Collect this information first: ${names}. If the parent cannot provide it, mark this requirement unavailable and give the reason.`);
        }
      }

      const updated =await tx.stageChecklistResponse.update({
        where: { id: row.id },
        data: {
          state: nextState,
          ...(input.value !== undefined ? { value: input.value as Prisma.InputJsonValue } : {}),
          ...(input.note !== undefined ? { note: input.note } : {}),
          ...(input.reason !== undefined ? { reason: input.reason } : nextState === 'VERIFIED' || nextState === 'COLLECTED' ? { reason: null } : {}),
          ...(input.evidenceRef !== undefined ? { evidenceRef: input.evidenceRef } : {}),
          updatedByUserId: userId,
        },
      });

      await this.recordChecklistChange(tx, {
        activation,
        stageId: stage.id,
        stageNumber,
        def,
        userId,
        type: 'CHECKLIST_UPDATED',
        fromStatus: row.state,
        toStatus: updated.state,
        reason: updated.reason ?? null,
        before: checklistBefore,
        detail: {
          mandatory: row.mandatory,
          previousValue: row.value ?? null,
          newValue: updated.value ?? null,
          previousReason: row.reason ?? null,
          newReason: updated.reason ?? null,
          previousNote: row.note ?? null,
          newNote: updated.note ?? null,
          previousEvidenceRef: row.evidenceRef ?? null,
          newEvidenceRef: updated.evidenceRef ?? null,
        },
      });

      const stageStatus = await this.reevaluateStage(tx, stage.id);
      return { item: updated, stageStatus };
    });
  }

  /**
   * Fills in or corrects one admission-handover field. The value is stored beside the original Sales data
   * (enrollment_handover_fields); the Sales snapshot, the lead and the student record are never touched.
   * Only the assigned Mentor can do this, while the workflow is in progress. Every change is added to the
   * Mentoring history (and the audit log) with the previous and new value.
   */
  /**
   * `basedOn` is the value the Mentor was looking at (null for an empty field). When it is given and the stored value
   * has changed since, the save is refused instead of silently overwriting someone else's edit.
   */
  async updateHandoverField(activationId: string, fieldKey: string, rawValue: unknown, userId: string, basedOn?: unknown, perms?: ReadonlySet<string>) {
    const definition = getHandoverField(fieldKey);
    if (!definition) throw new BadRequestException('This information cannot be edited here');

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await this.loadLocked(tx, activationId);
      // The Mentoring Head may set the subject schedule (days and times) for any student; every other field stays with the assigned Mentor.
      if (perms && fieldKey === 'timetable.schedule') MentoringAllocationService.assertCanManageSubjects(activation, userId, perms);
      else if (perms && !perms.has('mentoring.stage.work')) throw new ForbiddenException('Only the Mentor assigned to this student can do this');
      else this.assertMentor(activation, userId);
      if (fieldKey === 'timetable.schedule') assertSubjectsOpen(activation);
      else {
        this.assertWorkable(activation);
        this.assertMeetingStarted(activation);
      }
      return this.saveHandoverField(tx, activation, definition, fieldKey, rawValue, userId, basedOn);
    });
  }

  /**
   * The assigned Mentor adds a subject the parent asked for after the Sales handover (in the meeting with the parents, or because Sales
   * collected none). It becomes a requirement of the student, so its hours count toward the Mentor's monthly capacity like every other
   * subject. The Mentor cannot approve going over the limit: that stays with the Mentoring Head, who raises the limit or moves a student.
   * Adding a subject returns a verified Subjects section to Not verified, and is recorded with who added it and when.
   */
  async addSubject(activationId: string, userId: string, dto: AddSubjectInput, perms?: ReadonlySet<string>) {
    const wanted = this.readSubjectInput(dto);
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await this.loadLocked(tx, activationId);
      MentoringAllocationService.assertCanManageSubjects(activation, userId, perms);
      assertSubjectsOpen(activation);
      const added = await this.addSubjectInTx(tx, activation, userId, wanted, { perms });
      return { requirementId: added.requirementId, subjectName: added.subjectName, monthlyHours: added.monthlyHours, sectionsReset: added.sectionsReset };
    });
  }

  /**
   * Sales adds a subject the parent asked for after the enrolment (owner decision 2026-12-28). The same rules as the Mentor's own
   * Add subject apply, the monthly limit included, and the Mentor is told to set its days, time and tutor. Sales does not wait for
   * the Meeting with Parents: the Mentor sees the subject when that stage starts. Runs in the caller's transaction.
   */
  async addSubjectFromSales(tx: PrismaTxClient, studentId: string, userId: string, dto: AddSubjectInput & { notes?: string; syllabus?: string; gradeId?: string; curriculumId?: string }) {
    const wanted = this.readSubjectInput(dto);
    const found = await tx.mentoringActivation.findUnique({ where: { studentId }, select: { id: true } });
    if (!found) throw new ConflictException('This student has no Mentoring record yet. Ask the Mentoring Head to check the handover.');
    const activation = await this.loadLocked(tx, found.id);
    if (activation.status === 'PENDING_FINAL_APPROVAL') throw new ConflictException('This student is waiting for final approval. Add the subject once they are Active.');
    // Just enrolled and without a Mentor yet: nothing to interrupt, and the Mentoring Head is told instead.
    if (activation.status !== 'ACTIVATED' && activation.status !== 'AWAITING_ALLOCATION') this.assertWorkable(activation);

    const result = await this.addSubjectInTx(tx, activation, userId, wanted, { fromSales: { notes: dto.notes, syllabus: dto.syllabus, gradeId: dto.gradeId, curriculumId: dto.curriculumId } });
    const student = await tx.student.findUnique({ where: { id: studentId }, select: { firstName: true, lastName: true } });
    const name = [student?.firstName, student?.lastName].filter(Boolean).join(' ').trim() || 'a student';
    await this.history.notify(tx, {
      recipientUserIds: activation.currentMentorUserId ? [activation.currentMentorUserId] : await this.history.headUserIds(tx),
      type: 'MENTORING_SUBJECT_ADDED',
      activationId: activation.id,
      message: `Sales added ${result.subjectName} for ${name}. Set its days, time and tutor.`,
      dedupeKey: `subject-added:${result.requirementId}`,
      excludeUserId: userId,
    });
    return result.requirement;
  }

  private readSubjectInput(dto: AddSubjectInput) {
    const subjectId = typeof dto.subjectId === 'string' ? dto.subjectId.trim() : '';
    const hours = typeof dto.monthlyHours === 'number' ? dto.monthlyHours : Number(dto.monthlyHours);
    if (!subjectId) throw new BadRequestException('Choose the subject to add.');
    if (!Number.isFinite(hours) || hours <= 0 || hours > 200) throw new BadRequestException('Enter the monthly hours for this subject, more than 0 and at most 200.');
    const monthlyHours = Math.round(hours * 100) / 100;
    // How the parent agreed the hours. The hours themselves are always sent as the four-week amount.
    const hoursPeriod = (dto.hoursPeriod ?? 'MONTHLY') as Frequency;
    if (!FREQUENCIES.includes(hoursPeriod)) throw new BadRequestException('Choose whether the hours are per week, per two weeks or per month.');
    return { subjectId, monthlyHours, hoursPeriod, overCapacityReason: dto.overCapacityReason };
  }

  private async addSubjectInTx(
    tx: PrismaTxClient,
    activation: { id: string; studentId: string; currentMentorUserId: string | null },
    userId: string,
    { subjectId, monthlyHours, hoursPeriod, overCapacityReason }: { subjectId: string; monthlyHours: number; hoursPeriod: Frequency; overCapacityReason?: unknown },
    { perms, fromSales }: { perms?: ReadonlySet<string>; fromSales?: { notes?: string; syllabus?: string; gradeId?: string; curriculumId?: string } },
  ) {
    const activationId = activation.id;
    const student = await tx.student.findUnique({ where: { id: activation.studentId }, select: { id: true, gradeId: true, curriculumId: true } });
    if (!student) throw new NotFoundException('Student not found');
    const subject = await tx.subject.findUnique({ where: { id: subjectId } });
    if (!subject) throw new BadRequestException('That subject is not in the subject list.');
    const existing = await tx.requirement.findMany({ where: { studentId: student.id, removedAt: null }, select: { subjectId: true, gradeId: true, curriculumId: true } });
    if (existing.some((r) => r.subjectId === subjectId)) throw new ConflictException(`${subject.name} is already one of this student's subjects.`);
    const gradeId = student.gradeId ?? existing[0]?.gradeId ?? fromSales?.gradeId;
    const curriculumId = student.curriculumId ?? existing[0]?.curriculumId ?? fromSales?.curriculumId;
    if (!gradeId || !curriculumId) throw new BadRequestException("Set the student's grade and curriculum before adding a subject.");

    // The same gate as an assignment: the added hours must fit the Mentor's monthly limit.
    if (activation.currentMentorUserId) {
      const cap = await new MentoringCapacityService(this.prisma).capacityOf(tx, activation.currentMentorUserId);
      if (wouldExceed(cap.limitHours, cap.allocatedHours, monthlyHours)) {
        // Only the Mentoring Head can approve going over the limit, with a reason that is stored and audited, like an over-capacity assignment.
        const reason = typeof overCapacityReason === 'string' ? overCapacityReason.trim() : '';
        if (reason && perms?.has('mentoring.exception.authorize')) {
          await tx.mentoringCapacityException.create({
            data: { mentorUserId: activation.currentMentorUserId, activationId, action: 'SUBJECT_ADDED', studentHours: monthlyHours, allocatedBefore: cap.allocatedHours, allocatedAfter: Math.round((cap.allocatedHours + monthlyHours) * 100) / 100, limitAtApproval: cap.limitHours, reason, approvedByUserId: userId },
          });
          await tx.auditEvent.create({
            data: { entityType: 'MentorCapacity', entityId: activation.currentMentorUserId, action: 'OVER_CAPACITY_APPROVED', actorUserId: userId, newValue: { activationId, action: 'SUBJECT_ADDED', studentHours: monthlyHours, allocatedBefore: cap.allocatedHours, limitHours: cap.limitHours, reason } },
          });
        } else
        throw new ConflictException({
          code: 'MENTOR_OVER_CAPACITY',
          message: fromSales
            ? `Adding ${monthlyHours} hours a month would put this student's Mentor over their monthly limit (${cap.allocatedHours} of ${cap.limitHours} hours used). Ask the Mentoring Head to add this subject or raise the limit.`
            : perms?.has('mentoring.exception.authorize')
            ? `Adding ${monthlyHours} hours would put this Mentor over their monthly limit (${cap.allocatedHours} of ${cap.limitHours} hours used). Enter a reason to approve it, or raise the limit first.`
            : `Adding ${monthlyHours} hours would put you over your monthly limit (${cap.allocatedHours} of ${cap.limitHours} hours used). Ask the Mentoring Head to raise your limit or approve it.`,
          allocatedHours: cap.allocatedHours,
          limitHours: cap.limitHours,
          monthlyHours,
        });
      }
    }

    const requirement = await tx.requirement.create({
      data: {
        businessId: `REQ-MA-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        studentId: student.id, subjectId, curriculumId, gradeId, monthlyHours, hoursPeriod,
        ...(fromSales?.notes ? { notes: fromSales.notes } : {}), ...(fromSales?.syllabus ? { syllabus: fromSales.syllabus } : {}),
      },
    });
    await this.history.record(tx, {
      activationId, type: 'MENTORING_SUBJECT_ADDED', actorUserId: userId,
      payload: { requirementId: requirement.id, subjectId, subjectName: subject.name, monthlyHours, hoursPeriod, ...(fromSales ? { source: 'SALES' } : {}) },
    });
    const reset = await reconcileSectionVerifications(tx, activationId, userId);
    return { requirement, requirementId: requirement.id, subjectName: subject.name, monthlyHours, sectionsReset: reset };
  }

  /**
   * The assigned Mentor (or the Mentoring Head) removes a subject the student no longer takes, from Sales or added later, with a reason.
   * The requirement is marked removed, not deleted, so its demos, quotations and history keep their subject. The subject leaves the
   * schedule, its tutor booking ends (kept in the history), its hours stop counting toward the Mentor's capacity, and a verified
   * Subjects section returns to Not verified.
   */
  async removeSubject(activationId: string, subjectId: string, userId: string, dto: { reason?: unknown }, perms?: ReadonlySet<string>) {
    const reason = typeof dto.reason === 'string' ? dto.reason.trim() : '';
    if (!reason) throw new BadRequestException('Say why this subject is being removed.');
    if (reason.length > 500) throw new BadRequestException('Keep the reason under 500 characters.');

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await this.loadLocked(tx, activationId);
      MentoringAllocationService.assertCanManageSubjects(activation, userId, perms);
      assertSubjectsOpen(activation);

      const requirement = await tx.requirement.findFirst({ where: { studentId: activation.studentId, subjectId, removedAt: null }, include: { subject: { select: { name: true } } } });
      if (!requirement) throw new NotFoundException('This subject is not one of the student\'s subjects.');
      if ((await runningSubjectIds(tx, activation)).has(subjectId)) throw new ConflictException(`${requirement.subject?.name ?? 'This subject'} ${SUBJECT_RUNNING_MESSAGE}`);
      await tx.requirement.update({ where: { id: requirement.id }, data: { removedAt: new Date(), removedByUserId: userId, removedReason: reason } });

      // The subject leaves the saved schedule. The rest of the schedule is unchanged, so it is written as it is, without re-validation.
      let schedule: ScheduleValue | null = null;
      if (activation.handoverId) {
        const row = await tx.enrollmentHandoverField.findUnique({ where: { handoverId_fieldKey: { handoverId: activation.handoverId, fieldKey: 'timetable.schedule' } } });
        if (row && isScheduleValue(row.value)) {
          schedule = row.value;
          if (schedule.subjects.some((s) => s.subjectId === subjectId)) {
            schedule = { ...schedule, subjects: schedule.subjects.filter((s) => s.subjectId !== subjectId) };
            await tx.enrollmentHandoverField.update({ where: { id: row.id }, data: { value: schedule as unknown as Prisma.InputJsonValue, updatedByUserId: userId } });
          }
        }
      }
      // A tutor booked for the subject is released: the subject is no longer in the schedule.
      await this.tutors.revalidateForSchedule(tx, activation, schedule, userId);

      await this.history.record(tx, {
        activationId, type: 'MENTORING_SUBJECT_REMOVED', actorUserId: userId, reason,
        payload: { requirementId: requirement.id, subjectId, subjectName: requirement.subject?.name ?? null, monthlyHours: requirement.monthlyHours?.toString() ?? null },
      });
      const reset = await reconcileSectionVerifications(tx, activationId, userId);
      return { requirementId: requirement.id, subjectName: requirement.subject?.name ?? '', sectionsReset: reset };
    });
  }

  /**
   * Saves one handover field inside the caller's transaction: validates it against its definition, keeps the Sales value beside the Mentoring
   * value, refuses a stale edit, records the old and new value in the history and ends a confirmation that covered the old value. Shared by the
   * workflow editor and the profile editor, so both follow the same rules.
   */
  private async saveHandoverField(
    tx: PrismaTxClient,
    activation: { id: string; studentId: string; handoverId: string; activatedAt?: Date | null },
    definition: NonNullable<ReturnType<typeof getHandoverField>>,
    fieldKey: string,
    rawValue: unknown,
    userId: string,
    basedOn: unknown,
    extra: Record<string, unknown> = {},
  ) {
    // The student has one class language: saving Preferred Teaching Language saves Preferred Language (see handover-legacy.ts).
    if (fieldKey === TEACHING_LANGUAGE_KEY) {
      fieldKey = LANGUAGE_KEY;
      definition = getHandoverField(LANGUAGE_KEY) ?? definition;
    }
    const activationId = activation.id;
    const handover = await tx.enrollmentHandover.findUniqueOrThrow({
      where: { id: activation.handoverId },
      select: { id: true },
    });
    const { transferred } = await salesFieldsOf(tx, handover.id);
    const salesEntry = transferred.find((f) => f.field === fieldKey);
    const existing = await tx.enrollmentHandoverField.findUnique({
      where: { handoverId_fieldKey: { handoverId: handover.id, fieldKey } },
    });

    // A teaching language saved on its own before the two were joined is the language shown while no Preferred Language row exists.
    const olderTeachingLanguage = fieldKey === LANGUAGE_KEY && !existing
      ? await tx.enrollmentHandoverField.findUnique({ where: { handoverId_fieldKey: { handoverId: handover.id, fieldKey: TEACHING_LANGUAGE_KEY } } })
      : null;
    const previous = existing ? existing.value : isMeaningfulValue(olderTeachingLanguage?.value) ? olderTeachingLanguage!.value : salesEntry?.value ?? null;

    const referenceOptions = definition.optionsFrom ? await this.referenceOptions(tx) : undefined;
    // A subject schedule is checked against the live subject and level lists. A subject or level the plan already uses
    // stays selectable even if it was switched off since, so an existing plan can still be saved.
    const scheduleReferences = definition.type === 'SCHEDULE' ? await this.scheduleReferences(tx, previous) : undefined;
    const value = validateHandoverFieldValue(definition, rawValue, { today: new Date(), referenceOptions, scheduleReferences });

    if (basedOn !== undefined) this.assertNotStale(basedOn, previous);
    if (previous !== null && stableJson(previous) === stableJson(value)) {
      return { fieldKey, value, changed: false as const };
    }
    if (definition.type === 'SCHEDULE') {
      await this.assertRunningSubjectsKept(tx, activation, previous, value as ScheduleValue);
      const owner = await tx.mentoringActivation.findUniqueOrThrow({ where: { id: activationId }, select: { studentId: true } });
      await this.assertWithinAgreedHours(tx, owner.studentId, previous, value as ScheduleValue);
      this.assertNoClash(previous, value as ScheduleValue);
    }

    const origin = existing ? existing.origin : salesEntry ? ('MENTORING_UPDATED' as const) : ('MENTOR_COLLECTED' as const);
    const saved = existing
      ? await tx.enrollmentHandoverField.update({
          where: { id: existing.id },
          data: { value: value as Prisma.InputJsonValue, updatedByUserId: userId },
        })
      : await tx.enrollmentHandoverField.create({
          data: {
            handoverId: handover.id,
            fieldKey,
            value: value as Prisma.InputJsonValue,
            origin,
            ...(salesEntry ? { salesValue: salesEntry.value as Prisma.InputJsonValue } : {}),
            createdByUserId: userId,
            updatedByUserId: userId,
          },
        });

    // A section verification covers the information it was given for. Edits return the affected section, and only that one, to Not Verified.
    const sectionsInvalidated = await reconcileSectionVerifications(tx, activationId, userId);

    await this.history.record(tx, {
      activationId,
      type: 'HANDOVER_FIELD_UPDATED',
      actorUserId: userId,
      payload: { fieldKey, origin, previous, next: value, salesValue: existing ? existing.salesValue : salesEntry?.value ?? null, sectionsInvalidated, ...extra },
    });
    // A changed schedule may no longer suit the tutors already chosen for its subjects: check each one, and flag any
    // that no longer fit for review instead of leaving a stale assignment in place.
    if (fieldKey === 'timetable.schedule') {
      await this.tutors.revalidateForSchedule(tx, activation, isScheduleValue(value) ? value : null, userId);
    }
    return { fieldKey, value: saved.value, origin: saved.origin, changed: true as const };
  }

  /**
   * Edits the student and parent profile of an ACTIVATED student. The assigned Mentor may edit every student and parent field the admission
   * handover holds. Each value is stored beside the Sales value exactly as in the workflow (the Sales snapshot, the Student and the Lead are never
   * written), every change is recorded with the old and new value, and the whole edit is one transaction. It cannot change the activation status,
   * a stage, the Mentor, a schedule, a tutor, an exam, a learning plan or a class. A confirmation that covered an old value ends, as it does everywhere.
   */
  async updateStudentProfile(
    activationId: string,
    input: { changes?: unknown; basedOn?: unknown; reason?: unknown },
    userId: string,
  ) {
    const changes = input.changes;
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw new BadRequestException('Send the fields to change');
    const entries = Object.entries(changes as Record<string, unknown>);
    if (entries.length === 0) throw new BadRequestException('Change at least one field');
    if (entries.length > PROFILE_FIELD_KEYS.length) throw new BadRequestException('Too many fields');
    for (const [key] of entries) {
      if (!PROFILE_FIELD_KEYS.includes(key)) throw new BadRequestException(`"${key}" cannot be edited in the profile`);
    }
    const basedOn = input.basedOn && typeof input.basedOn === 'object' && !Array.isArray(input.basedOn) ? (input.basedOn as Record<string, unknown>) : {};
    for (const key of Object.keys(basedOn)) if (!PROFILE_FIELD_KEYS.includes(key)) throw new BadRequestException(`"${key}" cannot be edited in the profile`);
    if (input.reason !== undefined && input.reason !== null && typeof input.reason !== 'string') throw new BadRequestException('The reason must be text');
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    if (reason.length > 500) throw new BadRequestException('The reason must be 500 characters or fewer');

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await this.loadLocked(tx, activationId);
      this.assertMentor(activation, userId);
      if (activation.status !== 'ACTIVATED') throw new ConflictException('The profile is edited here after activation. Until then, use the activation workflow.');
      // Every value is checked before the first is written, so one bad value never leaves the profile half changed.
      const reference = await this.referenceOptions(tx);
      for (const [fieldKey, raw] of entries) {
        const definition = getHandoverField(fieldKey);
        if (!definition) throw new BadRequestException(`"${fieldKey}" cannot be edited in the profile`);
        validateHandoverFieldValue(definition, raw, { today: new Date(), referenceOptions: reference });
      }
      const results: Array<{ fieldKey: string; changed: boolean }> = [];
      for (const [fieldKey, raw] of entries) {
        const definition = getHandoverField(fieldKey);
        if (!definition) throw new BadRequestException(`"${fieldKey}" cannot be edited in the profile`);
        const r = await this.saveHandoverField(tx, activation, definition, fieldKey, raw, userId, fieldKey in basedOn ? basedOn[fieldKey] : undefined, {
          source: 'ACTIVATED_PROFILE_EDIT', actorRole: 'ASSIGNED_MENTOR', ...(reason ? { remarks: reason } : {}),
        });
        results.push({ fieldKey, changed: r.changed });
      }
      return { changed: results.filter((r) => r.changed).map((r) => r.fieldKey), unchanged: results.filter((r) => !r.changed).map((r) => r.fieldKey) };
    });
  }

  /**
   * Verifies one of the four activation sections (or withdraws the verification). One action per section: the individual fields stay
   * viewable and editable but carry no ticks of their own. The change is audited (activation, section, status, user, time), and editing
   * information inside a verified section later returns that section, and only that section, to Not Verified.
   */
  async setSectionVerification(activationId: string, sectionId: string, input: { verified: boolean }, userId: string) {
    if (!isSectionId(sectionId)) throw new BadRequestException('Unknown verification section');
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await this.loadLocked(tx, activationId);
      this.assertMentor(activation, userId);
      this.assertWorkable(activation);
      this.assertMeetingStarted(activation);
      if (sectionId === 'MARKS_EXAMINATIONS' && input.verified) await this.assertMarksAndExamsComplete(tx, activation);
      if (input.verified && sectionId === 'SUBJECTS_TUTORS_TIMETABLE') this.assertMeetLink(activation);
      return setSectionVerificationInTx(tx, activation, sectionId, input.verified, userId);
    });
  }

  private async currentSubjectNames(tx: PrismaTxClient, studentId: string): Promise<string[]> {
    const rows = await tx.requirement.findMany({ where: { studentId, removedAt: null }, include: { subject: true } });
    return rows.map((r) => r.subject?.name ?? '').filter((name) => name.trim());
  }

  private missingRowsMessage(fieldKey: string, value: unknown, subjects: readonly string[]): string {
    const names = subjectsWithoutRow(fieldKey, value, subjects);
    return `${HANDOVER_FIELD_LABELS[fieldKey] ?? fieldKey} is required${names.length > 0 ? ` for ${names.join(', ')}` : ''}.`;
  }

  /** Marks and examination details are compulsory for every subject, unless the Mentoring Head authorised an exception for that requirement. */
  private async assertMarksAndExamsComplete(tx: PrismaTxClient, activation: { studentId: string; handoverId: string; stages: Parameters<MentoringWorkflowService['stageOf']>[0]['stages'] }) {
    const [values, subjects, exceptions] = await Promise.all([
      this.effectiveHandoverValues(tx, activation.handoverId),
      this.currentSubjectNames(tx, activation.studentId),
      tx.workflowException.findMany({ where: { stageId: this.stageOf(activation, 2).id }, select: { itemKey: true } }),
    ]);
    const excused = new Set(getChecklistDefinition(2).filter((d) => exceptions.some((e) => e.itemKey === d.key)).flatMap((d) => d.fields ?? []));
    const missing = SUBJECT_ROW_FIELDS.filter((key) => !excused.has(key) && !isFieldCollected(key, values.get(key), subjects));
    if (missing.length > 0) throw new ConflictException(missing.map((key) => this.missingRowsMessage(key, values.get(key), subjects)).join(' '));
  }

  /**
   * A subject's schedule may not hold more class time than the hours agreed with the parent (a month counted as four
   * weeks). Only subjects whose schedule changed in this save are checked, so an older plan that is over
   * stays as it is until that subject is next edited.
   */
  private async assertWithinAgreedHours(tx: PrismaTxClient, studentId: string, previous: unknown, value: ScheduleValue) {
    const before = new Map((isScheduleValue(previous) ? previous.subjects : []).map((s) => [s.subjectId, stableJson(s)]));
    const changed = value.subjects.filter((s) => before.get(s.subjectId) !== stableJson(s));
    if (changed.length === 0) return;
    const requirements = await tx.requirement.findMany({ where: { studentId, removedAt: null, subjectId: { in: changed.map((s) => s.subjectId) } }, select: { subjectId: true, monthlyHours: true, hoursPeriod: true } });
    for (const s of changed) {
      const problem = agreedHoursProblem(s, agreedHours(requirements.filter((r) => r.subjectId === s.subjectId)));
      if (problem) throw new BadRequestException(problem);
    }
  }

  /** A student cannot be in two classes at once. Only subjects changed in this save are checked, so an older overlap does not block other edits. */
  private assertNoClash(previous: unknown, value: ScheduleValue) {
    const before = new Map((isScheduleValue(previous) ? previous.subjects : []).map((s) => [s.subjectId, stableJson(s)]));
    for (const s of value.subjects) {
      if (before.get(s.subjectId) === stableJson(s)) continue;
      for (const other of value.subjects) {
        if (other.subjectId === s.subjectId) continue;
        const clash = findConflicts([s, other])[0];
        if (clash) throw new BadRequestException(`${conflictMessage(clash)}. Change one of these times.`);
      }
    }
  }

  /** An activated student's subjects whose classes have started stay in the schedule and keep their start date. Their days and times can change, from tomorrow. */
  private async assertRunningSubjectsKept(tx: PrismaTxClient, activation: { id: string; activatedAt?: Date | null }, previous: unknown, value: ScheduleValue) {
    const running = await runningSubjectIds(tx, activation);
    for (const before of isScheduleValue(previous) ? previous.subjects : []) {
      if (!running.has(before.subjectId)) continue;
      const after = value.subjects.find((s) => s.subjectId === before.subjectId);
      if (!after) throw new ConflictException(`${before.subjectName} ${SUBJECT_RUNNING_MESSAGE}`);
      if ((after.startDate ?? null) !== (before.startDate ?? null)) throw new ConflictException(`${before.subjectName} has classes that already started, so its start date stays. New days and times begin tomorrow.`);
    }
  }

  /** The active subjects and levels (grades) a subject schedule can use, plus any the stored plan already refers to. */
  private async scheduleReferences(tx: PrismaTxClient, stored?: unknown): Promise<ScheduleReferences> {
    const keepSubjects = new Set<string>();
    const keepGrades = new Set<string>();
    if (isScheduleValue(stored)) {
      for (const s of stored.subjects) {
        if (s && typeof s === 'object') {
          if (typeof s.subjectId === 'string') keepSubjects.add(s.subjectId);
          if (typeof s.gradeId === 'string') keepGrades.add(s.gradeId);
        }
      }
    }
    const [subjects, grades] = await Promise.all([
      tx.subject.findMany({ select: { id: true, name: true, isActive: true }, orderBy: { name: 'asc' } }),
      tx.grade.findMany({ select: { id: true, name: true, isActive: true }, orderBy: { sortOrder: 'asc' } }),
    ]);
    const usable = (rows: Array<{ id: string; name: string; isActive?: boolean }>, keep: Set<string>): Reference[] =>
      rows.filter((r) => r.isActive !== false || keep.has(r.id)).map((r) => ({ id: r.id, name: r.name }));
    return { subjects: usable(subjects, keepSubjects), grades: usable(grades, keepGrades) };
  }

  private async referenceOptions(tx: PrismaTxClient) {
    const [grades, curricula] = await Promise.all([
      tx.grade.findMany({ select: { name: true }, orderBy: { name: 'asc' } }),
      tx.curriculum.findMany({ select: { name: true }, orderBy: { name: 'asc' } }),
    ]);
    return { GRADES: grades.map((g) => g.name), CURRICULA: curricula.map((c) => c.name) };
  }

  /** Classes need the student's Google Meet link, so the subjects and the stages after the handover cannot be finished without it. */
  private assertMeetLink(activation: { meetLink?: string | null }) {
    if (!activation.meetLink) throw new ConflictException('Add the student\'s Google Meet link first. It is under Subjects, Tutors & Timetable.');
  }

  async verifyStage(activationId: string, stageNumber: number, userId: string) {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await this.loadLocked(tx, activationId);
      this.assertMentor(activation, userId);
      this.assertWorkable(activation);
      const stage = this.stageOf(activation, stageNumber);
      if (stage.status !== 'IN_PROGRESS' && stage.status !== 'PENDING_REVIEW') {
        throw new ConflictException(`Stage ${stageNumber} cannot be verified (${stage.status})`);
      }
      for (let n = 1; n < stageNumber; n++) {
        if (this.stageOf(activation, n).status !== 'COMPLETED') {
          throw new ConflictException(`Stage ${n} must be completed first`);
        }
      }

      const [rows, exceptions, submittedTasks] = await Promise.all([
        tx.stageChecklistResponse.findMany({ where: { stageId: stage.id } }),
        tx.workflowException.findMany({ where: { stageId: stage.id }, select: { itemKey: true } }),
        tx.mentoringTask.count({ where: { stageId: stage.id, status: 'SUBMITTED' } }),
      ]);
      const unresolved = unresolvedMandatoryItems(getChecklistDefinition(stageNumber), rows, new Set(exceptions.map((e) => e.itemKey)));
      if (unresolved.length > 0) {
        throw new ConflictException({ message: 'Mandatory checklist items are not resolved', unresolved });
      }
      if (submittedTasks > 0) {
        throw new ConflictException('Counselor tasks for this stage are waiting for your verification');
      }
      // Stage 1 is the handover, before the Mentor has met the family. Every later stage needs the link, so nobody becomes Active without one.
      if (stageNumber > 1) this.assertMeetLink(activation);
      // The ticks are the Mentor's word. The timetable itself is checked too, here and again before the student becomes Active.
      if (stageNumber === LEARNING_PLAN_STAGE || stageNumber === TOTAL_STAGES) {
        const problems = await learningPlanProblems(tx, activation);
        if (problems.length > 0) throw new ConflictException(`The learning plan is not ready. ${problems.join(' ')}`);
      }
      if (stageNumber === TIMETABLE_STAGE || stageNumber === TOTAL_STAGES) {
        const problems = await this.tutors.timetableProblems(tx, activation);
        if (problems.length > 0) throw new ConflictException(`The timetable is not ready. ${problems.join(' ')}`);
      }

      await tx.mentoringStage.update({
        where: { id: stage.id },
        data: { status: 'COMPLETED', completedAt: new Date(), verifiedByUserId: userId },
      });
      await this.history.record(tx, {
        activationId,
        stageId: stage.id,
        type: 'STAGE_VERIFIED',
        actorUserId: userId,
        fromStatus: stage.status,
        toStatus: 'COMPLETED',
        payload: { stageNumber },
      });

      const stages = await tx.mentoringStage.findMany({ where: { activationId } });
      const allDone = STAGES.every((def) => stages.find((s) => s.stageNumber === def.number)?.status === 'COMPLETED');
      if (!allDone) {
        const next = STAGES.find((def) => stages.find((s) => s.stageNumber === def.number)?.status !== 'COMPLETED');
        await tx.mentoringActivation.update({ where: { id: activationId }, data: { currentStage: next?.number ?? stageNumber } });
        return { stageNumber, activationStatus: activation.status, allStagesCompleted: false };
      }

      // Completing the final stage is the verification: the student is activated here, with no separate approval step.
      await tx.mentoringActivation.update({
        where: { id: activationId },
        data: { status: 'ACTIVATED', activatedAt: new Date(), currentStage: TOTAL_STAGES },
      });
      await this.history.record(tx, {
        activationId,
        stageId: stage.id,
        type: 'ACTIVATED',
        actorUserId: userId,
        fromStatus: activation.status,
        toStatus: 'ACTIVATED',
        payload: { stageNumber },
      });
      await this.history.notify(tx, {
        recipientUserIds: [activation.currentMentorUserId, ...(await this.history.headUserIds(tx))].filter((id): id is string => Boolean(id)),
        type: 'MENTORING_ACTIVATED',
        activationId,
        message: 'All seven stages are complete. The student is now active.',
        dedupeKey: `ACTIVATED:${activationId}`,
      });
      return { stageNumber, activationStatus: 'ACTIVATED' as const, allStagesCompleted: true };
    });
  }

  // ─── Pause, block and resume (whole student workflow) ──────────────────────

  private async holdInternal(activationId: string, kind: 'HOLD' | 'BLOCK', input: HoldInput, scope: MentoringScope) {
    if (!input.reason?.trim()) throw new BadRequestException('A reason is required');
    if (kind === 'HOLD' && !input.pendingAction?.trim()) throw new BadRequestException('The pending action is required');
    if (kind === 'BLOCK' && !input.dependency?.trim()) throw new BadRequestException('The missing dependency is required');
    if (!input.responsibleUserId) throw new BadRequestException('A responsible person is required');
    if (!(input.followUpAt instanceof Date) || Number.isNaN(input.followUpAt.getTime())) {
      throw new BadRequestException('A follow-up date is required');
    }

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await this.loadLocked(tx, activationId);
      this.assertMentorOrHead(activation, scope);
      if (activation.status !== 'ACTIVATION_IN_PROGRESS') {
        throw new ConflictException(`Only a workflow that is in progress can be ${kind === 'HOLD' ? 'paused' : 'blocked'} (${activation.status})`);
      }
      const responsible = await tx.user.count({ where: { id: input.responsibleUserId } });
      if (!responsible) throw new BadRequestException('The responsible person does not exist');

      const stage = activation.stages.find((s) => s.stageNumber === activation.currentStage);
      const holdsStage = stage && (stage.status === 'IN_PROGRESS' || stage.status === 'PENDING_REVIEW');
      const stageTarget: MentoringStageStatus = kind === 'HOLD' ? 'ON_HOLD' : 'BLOCKED';

      const hold = await tx.workflowHold.create({
        data: {
          activationId,
          stageId: stage?.id ?? null,
          kind,
          reason: input.reason.trim(),
          pendingAction: input.pendingAction?.trim() ?? null,
          dependency: input.dependency?.trim() ?? null,
          responsibleUserId: input.responsibleUserId,
          followUpAt: input.followUpAt,
          previousActivationStatus: activation.status,
          previousStageStatus: holdsStage ? stage.status : null,
          createdByUserId: scope.userId,
        },
      });

      // Only statuses change. Checklist rows, drafts, tasks, comments and history are left untouched.
      await tx.mentoringActivation.update({
        where: { id: activationId },
        data: { status: kind === 'HOLD' ? 'ACTIVATION_ON_HOLD' : 'ACTIVATION_BLOCKED' },
      });
      if (holdsStage) await tx.mentoringStage.update({ where: { id: stage.id }, data: { status: stageTarget } });

      await this.history.record(tx, {
        activationId,
        stageId: stage?.id ?? null,
        type: kind === 'HOLD' ? 'WORKFLOW_PAUSED' : 'WORKFLOW_BLOCKED',
        actorUserId: scope.userId,
        fromStatus: activation.status,
        toStatus: kind === 'HOLD' ? 'ACTIVATION_ON_HOLD' : 'ACTIVATION_BLOCKED',
        reason: input.reason,
        payload: {
          holdId: hold.id,
          stageNumber: activation.currentStage,
          pendingAction: input.pendingAction ?? null,
          dependency: input.dependency ?? null,
          responsibleUserId: input.responsibleUserId,
          followUpAt: input.followUpAt.toISOString(),
        },
      });
      await this.history.notify(tx, {
        recipientUserIds: [activation.currentMentorUserId, input.responsibleUserId, ...(await this.history.headUserIds(tx))],
        type: kind === 'HOLD' ? 'MENTORING_PAUSED' : 'MENTORING_BLOCKED',
        activationId,
        message: kind === 'HOLD' ? 'A student activation workflow was paused.' : 'A student activation workflow is blocked.',
        dedupeKey: `${kind}:${hold.id}`,
        excludeUserId: scope.userId,
      });
      return { holdId: hold.id, stageNumber: activation.currentStage };
    });
  }

  pause(activationId: string, input: HoldInput, scope: MentoringScope) {
    return this.holdInternal(activationId, 'HOLD', input, scope);
  }

  block(activationId: string, input: HoldInput, scope: MentoringScope) {
    return this.holdInternal(activationId, 'BLOCK', input, scope);
  }

  /** Restores the exact saved activation and stage statuses. Nothing is re-created or reset. */
  async resume(activationId: string, resolution: string | undefined, scope: MentoringScope) {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await this.loadLocked(tx, activationId);
      this.assertMentorOrHead(activation, scope);
      if (activation.status !== 'ACTIVATION_ON_HOLD' && activation.status !== 'ACTIVATION_BLOCKED') {
        throw new ConflictException('This workflow is not on hold');
      }
      const hold = await tx.workflowHold.findFirst({ where: { activationId, resolvedAt: null, kind: { in: ['HOLD', 'BLOCK'] } }, orderBy: { createdAt: 'desc' } });
      if (!hold) throw new ConflictException('No open pause or blocker found');

      await tx.workflowHold.update({
        where: { id: hold.id },
        data: { resolvedAt: new Date(), resolvedByUserId: scope.userId, resolution: resolution?.trim() || null },
      });
      await tx.mentoringActivation.update({ where: { id: activationId }, data: { status: hold.previousActivationStatus } });

      let stageNumber = activation.currentStage;
      if (hold.stageId) {
        const stage = activation.stages.find((s) => s.id === hold.stageId);
        if (stage) {
          stageNumber = stage.stageNumber;
          if (hold.previousStageStatus && (stage.status === 'ON_HOLD' || stage.status === 'BLOCKED')) {
            await tx.mentoringStage.update({ where: { id: stage.id }, data: { status: hold.previousStageStatus } });
          }
        }
      }
      await this.history.record(tx, {
        activationId,
        stageId: hold.stageId,
        type: 'WORKFLOW_RESUMED',
        actorUserId: scope.userId,
        fromStatus: activation.status,
        toStatus: hold.previousActivationStatus,
        reason: resolution ?? null,
        payload: { holdId: hold.id, stageNumber, kind: hold.kind },
      });
      await this.history.notify(tx, {
        recipientUserIds: [activation.currentMentorUserId, hold.responsibleUserId, ...(await this.history.headUserIds(tx))],
        type: 'MENTORING_RESUMED',
        activationId,
        message: 'A student activation workflow was resumed.',
        dedupeKey: `RESUMED:${hold.id}`,
        excludeUserId: scope.userId,
      });
      return { activationId, stageNumber, status: hold.previousActivationStatus };
    });
  }

  // ─── Head: exceptions, final approval, cancellation ───────────────────────

  async authorizeException(activationId: string, stageNumber: number, itemKey: string, reason: string, userId: string) {
    if (stageNumber === 2 ? !isMeaningfulReason(reason) : !reason?.trim()) throw new BadRequestException('A reason is required for an exception. Say why in a few words.');
    const def = getChecklistDefinition(stageNumber).find((d) => d.key === itemKey);
    if (!def) throw new BadRequestException('Unknown checklist item for this stage');
    if (!def.mandatory) throw new BadRequestException('Only mandatory items need an exception');

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await this.loadLocked(tx, activationId);
      if (activation.status === 'ACTIVATED' || activation.status === 'CANCELLED') {
        throw new ConflictException('This activation is closed');
      }
      const stage = this.stageOf(activation, stageNumber);
      const checklistBefore = await this.summaryOf(tx, stage.id, stageNumber);
      const exception = await tx.workflowException.upsert({
        where: { stageId_itemKey: { stageId: stage.id, itemKey } },
        create: { stageId: stage.id, itemKey, reason: reason.trim(), authorizedByUserId: userId },
        update: { reason: reason.trim(), authorizedByUserId: userId },
      });
      await this.recordChecklistChange(tx, {
        activation,
        stageId: stage.id,
        stageNumber,
        def,
        userId,
        type: 'EXCEPTION_AUTHORIZED',
        reason,
        before: checklistBefore,
        detail: { exceptionId: exception.id },
      });
      await this.history.notify(tx, {
        recipientUserIds: [activation.currentMentorUserId],
        type: 'MENTORING_EXCEPTION',
        activationId,
        message: `An exception was authorised for "${def.label}".`,
        dedupeKey: `EXCEPTION:${exception.id}:${exception.createdAt.getTime()}`,
        excludeUserId: userId,
      });
      await this.reevaluateStage(tx, stage.id);
      return exception;
    });
  }

  async decideApproval(
    activationId: string,
    dto: { decision: 'APPROVED' | 'RETURNED'; comment?: string; returnToStage?: number },
    userId: string,
  ) {
    if (dto.decision === 'RETURNED') {
      if (!dto.comment?.trim()) throw new BadRequestException('A comment is required when returning an activation');
      if (!dto.returnToStage || !getStageDefinition(dto.returnToStage)) throw new BadRequestException('Choose the stage to return to');
    }

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await this.loadLocked(tx, activationId);
      if (activation.status !== 'PENDING_FINAL_APPROVAL') throw new ConflictException('This activation is not waiting for approval');
      const approval = await tx.finalApproval.findFirst({ where: { activationId, decision: 'PENDING' }, orderBy: { submittedAt: 'desc' } });
      if (!approval) throw new ConflictException('No pending approval found');

      // Four-eyes rule: the assigned Mentor and whoever submitted the activation can never approve it.
      if (userId === activation.currentMentorUserId || userId === approval.submittedByUserId) {
        throw new ForbiddenException('The Mentor who worked on this student cannot approve its activation');
      }

      await tx.finalApproval.update({
        where: { id: approval.id },
        data: { decision: dto.decision, decidedByUserId: userId, decidedAt: new Date(), comment: dto.comment?.trim() || null, returnToStage: dto.returnToStage ?? null },
      });

      if (dto.decision === 'APPROVED') {
        await tx.mentoringActivation.update({ where: { id: activationId }, data: { status: 'ACTIVATED', activatedAt: new Date() } });
      } else {
        const stage = this.stageOf(activation, dto.returnToStage!);
        await tx.mentoringStage.update({
          where: { id: stage.id },
          data: { status: 'IN_PROGRESS', completedAt: null, pendingReviewAt: null, verifiedByUserId: null },
        });
        await tx.mentoringActivation.update({
          where: { id: activationId },
          data: { status: 'ACTIVATION_IN_PROGRESS', currentStage: dto.returnToStage!, submittedForApprovalAt: null },
        });
      }

      await this.history.record(tx, {
        activationId,
        type: dto.decision === 'APPROVED' ? 'APPROVAL_APPROVED' : 'APPROVAL_RETURNED',
        actorUserId: userId,
        fromStatus: 'PENDING_FINAL_APPROVAL',
        toStatus: dto.decision === 'APPROVED' ? 'ACTIVATED' : 'ACTIVATION_IN_PROGRESS',
        reason: dto.comment ?? null,
        payload: { approvalId: approval.id, returnToStage: dto.returnToStage ?? null },
      });
      await this.history.notify(tx, {
        recipientUserIds: [activation.currentMentorUserId, approval.submittedByUserId],
        type: dto.decision === 'APPROVED' ? 'MENTORING_ACTIVATED' : 'MENTORING_RETURNED',
        activationId,
        message: dto.decision === 'APPROVED' ? 'Phase 1 activation was approved.' : `Activation returned to stage ${dto.returnToStage} for correction.`,
        dedupeKey: `APPROVAL_DECIDED:${approval.id}`,
        excludeUserId: userId,
      });
      return { activationId, decision: dto.decision };
    });
  }

  async cancel(activationId: string, reason: string, userId: string) {
    if (!reason?.trim()) throw new BadRequestException('A reason is required');
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await this.loadLocked(tx, activationId);
      if (activation.status === 'ACTIVATED' || activation.status === 'CANCELLED') throw new ConflictException('This activation is already closed');
      if (activation.status === 'STUDENT_PAUSED' || activation.status === 'STUDENT_STOPPED') throw new ConflictException('Restart the student before cancelling the activation.');

      await tx.mentorAssignment.updateMany({ where: { activationId, currentKey: activationId }, data: { currentKey: null, endedAt: new Date() } });
      await tx.mentoringTask.updateMany({
        where: { activationId, status: { in: ['OPEN', 'IN_PROGRESS', 'RETURNED', 'ON_HOLD', 'SUBMITTED'] } },
        data: { status: 'CANCELLED' },
      });
      await tx.workflowHold.updateMany({
        where: { activationId, resolvedAt: null },
        data: { resolvedAt: new Date(), resolvedByUserId: userId, resolution: 'Activation cancelled' },
      });
      await tx.mentoringActivation.update({
        where: { id: activationId },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason.trim(), currentMentorUserId: null },
      });
      await this.history.record(tx, {
        activationId,
        type: 'ACTIVATION_CANCELLED',
        actorUserId: userId,
        fromStatus: activation.status,
        toStatus: 'CANCELLED',
        reason,
      });
      await this.history.notify(tx, {
        recipientUserIds: [activation.currentMentorUserId],
        type: 'MENTORING_CANCELLED',
        activationId,
        message: 'A student activation was cancelled.',
        dedupeKey: `CANCELLED:${activationId}`,
        excludeUserId: userId,
      });
      return { activationId };
    });
  }

  // ─── Read models (scoped in the database query) ────────────────────────────

  async list(
    scope: MentoringScope,
    q: { status?: string; stage?: number; mentorUserId?: string; search?: string; page?: number; pageSize?: number },
  ) {
    const pageSize = Math.min(Math.max(q.pageSize ?? 25, 1), 100);
    const page = Math.max(q.page ?? 1, 1);
    const and: Prisma.MentoringActivationWhereInput[] = [this.access.visibilityWhere(scope)];
    if (q.status) and.push({ status: q.status as never });
    if (q.stage) and.push({ currentStage: q.stage });
    if (q.mentorUserId) and.push({ currentMentorUserId: q.mentorUserId });
    if (q.search?.trim()) {
      const s = q.search.trim();
      and.push({
        student: {
          OR: [
            { firstName: { contains: s, mode: 'insensitive' } },
            { lastName: { contains: s, mode: 'insensitive' } },
            { businessId: { contains: s, mode: 'insensitive' } },
          ],
        },
      });
    }
    const where: Prisma.MentoringActivationWhereInput = { AND: and };

    const [total, rows] = await Promise.all([
      this.prisma.mentoringActivation.count({ where }),
      this.prisma.mentoringActivation.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          status: true,
          currentStage: true,
          currentMentorUserId: true,
          createdAt: true,
          student: { select: { businessId: true, firstName: true, lastName: true } },
          stages: { select: { stageNumber: true, status: true } },
        },
      }),
    ]);

    const mentorIds = Array.from(new Set(rows.map((r) => r.currentMentorUserId).filter((x): x is string => !!x)));
    const emps = await this.prisma.employee.findMany({ where: { userId: { in: mentorIds } }, select: { userId: true, firstName: true, lastName: true } });
    const names = new Map(emps.map((e) => [e.userId, `${e.firstName} ${e.lastName}`]));

    return {
      total,
      page,
      pageSize,
      items: rows.map((r) => ({
        activationId: r.id,
        status: r.status,
        currentStage: r.currentStage,
        currentStageStatus: r.stages.find((s) => s.stageNumber === r.currentStage)?.status ?? 'NOT_STARTED',
        completedStages: r.stages.filter((s) => s.status === 'COMPLETED').length,
        studentBusinessId: r.student.businessId,
        studentName: [r.student.firstName, r.student.lastName].filter(Boolean).join(' '),
        mentorUserId: r.currentMentorUserId,
        mentorName: r.currentMentorUserId ? (names.get(r.currentMentorUserId) ?? null) : null,
        enrolledAt: r.createdAt,
      })),
    };
  }

  async getWorkspace(activationId: string, scope: MentoringScope) {
    const where: Prisma.MentoringActivationWhereInput = { AND: [{ id: activationId }, this.access.visibilityWhere(scope)] };
    const activation = await this.prisma.mentoringActivation.findFirst({
      where,
      include: {
        student: { select: { id: true, businessId: true, firstName: true, lastName: true, currentGrade: true, grade: { select: { name: true } }, curriculum: { select: { name: true } } } },
        lead: { select: { businessId: true, firstName: true, lastName: true, primaryPhone: true, altPhone1: true, altPhone2: true, whatsappNumber: true } },
        handover: { select: { status: true, completedAt: true, missingFields: true, transferredFields: true, sourceSnapshot: true } },
        stages: { orderBy: { stageNumber: 'asc' }, include: { checklist: true, exceptions: true } },
        holds: { orderBy: { createdAt: 'desc' }, take: 20 },
        approvals: { orderBy: { submittedAt: 'desc' }, take: 5 },
      },
    });
    if (!activation) throw new NotFoundException('Student not found');

    const seeParent = this.access.canSeeParentContact(scope, activation);
    const isMentorOrHead = scope.all || activation.currentMentorUserId === scope.userId;

    const [fieldRows, referenceOptions, storedSchedule] = await Promise.all([
      activation.handoverId
        ? this.prisma.enrollmentHandoverField.findMany({ where: { handoverId: activation.handoverId } })
        : Promise.resolve([]),
      this.referenceOptions(this.prisma as unknown as PrismaTxClient),
      activation.handoverId
        ? this.prisma.enrollmentHandoverField.findUnique({ where: { handoverId_fieldKey: { handoverId: activation.handoverId, fieldKey: 'timetable.schedule' } } })
        : Promise.resolve(null),
    ]);
    const scheduleReferences = await this.scheduleReferences(this.prisma, storedSchedule?.value);

    const [tasks, events, mentor] = await Promise.all([
      this.prisma.mentoringTask.findMany({
        where: { activationId, ...(isMentorOrHead ? {} : { assigneeUserId: scope.userId }) },
        orderBy: { createdAt: 'desc' },
        include: { comments: { orderBy: { createdAt: 'asc' } } },
      }),
      isMentorOrHead
        ? this.prisma.mentoringEvent.findMany({ where: { activationId }, orderBy: { createdAt: 'desc' }, take: 200 }).then((list) => this.withoutComplaintsAbout(scope.userId, list))
        : Promise.resolve([]),
      activation.currentMentorUserId
        ? this.prisma.employee.findFirst({ where: { userId: activation.currentMentorUserId }, select: { firstName: true, lastName: true } })
        : Promise.resolve(null),
    ]);

    // Names for everyone who changed something the page shows (one lookup).
    const actorIds = new Set<string>();
    for (const f of fieldRows) {
      actorIds.add(f.updatedByUserId);
      if (f.createdByUserId) actorIds.add(f.createdByUserId);
    }
    for (const e of events) if (e.actorUserId) actorIds.add(e.actorUserId);
    const sections = await sectionStates(this.prisma, activationId);
    for (const sec of sections) if (sec.verifiedByUserId) actorIds.add(sec.verifiedByUserId);
    for (const st of activation.stages) {
      for (const c of st.checklist) if (c.updatedByUserId) actorIds.add(c.updatedByUserId);
      for (const e of st.exceptions) actorIds.add(e.authorizedByUserId);
    }
    const people = await this.prisma.employee.findMany({
      where: { userId: { in: Array.from(actorIds) } },
      select: { userId: true, firstName: true, lastName: true },
    });
    const nameOf = new Map(people.map((e) => [e.userId, `${e.firstName} ${e.lastName}`.trim()]));
    const nameFor = (id: string | null | undefined) => (id ? nameOf.get(id) ?? null : null);

    // What each field currently reads as (Mentoring value over Sales value), to compare against confirmations.
    const effectiveValues = new Map<string, unknown>();
    // The stored Sales snapshot, with grade, curriculum and language filled in from the live Sales records where it has none.
    const salesFields = activation.handover && activation.handoverId ? await salesFieldsOf(this.prisma, activation.handoverId) : null;
    const salesList: Array<{ field: string; value: unknown }> = salesFields ? salesFields.transferred : [];
    for (const entry of salesList) if (entry && typeof entry.field === 'string') effectiveValues.set(entry.field, entry.value);
    for (const row of withLegacyRows(fieldRows)) effectiveValues.set(row.fieldKey, row.value);
    withLegacyValues(effectiveValues);

    // Stage 1 results saved under an earlier checklist: still there, no longer counted, shown read-only on Stage 2.
    const stageOneRow = activation.stages.find((s) => s.stageNumber === 1);
    const currentStageOneKeys = new Set(getChecklistDefinition(1).map((d) => d.key));
    const legacyExceptions = new Map((stageOneRow?.exceptions ?? []).map((e) => [e.itemKey, e]));
    const isLegacyKey = (key: string) => !currentStageOneKeys.has(key) && Object.prototype.hasOwnProperty.call(LEGACY_STAGE1_ITEMS, key);
    const legacyRows = (stageOneRow?.checklist ?? []).filter((c) => isLegacyKey(c.itemKey));
    const legacyStage1Items = [
      ...legacyRows
        .filter((c) => c.state !== 'PENDING_COLLECTION' || c.note || c.evidenceRef || c.value !== null || legacyExceptions.has(c.itemKey))
        .map((c) => ({
          key: c.itemKey,
          label: LEGACY_STAGE1_ITEMS[c.itemKey].label,
          group: LEGACY_STAGE1_ITEMS[c.itemKey].group,
          state: c.state,
          value: c.value ?? null,
          note: c.note,
          reason: c.reason,
          evidenceRef: c.evidenceRef,
          exceptionReason: legacyExceptions.get(c.itemKey)?.reason ?? null,
          updatedByName: nameFor(c.updatedByUserId),
          updatedAt: c.updatedAt,
        })),
      // An exception the Head authorised for an earlier item the Mentor never opened has no row of its own.
      ...Array.from(legacyExceptions.values())
        .filter((e) => isLegacyKey(e.itemKey) && !legacyRows.some((c) => c.itemKey === e.itemKey))
        .map((e) => ({
          key: e.itemKey,
          label: LEGACY_STAGE1_ITEMS[e.itemKey].label,
          group: LEGACY_STAGE1_ITEMS[e.itemKey].group,
          state: 'PENDING_COLLECTION',
          value: null,
          note: null as string | null,
          reason: null as string | null,
          evidenceRef: null as string | null,
          exceptionReason: e.reason,
          updatedByName: nameFor(e.authorizedByUserId),
          updatedAt: e.createdAt,
        })),
    ];
    const meetingStage = activation.stages.find((s) => s.stageNumber === 2);
    const meetingStarted = !!meetingStage && MEETING_OPEN_STATUSES.has(meetingStage.status);

    const strip = (fields: unknown) =>
      Array.isArray(fields) ? fields.filter((f) => !(f && typeof f === 'object' && PARENT_CONTACT_FIELDS.has((f as { field: string }).field))) : fields;

    // The subject list is the student's requirements as they are now: what Sales entered, plus what the Mentor added since.
    const currentRequirements = await this.prisma.requirement.findMany({ where: { studentId: activation.studentId, removedAt: null }, include: { subject: true, curriculum: true, grade: true }, orderBy: { createdAt: 'asc' } });
    const addedEvents = await this.prisma.mentoringEvent.findMany({ where: { activationId, type: 'MENTORING_SUBJECT_ADDED' } });
    const addedBy = new Map<string, { at: Date; by: string | null; sales: boolean }>();
    for (const ev of addedEvents) {
      const payload = ev.payload as { requirementId?: string; source?: string } | null;
      if (payload?.requirementId) addedBy.set(payload.requirementId, { at: ev.createdAt, by: ev.actorUserId ?? null, sales: payload.source === 'SALES' });
    }
    const addedNames = new Map((await this.prisma.employee.findMany({ where: { userId: { in: [...new Set([...addedBy.values()].map((v) => v.by).filter((u): u is string => !!u))] } }, select: { userId: true, firstName: true, lastName: true } })).map((e) => [e.userId, `${e.firstName} ${e.lastName}`.trim()]));
    const subjectLines = currentRequirements.map((r) => {
      const add = addedBy.get(r.id);
      return {
        requirementId: r.id, subjectId: r.subjectId, subject: r.subject?.name ?? '', curriculum: r.curriculum?.name ?? '', grade: r.grade?.name ?? '',
        monthlyHours: r.monthlyHours?.toString() ?? null, hoursPeriod: r.hoursPeriod, syllabus: r.syllabus ?? null, notes: r.notes ?? null,
        addedByMentor: !!add && !add.sales, addedAt: add ? add.at.toISOString() : null, addedByName: add?.by ? addedNames.get(add.by) ?? null : null,
      };
    });
    const withSubjects = (fields: unknown) =>
      Array.isArray(fields) && (subjectLines.length > 0 || fields.some((f) => f && typeof f === 'object' && (f as { field: string }).field === 'academic.subjects')) ? [...fields.filter((f) => !(f && typeof f === 'object' && (f as { field: string }).field === 'academic.subjects')), { field: 'academic.subjects', source: 'REQUIREMENT', value: subjectLines }] : fields;

    const handover = activation.handover && {
      status: activation.handover.status,
      completedAt: activation.handover.completedAt,
      missingFields: salesFields?.missing ?? activation.handover.missingFields,
      transferredFields: withSubjects(seeParent ? salesList : strip(salesList)),
      sourceSnapshot: seeParent ? activation.handover.sourceSnapshot : undefined,
      // Mentoring-side values, kept apart from the Sales data above.
      fieldValues: withLegacyRows(fieldRows)
        .filter((f) => seeParent || !PARENT_CONTACT_FIELDS.has(f.fieldKey))
        .map((f) => ({
          fieldKey: f.fieldKey,
          value: f.value,
          origin: f.origin,
          salesValue: f.salesValue,
          updatedByUserId: f.updatedByUserId,
          updatedByName: nameFor(f.updatedByUserId),
          updatedAt: f.updatedAt,
          // Rows saved before the column existed have no recorded first writer; the last writer is the best available.
          collectedByName: nameFor(f.createdByUserId ?? f.updatedByUserId),
          collectedAt: f.createdAt,
        })),
      // Section verification: exactly four sections, one status each. A section is Verified only while the information it covers is
      // unchanged since it was verified (the state is brought up to date before it is read).
      sectionVerifications: sections.map((sec) => ({
        sectionId: sec.id,
        label: sec.label,
        covers: sec.covers,
        // Only the names of the fields, never their values, so every viewer gets the same grouping.
        fieldKeys: sec.fieldKeys,
        status: sec.status,
        verifiedByName: nameFor(sec.verifiedByUserId),
        verifiedAt: sec.verifiedAt,
      })),
      editableFields: Object.values(HANDOVER_FIELDS).map((d) => ({
        key: d.key,
        type: d.type,
        options: d.options ?? (d.optionsFrom ? referenceOptions[d.optionsFrom] : undefined) ?? null,
        columns: d.columns ?? null,
        maxLength: d.maxLength ?? null,
        optional: d.optional === true,
        allowCustom: d.allowCustom === true,
        minDate: d.minDate ?? null,
        maxDate: d.maxDate === 'TODAY' ? new Date().toISOString().slice(0, 10) : null,
        // Subject schedule only: the lists the editor chooses from, the department's usual class length, and whether this
        // person may add a subject to the master list (the same permission the reference data screen requires).
        schedule:
          d.type === 'SCHEDULE'
            ? { subjects: scheduleReferences.subjects, grades: scheduleReferences.grades, defaultSessionMinutes: DEFAULT_SESSION_MINUTES, canAddSubject: scope.perms.has('reference.manage') }
            : null,
      })),
    };

    return {
      activation: {
        id: activation.id,
        status: activation.status,
        currentStage: activation.currentStage,
        currentMentorUserId: activation.currentMentorUserId,
        currentMentorName: mentor ? `${mentor.firstName} ${mentor.lastName}` : null,
        submittedForApprovalAt: activation.submittedForApprovalAt,
        activatedAt: activation.activatedAt,
        meetLink: activation.meetLink ?? null,
      },
      // Grade and curriculum as the handover reads them (Mentoring value, else Sales value, which comes from the subjects when the student record has none).
      student: {
        ...activation.student,
        grade: typeof effectiveValues.get('student.grade') === 'string' ? { name: effectiveValues.get('student.grade') as string } : activation.student.grade,
        curriculum: typeof effectiveValues.get('student.curriculum') === 'string' ? { name: effectiveValues.get('student.curriculum') as string } : activation.student.curriculum,
      },
      parent: seeParent
        ? { name: [activation.lead.firstName, activation.lead.lastName].filter(Boolean).join(' '), primaryPhone: activation.lead.primaryPhone, altPhone1: activation.lead.altPhone1, altPhone2: activation.lead.altPhone2, whatsappNumber: activation.lead.whatsappNumber }
        : null,
      handover,
      legacyStage1Items,
      stages: STAGES.map((def) => {
        const row = activation.stages.find((s) => s.stageNumber === def.number);
        const definitions = getChecklistDefinition(def.number);
        const rows = new Map((row?.checklist ?? []).map((c) => [c.itemKey, c]));
        const exceptions = new Map((row?.exceptions ?? []).map((e) => [e.itemKey, e]));
        return {
          number: def.number,
          key: def.key,
          name: def.name,
          status: row?.status ?? 'NOT_STARTED',
          startedAt: row?.startedAt ?? null,
          completedAt: row?.completedAt ?? null,
          // Group and overall completion, calculated here from the stored rows and exceptions. The page shows these and does not work them out.
          summary: summarizeChecklist(definitions, row?.checklist ?? [], new Set(exceptions.keys())),
          checklist: definitions.map((d) => {
            const r = rows.get(d.key);
            return {
              key: d.key,
              label: d.label,
              mandatory: d.mandatory,
              allowsUnavailable: canBeUnavailable(d),
              state: r?.state ?? 'PENDING_COLLECTION',
              value: r?.value ?? null,
              note: r?.note ?? null,
              reason: r?.reason ?? null,
              evidenceRef: r?.evidenceRef ?? null,
              group: d.group ?? null,
              groupLabel: d.groupLabel ?? null,
              // The information this requirement depends on, and whether each piece has a value yet.
              requires: (d.fields ?? []).map((key) => ({ key, label: HANDOVER_FIELD_LABELS[key] ?? key, collected: isFieldCollected(key, effectiveValues.get(key), subjectLines.map((s) => s.subject)) })),
              exception: exceptions.has(d.key),
              exceptionDetail: exceptions.has(d.key)
                ? {
                    reason: exceptions.get(d.key)!.reason,
                    authorizedByUserId: exceptions.get(d.key)!.authorizedByUserId,
                    authorizedByName: nameFor(exceptions.get(d.key)!.authorizedByUserId),
                    at: exceptions.get(d.key)!.createdAt,
                  }
                : null,
              updatedByUserId: r?.updatedByUserId ?? null,
              updatedByName: nameFor(r?.updatedByUserId),
              updatedAt: r?.updatedAt ?? null,
            };
          }),
        };
      }),
      openHold: activation.holds.find((h) => !h.resolvedAt && (h.kind === 'HOLD' || h.kind === 'BLOCK')) ?? null,
      holds: activation.holds,
      approvals: activation.approvals,
      tasks,
      events: events.map((e) => ({ ...e, actorName: nameFor(e.actorUserId) })),
      // The tutor chosen for each subject of the schedule, with whether it still fits.
      tutorAssignments: await this.tutors.assignmentsFor(activationId),
      // What still stands in the way of the timetable, so the page says it before the stage is completed.
      timetableProblems: activation.status === 'ACTIVATED' || activation.status === 'CANCELLED' ? [] : await this.tutors.timetableProblems(this.prisma, activation),
      learningPlanProblems: activation.status === 'ACTIVATED' || activation.status === 'CANCELLED' ? [] : await learningPlanProblems(this.prisma, activation),
      timeZone: process.env.SYSTEM_TIMEZONE ?? 'Asia/Dubai',
      // Who taught the student's demo in each subject, so the Mentor knows the tutor the family has already met.
      demoTutors: await this.tutors.demoTutorsFor(activation.studentId),
      demoCoordinators: await this.tutors.demoCoordinatorsFor(activation.studentId),
      viewer: {
        userId: scope.userId,
        isMentor: activation.currentMentorUserId === scope.userId,
        isHead: scope.all,
        // What this person may do, from their permissions. The page uses these instead of guessing from visibility,
        // because the CEO and CO_FOUNDER see every student but hold none of the management permissions.
        can: {
          pause: scope.perms.has('mentoring.workflow.pause'),
          cancel: scope.perms.has('mentoring.activation.cancel'),
          authorizeException: scope.perms.has('mentoring.exception.authorize'),
          approve: scope.perms.has('mentoring.approval.final'),
          manageTasks: scope.perms.has('mentoring.task.create') || scope.perms.has('mentoring.task.verify'),
        },
        canEditHandover: activation.currentMentorUserId === scope.userId && activation.status === 'ACTIVATION_IN_PROGRESS' && meetingStarted,
        // Adding subjects, setting the subject schedule and choosing tutors: the assigned Mentor, or the Mentoring Head, while the meeting is open and once the student is Active.
        canManageSubjects: (activation.status === 'ACTIVATED' || (activation.status === 'ACTIVATION_IN_PROGRESS' && meetingStarted)) && ((activation.currentMentorUserId === scope.userId && scope.perms.has('mentoring.stage.work')) || (scope.perms.has('mentoring.student.read-all') && scope.perms.has('mentoring.allocation.manage'))),
        /** Subjects of an Active student whose classes have started: they cannot be removed, and a new schedule or tutor starts tomorrow. */
        lockedSubjectIds: [...(await runningSubjectIds(this.prisma, activation))],
        // The student's Meet link is also kept up once the student is Active, because that is when the classes run.
        canEditMeetLink: activation.currentMentorUserId === scope.userId && scope.perms.has('mentoring.stage.work') && (activation.status === 'ACTIVATION_IN_PROGRESS' || activation.status === 'ACTIVATED'),
        // Changing a tutor's working hours is for HR and the tutor, under the existing tutor profile permissions.
        canManageTutorAvailability: scope.perms.has('tutor.profile.manage'),
      },
    };
  }

  /** Every demo of the student, for the assigned Mentor and the department, so they know how each one went. */
  async demos(activationId: string, scope: MentoringScope): Promise<StudentDemoView[]> {
    const visible = await this.prisma.mentoringActivation.findFirst({
      where: { AND: [{ id: activationId }, this.access.visibilityWhere(scope)] },
      select: { studentId: true, currentMentorUserId: true },
    });
    if (!visible) throw new NotFoundException('Student not found');
    if (!scope.all && visible.currentMentorUserId !== scope.userId) throw new ForbiddenException('Demos are visible to the Mentor and the Mentoring Head');
    return studentDemos(this.prisma, visible.studentId);
  }

  async events(activationId: string, scope: MentoringScope) {
    const visible = await this.prisma.mentoringActivation.findFirst({
      where: { AND: [{ id: activationId }, this.access.visibilityWhere(scope)] },
      select: { id: true, currentMentorUserId: true },
    });
    if (!visible) throw new NotFoundException('Student not found');
    if (!scope.all && visible.currentMentorUserId !== scope.userId) throw new ForbiddenException('History is visible to the Mentor and the Mentoring Head');
    return this.withoutComplaintsAbout(scope.userId, await this.prisma.mentoringEvent.findMany({ where: { activationId }, orderBy: { createdAt: 'desc' }, take: 500 }));
  }

  /** A tutor who is also a Mentor must not learn from the history that someone complained about them (owner decision 2026-12-17). */
  private async withoutComplaintsAbout<T extends { type: string; payload: unknown }>(userId: string, events: T[]): Promise<T[]> {
    if (!events.some((e) => e.type.startsWith('MENTORING_COMPLAINT'))) return events;
    const rows = await this.prisma.mentoringComplaint.findMany({ where: { tutorUserId: userId, raisedBy: { not: 'TUTOR' } }, select: { id: true } });
    const about = new Set(rows.map((r) => r.id));
    return events.filter((e) => !about.has((e.payload as { complaintId?: string } | null)?.complaintId ?? ''));
  }
}
