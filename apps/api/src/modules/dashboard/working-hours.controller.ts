import { Body, Controller, Get, Put } from '@nestjs/common';

import { CurrentUser, RequestUser } from '../../common/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/rbac/require-permissions.decorator';

import { WorkingHoursDto } from './dto/working-hours.dto';
import { WorkingHoursService } from './working-hours.service';

/** Held by the CEO and the HR Manager. */
@Controller('working-hours')
@RequirePermissions('attendance.settings.manage')
export class WorkingHoursController {
  constructor(private readonly hours: WorkingHoursService) {}

  @Get()
  get() {
    return this.hours.get();
  }

  @Put()
  save(@Body() dto: WorkingHoursDto, @CurrentUser() user: RequestUser) {
    return this.hours.save(dto, user.id);
  }
}
