import { Injectable, Logger } from '@nestjs/common';
import { Job } from 'bullmq';

import { JOBS } from '../../../common/queue/queue.constants';

import { PaymentAlertsService } from './payment-alerts.service';

/** Hourly: reminds people about payments that stopped moving, and enrols paid students who can be enrolled now. */
@Injectable()
export class PaymentAlertsProcessor {
  private readonly logger = new Logger(PaymentAlertsProcessor.name);

  constructor(private readonly alerts: PaymentAlertsService) {}

  async process(job: Job): Promise<void> {
    if (job.name !== JOBS.FINANCE_PAYMENT_ALERTS) return;
    const { sent, enrolled } = await this.alerts.runTimed();
    this.logger.log(`Payment reminders sent ${sent}, enrolled ${enrolled} student(s)`);
  }
}
