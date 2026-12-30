import { Processor } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { Job } from 'bullmq';

import { PrismaService } from '../../common/prisma/prisma.service';
import { BaseJobProcessor } from '../../common/queue/base-job-processor';
import { JOBS, QUEUES } from '../../common/queue/queue.constants';

import { AlertsService, fullName } from './alerts.service';
import { DemoAlertJob, DemoAlertsService } from './demo-alerts.service';

/** An alert older than this is news to nobody. It also keeps the jobs that waited before this worker existed from being sent. */
export const MAX_ALERT_AGE_MS = 6 * 3_600_000;

/** The only reader of the notifications queue. */
@Processor(QUEUES.NOTIFICATIONS)
@Injectable()
export class NotificationsWorker extends BaseJobProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly alerts: AlertsService,
    private readonly demos: DemoAlertsService,
  ) {
    super(NotificationsWorker.name);
  }

  protected async processJob(job: Job): Promise<void> {
    if (Date.now() - job.timestamp > MAX_ALERT_AGE_MS) return;
    if (job.name === JOBS.ALERT_SEND) {
      await this.demos.send(job.data as DemoAlertJob, `job:${job.id}:${job.timestamp}`);
    } else if (job.name === JOBS.FOLLOWUP_CHECKOUT_NOTIFY) {
      await this.checkedOut(job.data);
    } else {
      this.logger.warn(`No alert for job ${job.name}`);
    }
  }

  private async checkedOut(d: { idempotencyKey: string; employeeUserId: string; salesHeadUserId: string; incompleteFupCount: number }) {
    const user = await this.prisma.user.findUnique({ where: { id: d.employeeUserId }, select: { email: true, employee: { select: { firstName: true, lastName: true } } } });
    if (!user) return;
    const n = d.incompleteFupCount;
    await this.alerts.deliver({
      type: 'FOLLOWUPS_LEFT_OPEN', entityType: 'User', entityId: d.employeeUserId, action: '/follow-ups',
      message: `${(user.employee && fullName(user.employee)) || user.email} checked out with ${n} follow-up${n === 1 ? '' : 's'} still open today.`,
      to: [d.salesHeadUserId], except: d.employeeUserId, key: d.idempotencyKey,
    });
  }
}
