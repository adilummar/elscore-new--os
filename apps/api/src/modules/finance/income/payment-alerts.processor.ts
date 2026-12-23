import { Injectable, Logger } from '@nestjs/common';
import { Job } from 'bullmq';

import { JOBS } from '../../../common/queue/queue.constants';
import { ClassesWithoutBillService } from '../receivables/classes-without-bill.service';

import { PaymentAlertsService } from './payment-alerts.service';

/** Hourly: reminds people about payments that stopped moving, enrols paid students who can be enrolled now, and reports classes without a bill. */
@Injectable()
export class PaymentAlertsProcessor {
  private readonly logger = new Logger(PaymentAlertsProcessor.name);

  constructor(
    private readonly alerts: PaymentAlertsService,
    private readonly withoutBill: ClassesWithoutBillService,
  ) {}

  async process(job: Job): Promise<void> {
    if (job.name !== JOBS.FINANCE_PAYMENT_ALERTS) return;
    const { sent, enrolled } = await this.alerts.runTimed();
    this.logger.log(`Payment reminders sent ${sent}, enrolled ${enrolled} student(s)`);
    const missing = await this.withoutBill.alertAll();
    if (missing.sent) this.logger.log(`Told ${missing.sent} people about classes without a bill`);
  }
}
