import { Injectable, Logger } from '@nestjs/common';
import { Job } from 'bullmq';

import { JOBS } from '../../../common/queue/queue.constants';

import { StudentAccountsService } from './student-accounts.service';

/**
 * Nightly check of every billed student for zero, negative and missing-bill hours. Alerts are
 * de-duplicated by the service, so running it twice (or after someone pressed "Check all") is harmless.
 */
@Injectable()
export class HoursAlertProcessor {
  private readonly logger = new Logger(HoursAlertProcessor.name);

  constructor(private readonly accounts: StudentAccountsService) {}

  async process(job: Job): Promise<void> {
    if (job.name !== JOBS.FINANCE_HOURS_ALERTS) return;
    const result = await this.accounts.evaluateAll();
    this.logger.log(`Hour alerts checked ${result.checked} student(s), sent ${result.alertsSent}`);
  }
}
