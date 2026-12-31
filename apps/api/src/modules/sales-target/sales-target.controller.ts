import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  ForbiddenException,
  Delete,
} from '@nestjs/common';
import { SalesTargetService } from './sales-target.service';
import { SetSalesTargetDto } from './dto/set-target.dto';
import { RequirePermissions } from '../../common/rbac/require-permissions.decorator';
import { CurrentUser, RequestUser } from '../../common/auth/decorators/current-user.decorator';
import { businessMonthNow, INDIA_TIMEZONE } from '../../common/time/business-time';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RbacService } from '../../common/rbac/rbac.service';

/** The month it is now in India: Sales works on India time. */
const indiaMonth = () => {
  const [year, month] = businessMonthNow(new Date(), INDIA_TIMEZONE).split('-').map(Number) as [number, number];
  return { year, month };
};

@UseGuards(RbacGuard)
@Controller('sales-targets')
export class SalesTargetController {
  constructor(
    private readonly service: SalesTargetService,
    private readonly rbacService: RbacService,
  ) {}

  /**
   * GET /sales-targets/my-progress
   * Counsellor reads own target + progress for a given month.
   * Requires: target.read.own
   */
  @Get('my-progress')
  @RequirePermissions('target.read.own')
  async getMyProgress(
    @CurrentUser() user: RequestUser,
    @Query('month') month: string,
    @Query('year') year: string,
  ) {
    const m = month ? parseInt(month) : indiaMonth().month;
    const y = year ? parseInt(year) : indiaMonth().year;
    return this.service.getProgress(user.id, m, y);
  }

  /**
   * GET /sales-targets/all
   * Sales Head / CEO reads all counsellors' targets + progress for a month.
   * Requires: target.read.team
   */
  @Get('all')
  @RequirePermissions('target.read.team')
  async getAllTargets(
    @Query('month') month: string,
    @Query('year') year: string,
  ) {
    const m = month ? parseInt(month) : indiaMonth().month;
    const y = year ? parseInt(year) : indiaMonth().year;
    const targets = await this.service.getAllTargets(y, m);

    // Enrich each target with live progress calculation
    const enriched = await Promise.all(
      targets.map(async (t) => {
        const progress = await this.service.getProgress(t.userId, m, y);
        return {
          ...t,
          actual: progress.actual,
          inr: progress.inr,
          progressRatio: progress.progress,
          required: progress.required,
          numeratorCount: progress.numeratorCount,
          denominatorCount: progress.denominatorCount,
        };
      }),
    );
    return enriched;
  }

  /**
   * GET /sales-targets/counsellor/:userId
   * Sales Head / CEO reads a specific counsellor's full year of targets.
   * Requires: target.read.team
   */
  @Get('counsellor/:userId')
  @RequirePermissions('target.read.team')
  async getCounsellorTargets(
    @Param('userId') targetUserId: string,
    @Query('year') year: string,
  ) {
    const y = year ? parseInt(year) : indiaMonth().year;
    return this.service.getTargetsForUser(targetUserId, y);
  }

  /**
   * POST /sales-targets
   * Sales Head creates or updates a counsellor's monthly target.
   * Requires: target.manage
   *
   * If a target already exists for that counsellor/month, the previous config
   * is preserved in SalesTargetHistory before being updated.
   */
  @Post()
  @RequirePermissions('target.manage')
  async setTarget(
    @Body() dto: SetSalesTargetDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.setTarget(dto, user.id);
  }

  @Post('team')
  @RequirePermissions('target.manage')
  async setTeamTarget(
    @Body() dto: any,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.setTeamTarget(dto, user.id);
  }

  @Post('team-bundle')
  @RequirePermissions('target.manage')
  async setTeamBundle(
    @Body() dto: any,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.setTeamBundle(dto, user.id);
  }

  @Get('team/:departmentId')
  @RequirePermissions('target.read.team')
  async getTeamTarget(
    @Param('departmentId') departmentId: string,
    @Query('month') month?: string,
    @Query('year') year?: string,
  ) {
    const m = month ? parseInt(month) : indiaMonth().month;
    const y = year ? parseInt(year) : indiaMonth().year;
    return this.service.getTeamTarget(departmentId, y, m);
  }

  @Delete('team/:departmentId/:year/:month')
  @RequirePermissions('target.manage')
  async deleteTeamTarget(
    @Param('departmentId') departmentId: string,
    @Param('year') year: string,
    @Param('month') month: string,
  ) {
    return this.service.deleteTeamTarget(departmentId, parseInt(year), parseInt(month));
  }

  @Delete(':id')
  @RequirePermissions('target.manage')
  async deleteTarget(@Param('id') id: string) {
    return this.service.deleteTarget(id);
  }
}
