import { Injectable } from '@nestjs/common';
import { FollowUpStatus } from '@prisma/client';
import { Job } from 'bullmq';

import { AuditService } from '../../../common/audit/audit.service';
import { PrismaService, PrismaTxClient } from '../../../common/prisma/prisma.service';
import { BaseJobProcessor } from '../../../common/queue/base-job-processor';
import { formatIndiaTime } from '../../../common/time/business-time';
import { AlertsService, fullName } from '../../notification/alerts.service';

export interface FollowUpOverdueJobData {
  idempotencyKey: string;
  followUpId: string;
}

/** A follow-up found late by more than this is marked overdue without an alert: the daily summary counts it. */
const STALE_MS = 24 * 3_600_000;

/**
 * Transitions a SCHEDULED follow-up to OVERDUE and notifies the current lead owner.
 * Idempotent: skips if already OVERDUE or COMPLETED.
 * Notifies CURRENT lead owner (assignedToUserId), not historical creator.
 */
@Injectable()
export class FollowUpOverdueProcessor extends BaseJobProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly alerts: AlertsService,
  ) {
    super(FollowUpOverdueProcessor.name);
  }

  protected async processJob(job: Job<FollowUpOverdueJobData>): Promise<void> {
    await this.markOverdue(job.data.followUpId);
  }

  async markOverdue(followUpId: string, now: Date = new Date()): Promise<void> {
    const fup = await this.prisma.followUp.findUnique({
      where: { id: followUpId },
      select: { id: true, businessId: true, status: true, leadId: true, scheduledAt: true, lead: { select: { firstName: true, lastName: true, businessId: true, assignedToUserId: true, isArchived: true } } },
    });
    if (!fup) { this.logger.warn('FUP ' + followUpId + ' not found — skip'); return; }
    if (fup.status !== FollowUpStatus.SCHEDULED) return;
    if (fup.scheduledAt > now) return;

    const moved = await this.prisma.$transaction(async (tx: PrismaTxClient) => {
      // Only if it is still scheduled for the same time: it may have been completed or moved just now.
      const { count } = await tx.followUp.updateMany({ where: { id: followUpId, status: FollowUpStatus.SCHEDULED, scheduledAt: fup.scheduledAt }, data: { status: FollowUpStatus.OVERDUE } });
      if (count === 0) return false;
      await this.audit.recordInTx(tx, { entityType: 'FollowUp', entityId: followUpId, action: 'FOLLOW_UP_OVERDUE', newValue: { businessId: fup.businessId, scheduledAt: fup.scheduledAt.toISOString() } });
      return true;
    });
    if (!moved || fup.lead.isArchived || now.getTime() - fup.scheduledAt.getTime() > STALE_MS) return;

    await this.alerts.safely('follow-up overdue', () => this.alerts.deliver({
      type: 'FOLLOWUP_OVERDUE', entityType: 'FollowUp', entityId: followUpId, action: `/leads/${fup.leadId}`,
      message: `Follow-up overdue: ${fullName(fup.lead) || fup.lead.businessId}, ${formatIndiaTime(fup.scheduledAt)}.`,
      to: [fup.lead.assignedToUserId], key: `followup-overdue:${followUpId}:${fup.scheduledAt.getTime()}`,
    }));
  }
}
