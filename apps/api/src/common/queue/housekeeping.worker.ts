import { Processor } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { Job } from 'bullmq';

import { AttendanceAutoCheckoutProcessor } from '../../modules/attendance/attendance-auto-checkout.processor';
import { RoundRobinResetProcessor } from '../../modules/round-robin/round-robin.processor';

import { BaseJobProcessor } from './base-job-processor';
import { TokenCleanupProcessor } from './processors/token-cleanup.processor';
import { JOBS, QUEUES } from './queue.constants';

/**
 * The only reader of the housekeeping queue. A queue has one @Processor: with several, each job goes to any one of them,
 * and a job that reaches the wrong one is marked done without being run.
 */
@Processor(QUEUES.HOUSEKEEPING)
@Injectable()
export class HousekeepingWorker extends BaseJobProcessor {
  constructor(
    private readonly tokens: TokenCleanupProcessor,
    private readonly roundRobin: RoundRobinResetProcessor,
    private readonly autoCheckout: AttendanceAutoCheckoutProcessor,
  ) {
    super(HousekeepingWorker.name);
  }

  protected async processJob(job: Job): Promise<void> {
    switch (job.name) {
      case JOBS.TOKEN_CLEANUP:
        return this.tokens.process(job);
      case JOBS.ROUND_ROBIN_DAILY_RESET:
      case JOBS.ROUND_ROBIN_HISTORY_CLEANUP:
        return this.roundRobin.process(job);
      case JOBS.ATTENDANCE_AUTO_CHECKOUT:
        return this.autoCheckout.process(job);
      default:
        this.logger.warn(`Unknown housekeeping job: ${job.name}`);
    }
  }
}
