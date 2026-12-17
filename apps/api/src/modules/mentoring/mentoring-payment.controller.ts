import { Body, Controller, Get, Param, Put, UseGuards } from '@nestjs/common';

import { CurrentUser, RequestUser } from '../../common/auth/decorators/current-user.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../common/rbac/require-permissions.decorator';

import { MentoringAccessService } from './mentoring-access.service';
import { MentoringPaymentService } from './mentoring-payment.service';
import { SetPaymentStopDto } from './mentoring.dto';

/**
 * Paid class balances. A Mentor sees their own students, the Mentoring Head and the CEO the department (decided by the access service).
 * Only someone who configures the department can switch the stop on or off.
 */
@UseGuards(RbacGuard)
@Controller('mentoring/payment-balances')
export class MentoringPaymentController {
  constructor(
    private readonly payments: MentoringPaymentService,
    private readonly access: MentoringAccessService,
  ) {}

  @Get()
  async list(@CurrentUser() user: RequestUser) {
    return this.payments.list(await this.access.scopeFor(user.id));
  }

  @Put('stop')
  @RequirePermissions('mentoring.allocation.configure')
  setStop(@Body() dto: SetPaymentStopDto, @CurrentUser() user: RequestUser) {
    return this.payments.setStopEnabled(dto.enabled, user.id);
  }

  @Get(':activationId')
  async one(@Param('activationId') id: string, @CurrentUser() user: RequestUser) {
    return this.payments.balanceFor(id, await this.access.scopeFor(user.id));
  }
}
