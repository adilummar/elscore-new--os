import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { ALERT_JOB_OPTIONS, QUEUES } from '../../common/queue/queue.constants';
import { FinanceModule } from '../finance/finance.module';

import { DemoBackfillService } from './backfill/demo-backfill.service';
import { DemoController } from './demo.controller';
import { DemoMeetingLinkController } from './demo-meeting-link.controller';
import { DemoMeetingLinkService } from './demo-meeting-link.service';
import { DemoMultiSessionService } from './demo-multisession.service';
import { DemoService } from './demo.service';

@Module({
  imports: [
    FinanceModule,
    BullModule.registerQueue({
      name: QUEUES.NOTIFICATIONS,
      defaultJobOptions: ALERT_JOB_OPTIONS,
    }),
  ],
  controllers: [DemoController, DemoMeetingLinkController],
  providers: [DemoService, DemoMultiSessionService, DemoBackfillService, DemoMeetingLinkService],
  exports: [DemoService, DemoMultiSessionService, DemoBackfillService],
})
export class DemoModule {}

