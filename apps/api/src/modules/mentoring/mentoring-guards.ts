import { ConflictException, NotFoundException } from '@nestjs/common';

import { PrismaTxClient } from '../../common/prisma/prisma.service';

import { localMomentOf, workingFrom } from './mentoring-sla';

/** Stage 2 statuses from which the Mentor works with the parent. Collection, verification and tutor selection start here. */
export const MEETING_OPEN_STATUSES: ReadonlySet<string> = new Set(['IN_PROGRESS', 'PENDING_REVIEW', 'COMPLETED']);

/** Locks the student's workflow row for the rest of the transaction and loads it with its stages. */
export async function loadLockedActivation(tx: PrismaTxClient, activationId: string) {
  await tx.$executeRaw`SELECT 1 FROM mentoring_activations WHERE id = ${activationId} FOR UPDATE`;
  const activation = await tx.mentoringActivation.findUnique({ where: { id: activationId }, include: { stages: true } });
  if (!activation) throw new NotFoundException('Activation not found');
  return activation;
}

/** Today's date where the organisation works. */
export async function businessDate(db: Pick<PrismaTxClient, 'globalWorkingSchedule'>, now: Date = new Date()): Promise<string> {
  const rows = await db.globalWorkingSchedule.findMany({ where: { effectiveFrom: { lte: now } }, orderBy: { effectiveFrom: 'desc' }, take: 1 });
  return localMomentOf(now, workingFrom(rows[0]).timeZone).date;
}

/** Subjects, their schedule and their tutors are set up during the activation, and can be added to an Active student. */
export function assertSubjectsOpen(activation: { status: string; stages: Array<{ stageNumber: number; status: string }> }) {
  if (activation.status === 'ACTIVATED') return;
  assertWorkable(activation);
  assertMeetingStarted(activation);
}

/**
 * The subjects of an activated student whose classes have already started. Their past classes are worked out from the schedule and the
 * tutor, so changing the schedule would make classes nobody has verified disappear. It is left alone here. Another tutor can still be
 * chosen: the earlier one keeps the classes up to that day. A subject whose tutor no longer fits can have its schedule corrected once every
 * class taught so far is settled.
 */
export async function runningSubjectIds(db: PrismaTxClient, activation: { id: string; activatedAt?: Date | null }): Promise<Set<string>> {
  if (!activation.activatedAt) return new Set();
  const today = await businessDate(db);
  const live = await db.mentoringTutorAssignment.findMany({ where: { activationId: activation.id, status: { in: ['ACTIVE', 'NEEDS_REVIEW'] } } });
  // After a tutor change the new tutor starts tomorrow, but the subject itself is already running.
  const earlier = await db.mentoringTutorAssignment.findMany({ where: { activationId: activation.id, status: 'ENDED', endDate: { not: null } } });
  const started = live.filter((a) => !a.startDate || a.startDate.toISOString().slice(0, 10) <= today || earlier.some((e) => e.subjectId === a.subjectId));
  const review = started.filter((a) => a.status === 'NEEDS_REVIEW').map((a) => a.id);
  const unsettled = review.length
    ? await db.mentoringClassSession.findMany({ where: { assignmentId: { in: review }, status: { notIn: ['VERIFIED', 'CANCELLED', 'NOT_CONDUCTED'] }, date: { lte: new Date(`${today}T00:00:00Z`) } } })
    : [];
  return new Set(started.filter((a) => a.status === 'ACTIVE' || unsettled.some((s) => s.assignmentId === a.id)).map((a) => a.subjectId));
}

export const SUBJECT_RUNNING_MESSAGE = 'has classes that already started, so it cannot be removed and its schedule cannot be changed here. Move single classes from the Classes tab.';

export function assertWorkable(activation: { status: string }) {
  if (activation.status === 'STUDENT_PAUSED' || activation.status === 'STUDENT_STOPPED') {
    throw new ConflictException(`This student is ${activation.status === 'STUDENT_PAUSED' ? 'paused' : 'stopped'}. Restart the student first.`);
  }
  if (activation.status === 'ACTIVATION_ON_HOLD' || activation.status === 'ACTIVATION_BLOCKED') {
    throw new ConflictException('This student workflow is on hold. Resume it first.');
  }
  if (activation.status !== 'ACTIVATION_IN_PROGRESS') {
    throw new ConflictException(`The workflow is not in progress (${activation.status})`);
  }
}

/**
 * Information is collected and confirmed in Stage 2 (Meeting with Parents). Stage 1 only presents the handover,
 * so nothing can be saved before the Mentor has started Stage 2.
 */
export function assertMeetingStarted(activation: { stages: Array<{ stageNumber: number; status: string }> }) {
  const meeting = activation.stages.find((s) => s.stageNumber === 2);
  if (!meeting || !MEETING_OPEN_STATUSES.has(meeting.status)) {
    throw new ConflictException('Information is collected in the Meeting with Parents stage. Complete the handover review and start that stage first.');
  }
}
