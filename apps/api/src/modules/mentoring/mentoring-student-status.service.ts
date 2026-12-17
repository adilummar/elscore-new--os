import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { MentoringActivationStatus } from '@prisma/client';

import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';

import { MentoringAccessService, MentoringScope } from './mentoring-access.service';
import { MentoringCapacityService } from './mentoring-capacity.service';
import { businessDate, loadLockedActivation } from './mentoring-guards';
import { MentoringHistoryService } from './mentoring-history.service';
import { MentoringTutorService } from './mentoring-tutor.service';
import { HoldAction, StatusAction, actionsFrom, checkStatusChange, isHeld, reasonLabel } from './student-status';

const dayOf = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Pauses, stops and restarts a student, each with who, when and why. The record is the same WorkflowHold the activation uses, so every
 * class from the moment of the pause to the restart is left out by the rule that already exists, and nothing earlier is touched.
 */
@Injectable()
export class MentoringStudentStatusService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: MentoringAccessService,
    private readonly history: MentoringHistoryService,
    private readonly tutors: MentoringTutorService,
    private readonly capacity: MentoringCapacityService,
  ) {}

  private get db() {
    return this.prisma as unknown as PrismaTxClient;
  }

  private mayChange(a: { currentMentorUserId: string | null }, scope: MentoringScope) {
    return scope.perms.has('mentoring.workflow.pause') && (scope.all || a.currentMentorUserId === scope.userId);
  }

  async view(activationId: string, scope: MentoringScope) {
    const a = await this.db.mentoringActivation.findFirst({ where: { AND: [{ id: activationId }, this.access.visibilityWhere(scope)] } });
    if (!a) throw new NotFoundException('Student not found');
    const holds = await this.db.workflowHold.findMany({ where: { activationId, kind: { in: ['PAUSE', 'STOP'] } }, orderBy: { createdAt: 'desc' }, take: 50 });
    const userIds = [...new Set(holds.flatMap((h) => [h.createdByUserId, h.resolvedByUserId]).filter((x): x is string => !!x))];
    const people = userIds.length ? await this.db.employee.findMany({ where: { userId: { in: userIds } }, select: { userId: true, firstName: true, lastName: true } }) : [];
    const nameOf = (id: string | null) => {
      const p = people.find((x) => x.userId === id);
      return p ? `${p.firstName} ${p.lastName}`.trim() : null;
    };
    const periods = holds.map((h) => ({
      id: h.id,
      kind: h.kind as HoldAction,
      reason: reasonLabel(h.kind, h.reasonCode),
      details: h.reason || null,
      from: h.createdAt.toISOString(),
      to: h.resolvedAt?.toISOString() ?? null,
      byName: nameOf(h.createdByUserId),
      endedByName: nameOf(h.resolvedByUserId),
      endNote: h.resolution,
      expectedReturnOn: dayOf(h.followUpAt),
    }));
    return {
      status: a.status,
      current: isHeld(a.status) ? periods.find((p) => p.to === null) ?? null : null,
      actions: this.mayChange(a, scope) ? actionsFrom(a.status) : [],
      periods,
      today: await businessDate(this.db),
    };
  }

  async change(activationId: string, body: unknown, scope: MentoringScope, now: Date = new Date()) {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const a = await loadLockedActivation(tx, activationId);
      if (!this.mayChange(a, scope)) throw new ForbiddenException('Only the assigned Mentor or the Mentoring Head can do this');
      const checked = checkStatusChange(body, await businessDate(tx, now));
      if (!checked.ok) throw new BadRequestException(checked.message);
      const v = checked.value;
      if (!actionsFrom(a.status).includes(v.action)) throw new ConflictException("The student's status has changed, so this cannot be done now. Reload the page.");

      const open = isHeld(a.status) ? await tx.workflowHold.findFirst({ where: { activationId, kind: { in: ['PAUSE', 'STOP'] }, resolvedAt: null }, orderBy: { createdAt: 'desc' } }) : null;
      if (isHeld(a.status) && !open) throw new ConflictException('The record of this pause could not be found.');
      if (open) await tx.workflowHold.update({ where: { id: open.id }, data: { resolvedAt: now, resolvedByUserId: scope.userId, resolution: v.action === 'RESTART' ? v.details : 'Stopped' } });

      const before: MentoringActivationStatus = open?.previousActivationStatus ?? a.status;
      const next: MentoringActivationStatus = v.action === 'RESTART' ? before : v.action === 'PAUSE' ? 'STUDENT_PAUSED' : 'STUDENT_STOPPED';
      let recordId = open?.id ?? '';
      if (v.action === 'RESTART') {
        // A stopped student's hours were given back, so they have to fit the Mentor's monthly limit again.
        if (a.status === 'STUDENT_STOPPED' && a.currentMentorUserId) {
          await this.capacity.assertCanTake(tx, { mentorUserId: a.currentMentorUserId, activationId, actorUserId: scope.userId, action: 'RESTART' });
        }
        // A reminder whose time passed while the student was away is not sent late.
        await tx.mentoringReminder.updateMany({ where: { activationId, status: 'PREPARED', scheduledFor: { lt: now } }, data: { status: 'CANCELLED', currentKey: null } });
      } else {
        const hold = await tx.workflowHold.create({
          data: {
            activationId,
            kind: v.action,
            reason: v.details ?? '',
            reasonCode: v.reasonCode,
            followUpAt: v.expectedReturnOn ? new Date(`${v.expectedReturnOn}T00:00:00Z`) : null,
            previousActivationStatus: before,
            createdByUserId: scope.userId,
            createdAt: now,
          },
        });
        recordId = hold.id;
      }
      await tx.mentoringActivation.update({ where: { id: activationId }, data: { status: next } });
      // A stopped student's tutors may have been given other classes since: one who no longer fits is flagged for the Mentor.
      if (a.status === 'STUDENT_STOPPED') await this.tutors.recheckAfterRestart(tx, a, scope.userId);

      const words = { PAUSE: 'paused', STOP: 'stopped', RESTART: 'restarted' }[v.action];
      const type = `STUDENT_${words.toUpperCase()}`;
      const why = v.reasonCode ? [reasonLabel(v.action, v.reasonCode), v.details].filter(Boolean).join(': ') : v.details;
      await this.history.record(tx, {
        activationId,
        type,
        actorUserId: scope.userId,
        fromStatus: a.status,
        toStatus: next,
        reason: why,
        payload: { holdId: recordId, reasonCode: v.reasonCode, expectedReturnOn: v.expectedReturnOn },
      });

      const student = await tx.student.findUnique({ where: { id: a.studentId }, select: { firstName: true, lastName: true } });
      const name = [student?.firstName, student?.lastName].filter(Boolean).join(' ') || 'A student';
      await this.history.notify(tx, {
        recipientUserIds: [a.currentMentorUserId, ...(await this.history.headUserIds(tx))],
        type: `MENTORING_${type}`,
        activationId,
        message: `${name} was ${words}.${why ? ` ${v.action === 'RESTART' ? 'Note' : 'Reason'}: ${why}` : ''}`,
        dedupeKey: `${type}:${recordId}`,
        excludeUserId: scope.userId,
      });
      if (before === 'ACTIVATED') await this.tellTutors(tx, activationId, name, v.action, recordId, scope.userId);
      return { status: next };
    });
  }

  /** The tutors only need to know whether to teach. The reason is left out, because it may be about them. */
  private async tellTutors(tx: PrismaTxClient, activationId: string, name: string, action: StatusAction, recordId: string, actorUserId: string) {
    const live = await tx.mentoringTutorAssignment.findMany({ where: { activationId, status: { in: ['ACTIVE', 'NEEDS_REVIEW'] } }, select: { tutorProfileId: true } });
    if (live.length === 0) return;
    const profiles = await tx.tutorProfile.findMany({ where: { id: { in: live.map((l) => l.tutorProfileId) } }, select: { employeeId: true } });
    const employees = await tx.employee.findMany({ where: { id: { in: profiles.map((p) => p.employeeId) } }, select: { userId: true } });
    const message = {
      PAUSE: `Classes for ${name} are paused from now. You will be told when they start again.`,
      STOP: `Classes for ${name} have stopped. Please still send the updates for classes you already taught.`,
      RESTART: `Classes for ${name} have started again. Check your timetable.`,
    }[action];
    for (const userId of new Set(employees.map((e) => e.userId))) {
      if (!userId || userId === actorUserId) continue;
      await tx.notification.create({
        data: { recipientUserId: userId, type: `TUTOR_STUDENT_${action}`, entityType: 'MentoringActivation', entityId: activationId, action: '/tutor-portal', message, dedupeKey: `tutor-student-${action}:${recordId}:${userId}` },
      });
    }
  }
}
