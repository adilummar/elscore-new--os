import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, RequestUser } from '../../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../../common/rbac/require-permissions.decorator';

import { DecideRefundDto, ListRefundsQueryDto, RequestRefundDto } from './dto/refunds.dto';
import { RefundsService } from './refunds.service';

@ApiTags('finance-refunds')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('finance/refunds')
export class RefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @Get()
  @RequirePermissions('finance.refund.read')
  @ApiOperation({ summary: 'Refund requests, newest first' })
  list(@Query() query: ListRefundsQueryDto) {
    return this.refunds.list(query);
  }

  @Get(':id')
  @RequirePermissions('finance.refund.read')
  get(@Param('id') id: string) {
    return this.refunds.get(id);
  }

  @Post()
  @RequirePermissions('finance.refund.request')
  @ApiOperation({ summary: 'Ask for part or all of a verified collection to be given back' })
  request(@Body() dto: RequestRefundDto, @CurrentUser() user: RequestUser) {
    return this.refunds.request(dto, user.id);
  }

  @Post(':id/decision')
  @RequirePermissions('finance.refund.decide')
  @ApiOperation({ summary: 'Approve (creates the expense to pay) or reject; not the requester' })
  decide(@Param('id') id: string, @Body() dto: DecideRefundDto, @CurrentUser() user: RequestUser) {
    return this.refunds.decide(id, dto, user.id);
  }

  @Post(':id/cancel')
  @RequirePermissions('finance.refund.request')
  @ApiOperation({ summary: 'Withdraw your own undecided request' })
  cancel(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.refunds.cancel(id, user.id);
  }
}
