import { ConflictException } from '@nestjs/common';
import { HoursPeriod } from '@prisma/client';

import { AuditService } from '../../common/audit/audit.service';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';

import { roundHours, wouldExceed } from './mentor-capacity';
import { MentoringCapacityService } from './mentoring-capacity.service';
import { MentoringHistoryService } from './mentoring-history.service';
import { reconcileSectionVerifications } from './section-verification';
import { agreedHours, agreedHoursProblem, isScheduleValue } from './subject-schedule';

/** One subject whose agreed hours a quotation changes. Hours are the four-week amount, in the period they were agreed. */
export interface HoursChange {
  subjectId: string;
  subjectName: string;
  from: number | null;
  fromPeriod: HoursPeriod;
  to: number;
  period: HoursPeriod;
}

/**
 * After handover the Mentor quotes when the price or the hours change (owner decision 2026-12-15), so their quotation may change the
 * agreed hours. The same limits apply as anywhere else in Mentoring: added hours must fit the Mentor's monthly limit.
 * Hours below the classes in the timetable are allowed (owner decision 2027-01-01): the parent may pay for less, and the paid hours
 * balance stops the classes. Those subjects are returned so the Mentor is warned. Checked for the preview too.
 */
export async function assertMentorHoursFit(client: PrismaTxClient | PrismaService, studentId: string, changes: HoursChange[]) {
  const activation = await client.mentoringActivation.findFirst({
    where: { studentId, status: { not: 'CANCELLED' } },
    select: { id: true, handoverId: true, currentMentorUserId: true },
  });
  if (!activation) throw new ConflictException('This student has no Mentoring record, so the hours cannot be changed here.');

  const overTimetable: string[] = [];
  const lowered = changes.filter((c) => c.from !== null && c.to < c.from);
  if (lowered.length > 0 && activation.handoverId) {
    const row = await client.enrollmentHandoverField.findUnique({ where: { handoverId_fieldKey: { handoverId: activation.handoverId, fieldKey: 'timetable.schedule' } } });
    const scheduled = row && isScheduleValue(row.value) ? row.value.subjects : [];
    for (const c of lowered) {
      const subject = scheduled.find((s) => s.subjectId === c.subjectId);
      if (subject && agreedHoursProblem(subject, agreedHours([{ monthlyHours: c.to, hoursPeriod: c.period }]))) {
        overTimetable.push(c.subjectName);
      }
    }
  }

  const added = roundHours(changes.reduce((sum, c) => sum + c.to - (c.from ?? 0), 0));
  if (added > 0 && activation.currentMentorUserId) {
    const cap = await new MentoringCapacityService(client as PrismaService).capacityOf(client, activation.currentMentorUserId);
    if (wouldExceed(cap.limitHours, cap.allocatedHours, added)) {
      throw new ConflictException(`These hours would put the Mentor over their monthly limit (${cap.allocatedHours} of ${cap.limitHours} hours used, ${added} more needed). Ask the Mentoring Head to raise the limit.`);
    }
  }
  return { activation, overTimetable };
}

/** Saves the hours a Mentor's quotation changes as the student's agreed hours, with a history entry for each subject. */
export async function saveMentorHours(tx: PrismaTxClient, audit: AuditService, studentId: string, changes: HoursChange[], userId: string) {
  const { activation } = await assertMentorHoursFit(tx, studentId, changes);
  const history = new MentoringHistoryService(audit);
  for (const c of changes) {
    await tx.requirement.updateMany({ where: { studentId, subjectId: c.subjectId, removedAt: null }, data: { monthlyHours: c.to, hoursPeriod: c.period } });
    await history.record(tx, {
      activationId: activation.id, type: 'MENTORING_SUBJECT_HOURS_CHANGED', actorUserId: userId,
      payload: { subjectId: c.subjectId, subjectName: c.subjectName, from: c.from, fromPeriod: c.fromPeriod, to: c.to, period: c.period, source: 'QUOTATION' },
    });
  }
  await reconcileSectionVerifications(tx, activation.id, userId);
}
