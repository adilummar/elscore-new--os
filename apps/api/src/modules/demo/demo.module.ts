import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { QUEUES } from '../../common/queue/queue.constants';

import { DemoBackfillService } from './backfill/demo-backfill.service';
import { DemoController } from './demo.controller';
import { DemoMeetingLinkController } from './demo-meeting-link.controller';
import { DemoMeetingLinkService } from './demo-meeting-link.service';
import { DemoMultiSessionService } from './demo-multisession.service';
import { DemoService } from './demo.service';

@Module({
  imports: [
    BullModule.registerQueue({
      name: QUEUES.NOTIFICATIONS,
    }),
  ],
  controllers: [DemoController, DemoMeetingLinkController],
  providers: [DemoService, DemoMultiSessionService, DemoBackfillService, DemoMeetingLinkService],
  exports: [DemoService, DemoMultiSessionService, DemoBackfillService],
})
export class DemoModule {}

