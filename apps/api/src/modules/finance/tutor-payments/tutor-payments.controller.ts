import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, RequestUser } from '../../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../../common/rbac/require-permissions.decorator';

import { AdjustStatementDto, ListStatementsQuery, PreparePreviewDto, PrepareTutorPaymentsDto, StatementNoteDto, StatementScopeQuery } from './dto/tutor-payments.dto';
import { TutorPaymentsService } from './tutor-payments.service';

@ApiTags('finance-tutor-payments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('finance/tutor-payments')
export class TutorPaymentsController {
  constructor(private readonly payments: TutorPaymentsService) {}

  @Get('preview')
  @RequirePermissions('finance.tutor-payment.prepare')
  @ApiOperation({ summary: 'What preparing a month would include, without saving anything' })
  preview(@Query() query: PreparePreviewDto) {
    return this.payments.preview(query.period);
  }

  @Post('prepare')
  @RequirePermissions('finance.tutor-payment.prepare')
  @ApiOperation({ summary: 'Build statements from verified classes for a month' })
  prepare(@Body() dto: PrepareTutorPaymentsDto, @CurrentUser() user: RequestUser) {
    return this.payments.prepare(dto, user.id);
  }

  @Get()
  @RequirePermissions('finance.tutor-payment.read')
  list(@Query() query: ListStatementsQuery) {
    return this.payments.list(query);
  }

  @Get('summary')
  @RequirePermissions('finance.tutor-payment.read')
  @ApiOperation({ summary: 'Tutor pay per currency: in review, payable, paid and outstanding' })
  summary(@Query() query: StatementScopeQuery) {
    return this.payments.summary(query);
  }

  @Get('filter-options')
  @RequirePermissions('finance.tutor-payment.read')
  @ApiOperation({ summary: 'Subjects, grades and departments to filter statements by' })
  filterOptions() {
    return this.payments.filterOptions();
  }

  @Get(':id')
  @RequirePermissions('finance.tutor-payment.read')
  detail(@Param('id') id: string) {
    return this.payments.get(id);
  }

  @Post(':id/refresh')
  @RequirePermissions('finance.tutor-payment.prepare')
  @ApiOperation({ summary: 'Re-read the classes after a rate or record was fixed' })
  refresh(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.payments.refresh(id, user.id);
  }

  @Post(':id/adjustment')
  @RequirePermissions('finance.tutor-payment.review')
  adjust(@Param('id') id: string, @Body() dto: AdjustStatementDto, @CurrentUser() user: RequestUser) {
    return this.payments.adjust(id, dto, user.id);
  }

  @Post(':id/return')
  @RequirePermissions('finance.tutor-payment.review')
  returnStatement(@Param('id') id: string, @Body() dto: StatementNoteDto, @CurrentUser() user: RequestUser) {
    return this.payments.returnToPreparer(id, dto.note, user.id);
  }

  @Post(':id/finalize')
  @RequirePermissions('finance.tutor-payment.review')
  @ApiOperation({ summary: 'Finalize (not the person who prepared it): creates a verified expense to pay' })
  finalize(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.payments.finalize(id, user.id);
  }

  @Post(':id/cancel')
  @RequirePermissions('finance.tutor-payment.review')
  cancel(@Param('id') id: string, @Body() dto: StatementNoteDto, @CurrentUser() user: RequestUser) {
    return this.payments.cancel(id, dto.note, user.id);
  }
}
