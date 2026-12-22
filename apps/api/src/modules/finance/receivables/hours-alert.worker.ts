import { InjectQueue, Processor } from '@nestjs/bullmq';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, Queue } from 'bullmq';

import { BaseJobProcessor } from '../../../common/queue/base-job-processor';
import { JOBS, QUEUES } from '../../../common/queue/queue.constants';
import { PaymentAlertsProcessor } from '../income/payment-alerts.processor';

import { HoursAlertProcessor } from './hours-alert.processor';

/**
 * Finance has its own queue on the staging line, so the nightly hours check never competes with the
 * housekeeping workers for jobs. The check itself is idempotent (alerts are de-duplicated).
 */
@Processor(QUEUES.FINANCE)
@Injectable()
export class FinanceHoursAlertWorker extends BaseJobProcessor {
  constructor(
    private readonly hours: HoursAlertProcessor,
    private readonly payments: PaymentAlertsProcessor,
  ) {
    super(FinanceHoursAlertWorker.name);
  }

  protected async processJob(job: Job): Promise<void> {
    // Each processor ignores jobs that are not its own.
    await this.hours.process(job);
    await this.payments.process(job);
  }
}

/** Registers the 06:00 (business time) check at startup. The fixed key means a restart never adds a second schedule. */
@Injectable()
export class FinanceHoursAlertScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(FinanceHoursAlertScheduler.name);

  constructor(
    @InjectQueue(QUEUES.FINANCE) private readonly queue: Queue,
    private readonly config: ConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const tz = this.config.get<string>('crm.businessTimezone') ?? 'Asia/Dubai';
    try {
      await this.queue.upsertJobScheduler(
        'finance-hours-alerts',
        { pattern: '0 6 * * *', tz },
        { name: JOBS.FINANCE_HOURS_ALERTS, data: { idempotencyKey: 'finance-hours-alerts' }, opts: { attempts: 3, backoff: { type: 'fixed', delay: 60_000 } } },
      );
      this.logger.log(`Finance hours alerts scheduled daily at 06:00 ${tz}.`);
    } catch (err) {
      this.logger.error(`Could not schedule the Finance hours alerts: ${err instanceof Error ? err.message : String(err)}`);
    }
    try {
      await this.queue.upsertJobScheduler(
        'finance-payment-alerts',
        { pattern: '15 * * * *', tz },
        { name: JOBS.FINANCE_PAYMENT_ALERTS, data: { idempotencyKey: 'finance-payment-alerts' }, opts: { attempts: 3, backoff: { type: 'fixed', delay: 60_000 } } },
      );
      this.logger.log('Finance payment reminders scheduled hourly.');
    } catch (err) {
      this.logger.error(`Could not schedule the Finance payment reminders: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
