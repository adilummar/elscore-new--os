import { BadRequestException, Body, Controller, Get, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { CurrentUser, RequestUser } from '../../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../../common/rbac/require-permissions.decorator';

import { renderClassStatementPdf } from './class-statement-pdf.util';
import { ClassStatementService } from './class-statement.service';
import { ClassesWithoutBillService } from './classes-without-bill.service';
import {
  AssignDto,
  AssigneeQueryDto,
  ClassStatementQueryDto,
  CloseUnbilledDto,
  CreateHourExceptionDto,
  CreateUnbilledDto,
  ListReceivablesQueryDto,
  ListStudentAccountsQueryDto,
  NoBillNeededDto,
  RecordContactDto,
} from './dto/receivables.dto';
import { ReceivableKind, ReceivablesService } from './receivables.service';
import { StudentAccountsService } from './student-accounts.service';

function kindOf(value: string): ReceivableKind {
  const kind = value.toUpperCase();
  if (kind !== 'BILLED' && kind !== 'UNBILLED') throw new BadRequestException('Unknown receivable type');
  return kind;
}

/**
 * Receivables list / detail / contact have no single static permission: a person with
 * finance.receivable.read sees everything, one with finance.receivable.work sees their own students and
 * the items assigned to them, and a department head also those of their department. ReceivablesService enforces that and never returns anything outside it.
 */
@ApiTags('finance-receivables')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('finance')
export class ReceivablesController {
  constructor(
    private readonly receivables: ReceivablesService,
    private readonly accounts: StudentAccountsService,
    private readonly withoutBill: ClassesWithoutBillService,
    private readonly statements: ClassStatementService,
  ) {}

  // ── Receivables ─────────────────────────────────────────────────────────────

  @Get('receivables')
  @ApiOperation({ summary: 'Outstanding bills and unbilled amounts, scoped to what you may see' })
  list(@Query() query: ListReceivablesQueryDto, @CurrentUser() user: RequestUser) {
    return this.receivables.list(query, user.id);
  }

  @Get('assignees')
  @RequirePermissions('finance.receivable.assign')
  @ApiOperation({ summary: 'People a receivable can be assigned to' })
  assignees(@Query() query: AssigneeQueryDto) {
    return this.receivables.searchAssignees(query.q ?? '');
  }

  @Get('receivables/students/search')
  @RequirePermissions('finance.receivable.unbilled')
  @ApiOperation({ summary: 'Find a student to record an unbilled amount against' })
  searchStudents(@Query('q') q: string) {
    return this.receivables.searchStudents(q ?? '');
  }

  @Post('receivables/unbilled')
  @RequirePermissions('finance.receivable.unbilled')
  @ApiOperation({ summary: 'Record an amount a student owes that has no bill yet' })
  createUnbilled(@Body() dto: CreateUnbilledDto, @CurrentUser() user: RequestUser) {
    return this.receivables.createUnbilled(dto, user.id);
  }

  @Post('receivables/unbilled/:id/close')
  @RequirePermissions('finance.receivable.unbilled')
  closeUnbilled(@Param('id') id: string, @Body() dto: CloseUnbilledDto, @CurrentUser() user: RequestUser) {
    return this.receivables.closeUnbilled(id, dto, user.id);
  }

  @Get('classes-without-bill')
  @ApiOperation({ summary: 'Students taught without a bill, or for more hours than their bills cover, scoped to what you may see' })
  classesWithoutBill(@CurrentUser() user: RequestUser) {
    return this.withoutBill.list(user.id);
  }

  @Post('classes-without-bill/:studentId/no-bill-needed')
  @RequirePermissions('finance.receivable.unbilled')
  @ApiOperation({ summary: 'Decide that the classes held so far need no bill' })
  noBillNeeded(@Param('studentId') studentId: string, @Body() dto: NoBillNeededDto, @CurrentUser() user: RequestUser) {
    return this.withoutBill.noBillNeeded(studentId, dto.reason, user.id);
  }

  @Get('receivables/:kind/:id')
  detail(@Param('kind') kind: string, @Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.receivables.get(kindOf(kind), id, user.id);
  }

  @Post('receivables/:kind/:id/assign')
  @RequirePermissions('finance.receivable.assign')
  @ApiOperation({ summary: 'Assign a follow-up to an employee and/or a department' })
  assign(@Param('kind') kind: string, @Param('id') id: string, @Body() dto: AssignDto, @CurrentUser() user: RequestUser) {
    return this.receivables.assign(kindOf(kind), id, dto, user.id);
  }

  @Post('receivables/:kind/:id/contact')
  @ApiOperation({ summary: 'Record a follow-up contact (assignee, or anyone who sees all receivables)' })
  contact(@Param('kind') kind: string, @Param('id') id: string, @Body() dto: RecordContactDto, @CurrentUser() user: RequestUser) {
    return this.receivables.recordContact(kindOf(kind), id, dto, user.id);
  }

  // ── Student accounts ────────────────────────────────────────────────────────

  @Get('student-accounts')
  @ApiOperation({ summary: 'Student accounts: every student for Finance and Academics, own students for a Mentor' })
  studentAccounts(@Query() query: ListStudentAccountsQueryDto, @CurrentUser() user: RequestUser) {
    return this.accounts.list(query, user.id);
  }

  @Get('student-accounts/filter-options')
  @ApiOperation({ summary: 'Courses and subjects to filter Student Accounts by' })
  studentAccountFilterOptions(@CurrentUser() user: RequestUser) {
    return this.accounts.filterOptions(user.id);
  }

  @Post('student-accounts/alerts/run')
  @RequirePermissions('finance.hours-alert.run')
  @ApiOperation({ summary: 'Check every billed student for zero, negative and missing-bill hours' })
  runAlerts() {
    return this.accounts.evaluateAll();
  }

  @Get('student-accounts/:studentId')
  @ApiOperation({ summary: 'One student account, if it is in your scope' })
  studentAccount(@Param('studentId') studentId: string, @CurrentUser() user: RequestUser) {
    return this.accounts.get(studentId, user.id);
  }

  @Get('student-accounts/:studentId/class-statement')
  @ApiOperation({ summary: 'How many verified classes a class statement would list (same people as the student payments)' })
  classStatement(@Param('studentId') studentId: string, @Query() query: ClassStatementQueryDto, @CurrentUser() user: RequestUser) {
    return this.statements.summary(studentId, query, user.id);
  }

  @Get('student-accounts/:studentId/class-statement/pdf')
  @ApiOperation({ summary: 'The classes a student took between two dates, as a PDF for the parent' })
  async classStatementPdf(@Param('studentId') studentId: string, @Query() query: ClassStatementQueryDto, @CurrentUser() user: RequestUser, @Res() res: Response) {
    const statement = await this.statements.get(studentId, query, user.id);
    const buffer = await renderClassStatementPdf(statement);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="Classes-${statement.student.businessId}-${statement.to}.pdf"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  @Post('student-accounts/:studentId/exceptions')
  @RequirePermissions('finance.hours-exception.create')
  @ApiOperation({ summary: 'Record excess hours as not chargeable' })
  createException(@Param('studentId') studentId: string, @Body() dto: CreateHourExceptionDto, @CurrentUser() user: RequestUser) {
    return this.accounts.createException(studentId, dto, user.id);
  }
}
