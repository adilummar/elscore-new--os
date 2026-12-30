import { InjectQueue, Processor } from '@nestjs/bullmq';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Job, Queue } from 'bullmq';

import { PrismaService } from '../../common/prisma/prisma.service';
import { BaseJobProcessor } from '../../common/queue/base-job-processor';
import { JOBS, QUEUES } from '../../common/queue/queue.constants';
import { INDIA_TIMEZONE } from '../../common/time/business-time';
import { LateWorkService } from '../notification/late-work.service';

import { FollowUpOverdueProcessor } from './processors/follow-up-overdue.processor';
import { FollowUpReminderProcessor } from './processors/follow-up-reminder.processor';

const MINUTE = 60_000;

/** The only reader of the deadline queue: with two, a job that reached the wrong one was marked done without being run. */
@Processor(QUEUES.DEADLINE_MONITOR)
@Injectable()
export class DeadlineWorker extends BaseJobProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reminder: FollowUpReminderProcessor,
    private readonly overdue: FollowUpOverdueProcessor,
    private readonly lateWork: LateWorkService,
  ) {
    super(DeadlineWorker.name);
  }

  protected async processJob(job: Job): Promise<void> {
    switch (job.name) {
      case JOBS.FOLLOWUP_REMINDER:
        return this.reminder.process(job);
      case JOBS.FOLLOWUP_OVERDUE:
        return this.overdue.process(job);
      case JOBS.LATE_WORK_SCAN:
        await this.missedFollowUps();
        return this.lateWork.run();
      case JOBS.SALES_DAILY_SUMMARY:
        return this.lateWork.salesHeadSummary();
      default:
        this.logger.warn(`Unknown deadline job: ${job.name}`);
    }
  }

  /** Follow-ups whose own job was lost. Two minutes late, so it never races the job itself. */
  async missedFollowUps(now: Date = new Date()): Promise<void> {
    const rows = await this.prisma.followUp.findMany({ where: { status: 'SCHEDULED', scheduledAt: { lt: new Date(now.getTime() - 2 * MINUTE) } }, select: { id: true } });
    for (const r of rows) {
      try {
        await this.overdue.markOverdue(r.id, now);
      } catch (err) {
        this.logger.error(`Follow-up ${r.id} was not marked overdue: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
}

/** Registers the repeating checks at startup. The fixed keys mean a restart never adds a second schedule. */
@Injectable()
export class DeadlineScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(DeadlineScheduler.name);

  constructor(@InjectQueue(QUEUES.DEADLINE_MONITOR) private readonly queue: Queue) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.queue.upsertJobScheduler('late-work-scan', { pattern: '*/5 * * * *' }, { name: JOBS.LATE_WORK_SCAN, data: { idempotencyKey: 'late-work-scan' }, opts: { attempts: 1, removeOnComplete: { count: 20 }, removeOnFail: { count: 100 } } });
      await this.queue.upsertJobScheduler('sales-daily-summary', { pattern: '0 9 * * *', tz: INDIA_TIMEZONE }, { name: JOBS.SALES_DAILY_SUMMARY, data: { idempotencyKey: 'sales-daily-summary' }, opts: { attempts: 3, backoff: { type: 'fixed', delay: MINUTE } } });
      this.logger.log('Late work check every 5 minutes, Sales summary daily at 09:00 India time.');
    } catch (err) {
      this.logger.error(`Could not schedule the late work checks: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
