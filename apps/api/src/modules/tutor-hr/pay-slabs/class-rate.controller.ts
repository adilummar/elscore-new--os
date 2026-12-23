import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, RequestUser } from '../../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../../common/rbac/require-permissions.decorator';

import { RecalculateClassRatesDto } from './class-rate.dto';
import { ClassRateService } from './class-rate.service';
import { PAY_SLAB_ASSIGN, TUTOR_SALARY_VIEW } from './pay-slab.constants';

/** Verified classes with no rate (HR Head and HR Staff only). */
@ApiTags('Tutor HR Pay Slabs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('tutor-hr/class-rates')
export class ClassRateController {
  constructor(private readonly service: ClassRateService) {}

  @Get('missing')
  @RequirePermissions(TUTOR_SALARY_VIEW)
  @ApiOperation({ summary: 'Verified classes that cannot be paid because they have no rate, with the reason' })
  missing() {
    return this.service.list();
  }

  @Post('recalculate')
  @HttpCode(200)
  @RequirePermissions(PAY_SLAB_ASSIGN)
  @ApiOperation({ summary: 'Look the rate up again for classes that have none and are not in a payment' })
  recalculate(@Body() dto: RecalculateClassRatesDto, @CurrentUser() user: RequestUser) {
    return this.service.recalculate(dto.classRecordIds, user.id);
  }
}
