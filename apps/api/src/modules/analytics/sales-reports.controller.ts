import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, RequestUser } from '../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../common/rbac/require-permissions.decorator';

import { SalesOverviewService } from './sales-overview.service';
import { SalesTodayService } from './sales-today.service';
import { SalesWorkService } from './sales-work.service';

@ApiTags('Sales Reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@RequirePermissions('target.read.team')
@Controller('analytics/sales-reports')
export class SalesReportsController {
  constructor(
    private readonly overview: SalesOverviewService,
    private readonly today: SalesTodayService,
    private readonly work: SalesWorkService,
  ) {}

  @Get('today')
  @ApiOperation({ summary: 'Sales today (India day): figures and the team' })
  async getToday() {
    return { data: await this.today.getToday(), timestamp: new Date().toISOString() };
  }

  @Get('today/work')
  @ApiOperation({ summary: 'All Sales work of today (India day): planned, late and done' })
  async getWork() {
    return { data: await this.work.getWork(), timestamp: new Date().toISOString() };
  }

  @Get('today/my-work')
  @RequirePermissions('lead.read', 'target.read.own')
  @ApiOperation({ summary: 'The Sales work of today on the user\'s own leads' })
  async getMyWork(@CurrentUser() user: RequestUser) {
    return { data: await this.work.getWork(user.id), timestamp: new Date().toISOString() };
  }

  @Get('overview')
  @ApiOperation({ summary: 'One month of Sales: figures, team, sources, lost leads and what needs attention' })
  async getOverview(@Query('month') month?: string, @Query('person') person?: string) {
    const data = await this.overview.getOverview({ month, person });
    return { data, timestamp: new Date().toISOString() };
  }
}
