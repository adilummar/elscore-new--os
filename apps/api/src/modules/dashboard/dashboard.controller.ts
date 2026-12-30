import { Controller, Get, Query, UseGuards } from '@nestjs/common';

import { CurrentUser, RequestUser } from '../../common/auth/decorators/current-user.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RbacService } from '../../common/rbac/rbac.service';

import { DashboardService } from './dashboard.service';

@UseGuards(RbacGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly dashboardService: DashboardService,
    private readonly rbacService: RbacService,
  ) {}

  private async hasReadAll(userId: string): Promise<boolean> {
    // userId is the effective user. God View has already swapped it to the target.
    const perms = await this.rbacService.getPermissionsForUser(userId);
    return perms.has('lead.read-all');
  }

  @Get('delayed-leads')
  async getDelayedLeads(@CurrentUser() user: RequestUser) {
    const readAll = await this.hasReadAll(user.id);
    return this.dashboardService.getDelayedLeads(user.id, readAll);
  }

  @Get('kpi')
  async getKpi(@CurrentUser() user: RequestUser, @Query('from') from?: string, @Query('to') to?: string) {
    const readAll = await this.hasReadAll(user.id);
    return this.dashboardService.getKpi(user.id, readAll, { from, to });
  }

  @Get('pipeline')
  async getPipeline(@CurrentUser() user: RequestUser) {
    const readAll = await this.hasReadAll(user.id);
    return this.dashboardService.getPipeline(user.id, readAll);
  }
}
