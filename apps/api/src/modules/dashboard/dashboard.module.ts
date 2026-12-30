import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { RbacModule } from '../../common/rbac/rbac.module';
import { AnalyticsModule } from '../analytics/analytics.module';

import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { WorkingHoursController } from './working-hours.controller';
import { WorkingHoursService } from './working-hours.service';

@Module({
  imports: [PrismaModule, RbacModule, AnalyticsModule],
  controllers: [DashboardController, WorkingHoursController],
  providers: [DashboardService, WorkingHoursService],
})
export class DashboardModule {}
