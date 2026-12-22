import { Body, Controller, Get, Param, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, RequestUser } from '../../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../../common/rbac/require-permissions.decorator';

import { SetTeamPermissionDto, TeamHistoryQueryDto } from './dto/team.dto';
import { FinanceTeamService } from './team.service';

@ApiTags('finance-team')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('finance/team')
export class FinanceTeamController {
  constructor(private readonly team: FinanceTeamService) {}

  @Get()
  @RequirePermissions('finance.team.permissions.manage')
  @ApiOperation({ summary: 'Finance Managers and Executives with what they can do and what the Finance Head changed' })
  list(@CurrentUser() user: RequestUser) {
    return this.team.team(user.id);
  }

  @Get('history')
  @RequirePermissions('finance.team.permissions.manage')
  @ApiOperation({ summary: 'Every change made to the Finance team permissions, newest first' })
  history(@Query() query: TeamHistoryQueryDto) {
    return this.team.history(query);
  }

  @Put(':userId/permissions')
  @RequirePermissions('finance.team.permissions.manage')
  @ApiOperation({ summary: 'Give, take away or put back to the role one Finance permission for one person' })
  set(@Param('userId') userId: string, @Body() dto: SetTeamPermissionDto, @CurrentUser() user: RequestUser) {
    return this.team.setPermission(userId, dto, user.id);
  }
}
