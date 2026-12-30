import { Injectable } from '@nestjs/common';
import { FollowUpStatus } from '@prisma/client';
import { Job } from 'bullmq';

import { PrismaService } from '../../../common/prisma/prisma.service';
import { BaseJobProcessor } from '../../../common/queue/base-job-processor';
import { formatIndiaTime } from '../../../common/time/business-time';
import { AlertsService, fullName } from '../../notification/alerts.service';

export interface FollowUpReminderJobData {
  idempotencyKey: string;
  followUpId: string;
}

/**
 * Sends a 10-minute reminder notification for a scheduled follow-up.
 * Notifies CURRENT lead owner (assignedToUserId), not historical creator.
 * Idempotent: skips a follow-up that is done, already past, or moved to a later time.
 */
@Injectable()
export class FollowUpReminderProcessor extends BaseJobProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly alerts: AlertsService,
  ) {
    super(FollowUpReminderProcessor.name);
  }

  protected async processJob(job: Job<FollowUpReminderJobData>): Promise<void> {
    await this.remind(job.data.followUpId);
  }

  async remind(followUpId: string, now: Date = new Date()): Promise<void> {
    const fup = await this.prisma.followUp.findUnique({
      where: { id: followUpId },
      select: { id: true, status: true, leadId: true, scheduledAt: true, lead: { select: { firstName: true, lastName: true, businessId: true, assignedToUserId: true, isArchived: true } } },
    });
    if (!fup || fup.status !== FollowUpStatus.SCHEDULED || fup.lead.isArchived) return;
    const minutes = (fup.scheduledAt.getTime() - now.getTime()) / 60_000;
    if (minutes <= 0 || minutes > 11) return;

    await this.alerts.deliver({
      type: 'FOLLOWUP_REMINDER', entityType: 'FollowUp', entityId: fup.id, action: `/leads/${fup.leadId}`,
      message: `Follow-up soon: ${fullName(fup.lead) || fup.lead.businessId}, ${formatIndiaTime(fup.scheduledAt)}.`,
      to: [fup.lead.assignedToUserId], key: `followup-reminder:${fup.id}:${fup.scheduledAt.getTime()}`,
    });
  }
}
