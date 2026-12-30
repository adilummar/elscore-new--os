import { Global, Module } from '@nestjs/common';

import { AlertsService } from './alerts.service';
import { DemoAlertsService } from './demo-alerts.service';
import { LateWorkService } from './late-work.service';
import { NotificationController } from './notification.controller';
import { NotificationService } from './notification.service';
import { NotificationsWorker } from './notifications.worker';

/** Global, so any module can send an alert. */
@Global()
@Module({
  controllers: [NotificationController],
  providers: [NotificationService, AlertsService, DemoAlertsService, LateWorkService, NotificationsWorker],
  exports: [NotificationService, AlertsService, LateWorkService],
})
export class NotificationModule {}
