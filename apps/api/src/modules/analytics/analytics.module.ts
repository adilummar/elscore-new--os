import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { SalesReportsController } from './sales-reports.controller';
import { AnalyticsService } from './analytics.service';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { SalesTargetModule } from '../sales-target/sales-target.module';
import { SalesOverviewService } from './sales-overview.service';
import { SalesTodayService } from './sales-today.service';
import { SalesWorkService } from './sales-work.service';

@Module({
  imports: [PrismaModule, SalesTargetModule],
  controllers: [AnalyticsController, SalesReportsController],
  providers: [AnalyticsService, SalesOverviewService, SalesTodayService, SalesWorkService],
  exports: [AnalyticsService, SalesOverviewService],
})
export class AnalyticsModule {}
