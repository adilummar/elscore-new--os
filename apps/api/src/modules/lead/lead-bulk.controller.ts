import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';

import { CurrentUser, RequestUser } from '../../common/auth/decorators/current-user.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../common/rbac/require-permissions.decorator';

import { BulkAssignDto, ImportCheckDto, ImportLeadsDto } from './dto/lead-bulk.dto';
import { LeadBulkService } from './lead-bulk.service';

/** Many leads at once. For the people who may reassign a lead: the Sales Head and the CEO. */
@UseGuards(RbacGuard)
@Controller('leads')
export class LeadBulkController {
  constructor(private readonly bulk: LeadBulkService) {}

  @Post('bulk-assign')
  @HttpCode(200)
  @RequirePermissions('lead.reassign')
  assign(@Body() dto: BulkAssignDto, @CurrentUser() user: RequestUser) {
    return this.bulk.assign(dto, user.id);
  }

  /** Which of these numbers already belong to a lead. Changes nothing. */
  @Post('import-check')
  @HttpCode(200)
  @RequirePermissions('lead.create', 'lead.reassign')
  check(@Body() dto: ImportCheckDto) {
    return this.bulk.findExisting(dto.phones);
  }

  @Post('import')
  @HttpCode(200)
  @RequirePermissions('lead.create', 'lead.reassign')
  import(@Body() dto: ImportLeadsDto, @CurrentUser() user: RequestUser) {
    return this.bulk.import(dto, user.id);
  }
}
