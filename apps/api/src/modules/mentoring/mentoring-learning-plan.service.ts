import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';

import {
  EnrolledSubject, OverallStatus, PlanSnapshot, SubjectPlanFields, SubjectStatus,
  changedFields, checkPlan, enrolledFrom, meetingDateProblem, overallStatus, planPeriod, readinessProblems, sameFields, subjectStatus, syncedEndDate,
} from './learning-plan';
import { MentoringAccessService, MentoringScope } from './mentoring-access.service';
import { MentoringAllocationService } from './mentoring-allocation.service';
import { assertWorkable, loadLockedActivation } from './mentoring-guards';
import { MentoringHistoryService } from './mentoring-history.service';
import { planFromSchedule } from './student-timetable';
import { isScheduleValue } from './subject-schedule';

const SCHEDULE_FIELD = 'timetable.schedule';
export const PLAN_STAGE = 5;
/** The plan can be written once its stage is started, and changed afterwards for as long as the student is with us. */
const WRITABLE_STAGE: ReadonlySet<string> = new Set(['IN_PROGRESS', 'PENDING_REVIEW', 'COMPLETED']);
const WRITABLE_ACTIVATION: ReadonlySet<string> = new Set(['ACTIVATION_IN_PROGRESS', 'ACTIVATED']);
const MEETING_KIND = 'MONTHLY_REVIEW';

const asDate = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);
const dayOf = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export interface LearningPlanSubjectView {
  subjectId: string;
  subjectName: string;
  gradeName: string;
  status: SubjectStatus;
  plan: SubjectPlanFields | null;
}

export interface LearningPlanView {
  student: { id: string; name: string };
  status: OverallStatus;
  planStatus: 'DRAFT' | 'READY_FOR_REVIEW' | 'APPROVED' | null;
  /** The one learning period of the plan. Before the plan is saved these are suggestions. */
  period: { startsOn: string | null; endsOn: string | null };
  meeting: { id: string; date: string } | null;
  problems: string[];
  subjects: LearningPlanSubjectView[];
  stageStatus: string | null;
  canEdit: boolean;
}

export interface SavePlanInput {
  startsOn?: unknown;
  endsOn?: unknown;
  subjects?: unknown;
}

/** Everything the rules need, read inside the caller's transaction or on its own. */
async function loadPlan(db: PrismaTxClient, activation: { id: string; handoverId: string | null }) {
  const field = activation.handoverId ? await db.enrollmentHandoverField.findUnique({ where: { handoverId_fieldKey: { handoverId: activation.handoverId, fieldKey: SCHEDULE_FIELD } } }) : null;
  const enrolled: EnrolledSubject[] = enrolledFrom(planFromSchedule(isScheduleValue(field?.value) ? field.value : null));
  const plan = await db.mentoringLearningPlan.findFirst({ where: { activationId: activation.id, status: { in: ['DRAFT', 'READY_FOR_REVIEW', 'APPROVED'] } } });
  const subjectRows = plan ? await db.mentoringLearningPlanSubject.findMany({ where: { planId: plan.id } }) : [];
  const revisions = plan ? (await db.mentoringLearningPlanRevision.findMany({ where: { planId: plan.id } })).sort((a, b) => b.version - a.version) : [];
  const meeting = await db.mentoringReviewMeeting.findFirst({ where: { activationId: activation.id, kind: MEETING_KIND, status: 'SCHEDULED' } });
  const rows = new Map<string, SubjectPlanFields>();
  for (const r of subjectRows) {
    if (enrolled.some((s) => s.subjectId === r.subjectId)) rows.set(r.subjectId, { description: r.description, objectives: r.objectives, topics: r.topics, outcomes: r.outcomes, startsOn: dayOf(r.startsOn), endsOn: dayOf(r.endsOn) });
  }
  return { enrolled, plan, subjectRows, revisions, meeting, meetingDate: meeting ? dayOf(meeting.scheduledFor) : null, rows };
}
type PlanState = Awaited<ReturnType<typeof loadPlan>>;

const statusOf = (state: PlanState) => (state.plan && state.plan.status !== 'SUPERSEDED' ? state.plan.status : null);

/** What still stands in the way of an approved learning plan, one plain sentence each. Empty when it is approved. */
export async function learningPlanProblems(db: PrismaTxClient, activation: { id: string; handoverId: string | null }): Promise<string[]> {
  const state = await loadPlan(db, activation);
  const problems = readinessProblems(state.enrolled, state.rows);
  if (problems.length > 0) return problems;
  return overallStatus({ enrolled: state.enrolled, plans: state.rows, planStatus: statusOf(state) }) === 'APPROVED' ? [] : ['Approve the plan.'];
}

/**
 * The Individual Learning Plan of a student: a separate plan for every subject in the saved schedule, inside one learning
 * period with one start and one end date. A monthly review meeting scheduled through scheduleMonthlyReview is the latest the
 * period may end. All checks are made here, on the server.
 */
@Injectable()
export class MentoringLearningPlanService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: MentoringAccessService,
    private readonly history: MentoringHistoryService,
  ) {}

  // ─── Reading ───────────────────────────────────────────────────────────────────────────────────────────────────
  async get(activationId: string, scope: MentoringScope): Promise<LearningPlanView> {
    const db = this.prisma as unknown as PrismaTxClient;
    const activation = await db.mentoringActivation.findFirst({
      where: { AND: [{ id: activationId }, this.access.visibilityWhere(scope)] },
      include: { student: true, stages: true },
    });
    if (!activation) throw new NotFoundException('Student not found');
    const state = await loadPlan(db, activation);
    const stage = activation.stages.find((s) => s.stageNumber === PLAN_STAGE);
    return {
      student: { id: activation.studentId, name: `${activation.student.firstName} ${activation.student.lastName ?? ''}`.trim() },
      status: overallStatus({ enrolled: state.enrolled, plans: state.rows, planStatus: statusOf(state) }),
      planStatus: statusOf(state),
      period: planPeriod(state.enrolled, state.rows, state.meetingDate),
      meeting: state.meeting ? { id: state.meeting.id, date: state.meetingDate as string } : null,
      problems: readinessProblems(state.enrolled, state.rows),
      subjects: state.enrolled.map((s) => ({ subjectId: s.subjectId, subjectName: s.subjectName, gradeName: s.gradeName, status: subjectStatus(state.rows.get(s.subjectId)), plan: state.rows.get(s.subjectId) ?? null })),
      stageStatus: stage?.status ?? null,
      canEdit: activation.currentMentorUserId === scope.userId && scope.perms.has('mentoring.stage.work') && WRITABLE_ACTIVATION.has(activation.status) && !!stage && WRITABLE_STAGE.has(stage.status),
    };
  }

  // ─── Writing: the assigned Mentor, from the moment the stage is started ────────────────────────────────────────
  private assertWritable(activation: { status: string; stages: Array<{ stageNumber: number; status: string }> }) {
    if (activation.status !== 'ACTIVATED') assertWorkable(activation);
    const stage = activation.stages.find((s) => s.stageNumber === PLAN_STAGE);
    if (!stage || !WRITABLE_STAGE.has(stage.status)) throw new ConflictException('Start the Individual Learning Plan stage first.');
  }

  private snapshot(plan: { status: string; reviewMeetingId: string | null; endsOn: Date | null }, rows: Array<{ subjectId: string } & Pick<SubjectPlanFields, never> & { description: string; objectives: string; topics: string; outcomes: string; startsOn: Date | null; endsOn: Date | null }>): PlanSnapshot {
    return {
      status: plan.status, endsOn: dayOf(plan.endsOn), reviewMeetingId: plan.reviewMeetingId,
      subjects: rows.map((r) => ({ subjectId: r.subjectId, description: r.description, objectives: r.objectives, topics: r.topics, outcomes: r.outcomes, startsOn: dayOf(r.startsOn), endsOn: dayOf(r.endsOn) })),
    };
  }

  private async revise(tx: PrismaTxClient, planId: string, kind: string, reason: string | null, userId: string | null) {
    const plan = await tx.mentoringLearningPlan.findUnique({ where: { id: planId } });
    const rows = await tx.mentoringLearningPlanSubject.findMany({ where: { planId } });
    const version = (await tx.mentoringLearningPlanRevision.findMany({ where: { planId } })).length + 1;
    await tx.mentoringLearningPlanRevision.create({ data: { planId, version, kind, snapshot: this.snapshot(plan as never, rows as never) as never, reason, changedByUserId: userId } });
    return version;
  }

  /** Saves the dates and the texts of every subject together. A changed plan, approved or not, needs approving again; the approved version stays in the history. */
  async savePlan(activationId: string, input: SavePlanInput, userId: string): Promise<LearningPlanView> {
    await this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await loadLockedActivation(tx, activationId);
      MentoringAllocationService.assertAssignedMentor(activation, userId);
      this.assertWritable(activation);
      const state = await loadPlan(tx, activation);
      if (state.enrolled.length === 0) throw new BadRequestException('There are no subjects in the saved schedule yet.');
      const checked = checkPlan(input, { enrolled: state.enrolled, meetingDate: state.meetingDate });
      if (!checked.ok) throw new BadRequestException(checked.message);
      const { startsOn, endsOn, subjects } = checked.value;

      const changes = state.enrolled.flatMap((s) => {
        const before = state.rows.get(s.subjectId) ?? null;
        const sent = subjects.find((x) => x.subjectId === s.subjectId);
        const after: SubjectPlanFields = {
          ...(sent ? { description: '', objectives: sent.objectives, topics: sent.topics, outcomes: sent.outcomes } : before ?? { description: '', objectives: '', topics: '', outcomes: '' }),
          startsOn, endsOn,
        };
        return before && sameFields(before, after) ? [] : [{ subject: s, after, fields: changedFields(before, after) }];
      });
      if (changes.length === 0) return;

      const plan = state.plan ?? (await tx.mentoringLearningPlan.create({ data: { activationId, status: 'DRAFT', currentKey: activationId, createdByUserId: userId, reviewMeetingId: state.meeting?.id ?? null, endsOn: asDate(endsOn) } }));
      for (const { subject, after } of changes) {
        const data = { description: after.description, objectives: after.objectives, topics: after.topics, outcomes: after.outcomes, startsOn: asDate(startsOn), endsOn: asDate(endsOn), updatedByUserId: userId };
        const existing = state.subjectRows.find((r) => r.subjectId === subject.subjectId);
        if (existing) await tx.mentoringLearningPlanSubject.update({ where: { id: existing.id }, data });
        else await tx.mentoringLearningPlanSubject.create({ data: { ...data, planId: plan.id, subjectId: subject.subjectId, createdByUserId: userId } });
      }
      const reopened = plan.status === 'APPROVED';
      await tx.mentoringLearningPlan.update({ where: { id: plan.id }, data: { status: 'DRAFT', endsOn: asDate(endsOn), approvedByUserId: null, approvedAt: null, updatedByUserId: userId } });
      const what = changes.map((c) => `${c.subject.subjectName}: ${c.fields.join(', ')}`).join('; ');
      const version = await this.revise(tx, plan.id, reopened ? 'REOPENED' : 'SAVED', what, userId);
      await this.history.record(tx, { activationId, type: 'MENTORING_LEARNING_PLAN_SAVED', actorUserId: userId, payload: { startsOn, endsOn, changed: changes.map((c) => ({ subjectId: c.subject.subjectId, subjectName: c.subject.subjectName, fields: c.fields })), version, reopened } });
    });
    return this.get(activationId, { userId, perms: new Set(['mentoring.stage.work']), all: true, assigned: true });
  }

  /** Marks the plan ready for review. Every subject needs its own complete plan, and the plan its two dates. */
  async markReady(activationId: string, userId: string): Promise<{ status: 'READY_FOR_REVIEW' }> {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await loadLockedActivation(tx, activationId);
      MentoringAllocationService.assertAssignedMentor(activation, userId);
      this.assertWritable(activation);
      const state = await loadPlan(tx, activation);
      if (!state.plan) throw new ConflictException('Write the learning plan for the subjects first.');
      const problems = readinessProblems(state.enrolled, state.rows);
      if (problems.length) throw new ConflictException(`The plan is not ready for review. ${problems.join(' ')}`);
      if (state.plan.status !== 'DRAFT') throw new ConflictException('The plan is already ready for review or approved.');
      await tx.mentoringLearningPlan.update({ where: { id: state.plan.id }, data: { status: 'READY_FOR_REVIEW', updatedByUserId: userId } });
      await this.revise(tx, state.plan.id, 'MARKED_READY', null, userId);
      await this.history.record(tx, { activationId, type: 'MENTORING_LEARNING_PLAN_READY', actorUserId: userId });
      return { status: 'READY_FOR_REVIEW' as const };
    });
  }

  /** Approves the plan as it stands. Any later change reopens it and keeps this version in the history. */
  async approve(activationId: string, userId: string): Promise<{ status: 'APPROVED' }> {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const activation = await loadLockedActivation(tx, activationId);
      MentoringAllocationService.assertAssignedMentor(activation, userId);
      this.assertWritable(activation);
      const state = await loadPlan(tx, activation);
      if (!state.plan || state.plan.status !== 'READY_FOR_REVIEW') throw new ConflictException('Mark the plan ready for review before approving it.');
      const problems = readinessProblems(state.enrolled, state.rows);
      if (problems.length) throw new ConflictException(`The plan changed and is not complete. ${problems.join(' ')}`);
      await tx.mentoringLearningPlan.update({ where: { id: state.plan.id }, data: { status: 'APPROVED', approvedByUserId: userId, approvedAt: new Date(), updatedByUserId: userId } });
      const version = await this.revise(tx, state.plan.id, 'APPROVED', null, userId);
      await this.history.record(tx, { activationId, type: 'MENTORING_LEARNING_PLAN_APPROVED', actorUserId: userId, payload: { version, endsOn: planPeriod(state.enrolled, state.rows, state.meetingDate).endsOn } });
      return { status: 'APPROVED' as const };
    });
  }

  // ─── The monthly review meeting: called by the phase that schedules it, never from this stage ──────────────────
  /**
   * Records the monthly review meeting date and moves every subject plan's end date to it, in one transaction. A meeting
   * that is already scheduled is moved, not duplicated. An approved plan whose date moves goes back to ready for review.
   */
  async scheduleMonthlyReview(activationId: string, date: unknown, userId: string): Promise<{ meetingId: string; date: string; plansUpdated: number }> {
    return this.prisma.$transaction((tx: PrismaTxClient) => this.scheduleInTx(tx, activationId, date, userId));
  }

  /** The same, inside the caller's transaction, so the monthly review can schedule the meeting and record its own details together. */
  async scheduleInTx(tx: PrismaTxClient, activationId: string, date: unknown, userId: string): Promise<{ meetingId: string; date: string; plansUpdated: number }> {
    const activation = await loadLockedActivation(tx, activationId);
    const state = await loadPlan(tx, activation);
    const problem = meetingDateProblem(date, [...state.rows.values()].map((r) => r.startsOn).filter((d): d is string => !!d));
    if (problem) throw new BadRequestException(problem);
    const next = date as string;
    const previous = state.meetingDate;
    if (state.meeting && previous === next) return { meetingId: state.meeting.id, date: next, plansUpdated: 0 };

    const meeting = state.meeting
      ? await tx.mentoringReviewMeeting.update({ where: { id: state.meeting.id }, data: { scheduledFor: new Date(next + "T00:00:00Z") } })
      : await tx.mentoringReviewMeeting.create({ data: { activationId, kind: MEETING_KIND, scheduledFor: new Date(next + "T00:00:00Z"), status: 'SCHEDULED', currentKey: `${activationId}:${MEETING_KIND}`, createdByUserId: userId } });
    await this.history.record(tx, { activationId, type: previous ? 'MENTORING_REVIEW_MEETING_RESCHEDULED' : 'MENTORING_REVIEW_MEETING_SCHEDULED', actorUserId: userId, payload: { meetingId: meeting.id, previousDate: previous, date: next } });

    let plansUpdated = 0;
    if (state.plan) {
      await this.followMeeting(tx, activationId, state, meeting.id, previous, next, userId, previous ? `The monthly review meeting moved from ${previous} to ${next}.` : `The monthly review meeting was scheduled for ${next}.`);
      plansUpdated = 1;
    }
    return { meetingId: meeting.id, date: next, plansUpdated };
  }

  /** Cancels the scheduled meeting. The plan keeps its dates. */
  async cancelMonthlyReview(activationId: string, reason: string, userId: string): Promise<{ cancelled: boolean }> {
    return this.prisma.$transaction((tx: PrismaTxClient) => this.cancelInTx(tx, activationId, reason, userId));
  }

  async cancelInTx(tx: PrismaTxClient, activationId: string, reason: string, userId: string): Promise<{ cancelled: boolean }> {
    const activation = await loadLockedActivation(tx, activationId);
    const state = await loadPlan(tx, activation);
    if (!state.meeting) return { cancelled: false };
    await tx.mentoringReviewMeeting.update({ where: { id: state.meeting.id }, data: { status: 'CANCELLED', currentKey: null } });
    await this.history.record(tx, { activationId, type: 'MENTORING_REVIEW_MEETING_CANCELLED', actorUserId: userId, reason, payload: { meetingId: state.meeting.id, date: state.meetingDate } });
    if (state.plan) await this.followMeeting(tx, activationId, state, null, state.meetingDate, null, userId, `The monthly review meeting on ${state.meetingDate} was cancelled. ${reason}`.trim());
    return { cancelled: true };
  }

  /** The live plan, its subject plans and the scheduled meeting, for the monthly review to read. Nothing is changed. */
  async period(db: PrismaTxClient, activation: { id: string; handoverId: string | null }) {
    return loadPlan(db, activation);
  }

  /**
   * Completing a monthly review ends the plan it reviewed and starts the next one. The old plan is kept as it was (superseded,
   * with a version in its history). The new plan has the same shape, takes the subjects written for the review, is approved
   * because the Mentor approved it there, and has no end date until the next review meeting is scheduled.
   */
  async renewInTx(
    tx: PrismaTxClient,
    activation: { id: string; handoverId: string | null },
    input: { rows: Array<{ subjectId: string; description: string; objectives: string; topics: string; outcomes: string }>; startsOn: string; userId: string; now: Date },
  ): Promise<{ previousPlanId: string | null; planId: string; version: number }> {
    const state = await loadPlan(tx, activation);
    if (state.plan) {
      await this.revise(tx, state.plan.id, 'COMPLETED_BY_REVIEW', 'The monthly review was completed. The next plan follows it.', input.userId);
      await tx.mentoringLearningPlan.update({ where: { id: state.plan.id }, data: { status: 'SUPERSEDED', currentKey: null, updatedByUserId: input.userId } });
    }
    const plan = await tx.mentoringLearningPlan.create({
      data: { activationId: activation.id, status: 'APPROVED', currentKey: activation.id, createdByUserId: input.userId, approvedByUserId: input.userId, approvedAt: input.now, reviewMeetingId: null, endsOn: null },
    });
    for (const r of input.rows) {
      await tx.mentoringLearningPlanSubject.create({ data: { planId: plan.id, subjectId: r.subjectId, description: r.description, objectives: r.objectives, topics: r.topics, outcomes: r.outcomes, startsOn: asDate(input.startsOn), endsOn: null, createdByUserId: input.userId } });
    }
    const version = await this.revise(tx, plan.id, 'RENEWED', 'Created from the monthly review and approved there.', input.userId);
    return { previousPlanId: state.plan?.id ?? null, planId: plan.id, version };
  }

  private async followMeeting(tx: PrismaTxClient, activationId: string, state: PlanState, meetingId: string | null, previous: string | null, next: string | null, userId: string, why: string) {
    const plan = state.plan as NonNullable<typeof state.plan>;
    let moved = false;
    let endsOn = dayOf(plan.endsOn);
    for (const row of state.subjectRows) {
      const ends = syncedEndDate(dayOf(row.endsOn), previous, next);
      endsOn = ends;
      if (ends === dayOf(row.endsOn)) continue;
      moved = true;
      await tx.mentoringLearningPlanSubject.update({ where: { id: row.id }, data: { endsOn: asDate(ends), updatedByUserId: userId } });
    }
    // An approved plan whose end date moved has to be looked at again. It is never silently kept.
    const wasApproved = plan.status === 'APPROVED';
    await tx.mentoringLearningPlan.update({ where: { id: plan.id }, data: { reviewMeetingId: meetingId, endsOn: asDate(endsOn), ...(wasApproved && moved ? { status: 'READY_FOR_REVIEW' as const, approvedByUserId: null, approvedAt: null } : {}), updatedByUserId: userId } });
    if (!moved) return;
    const version = await this.revise(tx, plan.id, 'REVIEW_DATE_SYNCED', why, userId);
    await this.history.record(tx, { activationId, type: 'MENTORING_LEARNING_PLAN_DATES_SYNCED', actorUserId: userId, reason: why, payload: { previousEndDate: previous, endDate: endsOn, version, wasApproved } });
  }
}
