import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, RequestUser } from '../../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../../common/rbac/require-permissions.decorator';

import {
  AddItemDto,
  DecideAdvanceDto,
  DecideItemDto,
  ListAdvancesQueryDto,
  ListEmployeesQueryDto,
  ListPayrollRecordsQueryDto,
  ListRunsQueryDto,
  PayAdvanceDto,
  PreparePayrollDto,
  RequestAdvanceDto,
  RunNoteDto,
  SetRecoveryDto,
  SetSalaryTermsDto,
} from './dto/payroll.dto';
import { PayrollService } from './payroll.service';

@ApiTags('finance-payroll')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('finance/payroll')
export class PayrollController {
  constructor(private readonly payroll: PayrollService) {}

  // ── Salary terms (HR owns, Finance reads) ───────────────────────────────────

  @Get('employees')
  @RequirePermissions('finance.payroll.read')
  @ApiOperation({ summary: 'Active employees with the salary terms that apply now' })
  employees(@Query() query: ListEmployeesQueryDto) {
    return this.payroll.listEmployees(query.search);
  }

  @Post('employees/:employeeId/terms')
  @RequirePermissions('finance.payroll.terms')
  @ApiOperation({ summary: 'Set new salary terms from a month (kept as history)' })
  setTerms(@Param('employeeId') employeeId: string, @Body() dto: SetSalaryTermsDto, @CurrentUser() user: RequestUser) {
    return this.payroll.setTerms(employeeId, dto, user.id);
  }

  // ── Advances ────────────────────────────────────────────────────────────────

  @Get('advances')
  @RequirePermissions('finance.advance.read')
  listAdvances(@Query() query: ListAdvancesQueryDto) {
    return this.payroll.listAdvances(query);
  }

  @Post('advances')
  @RequirePermissions('finance.advance.request')
  requestAdvance(@Body() dto: RequestAdvanceDto, @CurrentUser() user: RequestUser) {
    return this.payroll.requestAdvance(dto, user.id);
  }

  @Post('advances/:id/decision')
  @RequirePermissions('finance.advance.approve')
  @ApiOperation({ summary: 'Approve or reject an advance (not the requester)' })
  decideAdvance(@Param('id') id: string, @Body() dto: DecideAdvanceDto, @CurrentUser() user: RequestUser) {
    return this.payroll.decideAdvance(id, dto.approve, dto.note, user.id);
  }

  @Post('advances/:id/pay')
  @RequirePermissions('finance.advance.pay')
  @ApiOperation({ summary: 'Pay an approved advance from an account' })
  payAdvance(@Param('id') id: string, @Body() dto: PayAdvanceDto, @CurrentUser() user: RequestUser) {
    return this.payroll.payAdvance(id, dto, user.id);
  }

  // ── Runs ────────────────────────────────────────────────────────────────────

  @Get('runs')
  @RequirePermissions('finance.payroll.read')
  listRuns(@Query() query: ListRunsQueryDto) {
    return this.payroll.listRuns(query);
  }

  @Post('runs')
  @RequirePermissions('finance.payroll.prepare')
  @ApiOperation({ summary: 'Prepare a month from each active employee\'s salary terms' })
  prepare(@Body() dto: PreparePayrollDto, @CurrentUser() user: RequestUser) {
    return this.payroll.prepare(dto.period, user.id);
  }

  @Get('runs/:id')
  @RequirePermissions('finance.payroll.read')
  run(@Param('id') id: string) {
    return this.payroll.getRun(id);
  }

  @Post('runs/:id/submit')
  @RequirePermissions('finance.payroll.prepare')
  @ApiOperation({ summary: 'Send a run being prepared (or sent back) to Finance for review' })
  submit(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.payroll.submit(id, user.id);
  }

  @Post('runs/:id/resubmit')
  @RequirePermissions('finance.payroll.prepare')
  resubmit(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.payroll.resubmit(id, user.id);
  }

  @Post('runs/:id/return')
  @RequirePermissions('finance.payroll.finalize')
  returnRun(@Param('id') id: string, @Body() dto: RunNoteDto, @CurrentUser() user: RequestUser) {
    return this.payroll.returnRun(id, dto.note, user.id);
  }

  @Post('runs/:id/finalize')
  @RequirePermissions('finance.payroll.finalize')
  @ApiOperation({ summary: 'Finalize (not the person who prepared it): creates the salary expenses and recovers advances' })
  finalize(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.payroll.finalize(id, user.id);
  }

  @Post('runs/:id/cancel')
  @RequirePermissions('finance.payroll.finalize')
  cancel(@Param('id') id: string, @Body() dto: RunNoteDto, @CurrentUser() user: RequestUser) {
    return this.payroll.cancel(id, dto.note, user.id);
  }

  // ── Entries ─────────────────────────────────────────────────────────────────

  @Post('entries/:entryId/items')
  @RequirePermissions('finance.payroll.prepare')
  @ApiOperation({ summary: 'Add a one-off addition (incentive, overtime) or deduction with its reason' })
  addItem(@Param('entryId') entryId: string, @Body() dto: AddItemDto, @CurrentUser() user: RequestUser) {
    return this.payroll.addItem(entryId, dto, user.id);
  }

  @Get('approvals')
  @RequirePermissions('finance.payroll.variable.approve')
  @ApiOperation({ summary: "Variable pay waiting for your approval as the employee's Department Head" })
  approvals(@CurrentUser() user: RequestUser) {
    return this.payroll.pendingApprovals(user.id);
  }

  @Post('items/:itemId/decide')
  @RequirePermissions('finance.payroll.variable.approve')
  @ApiOperation({ summary: 'Approve variable pay, or turn it down with a reason (takes it off the pay)' })
  decideItem(@Param('itemId') itemId: string, @Body() dto: DecideItemDto, @CurrentUser() user: RequestUser) {
    return this.payroll.decideItem(itemId, dto.approve, dto.reason, user.id);
  }

  @Post('items/:itemId/remove')
  @RequirePermissions('finance.payroll.prepare')
  removeItem(@Param('itemId') itemId: string, @CurrentUser() user: RequestUser) {
    return this.payroll.removeItem(itemId, user.id);
  }

  @Post('entries/:entryId/recovery')
  @RequirePermissions('finance.payroll.prepare')
  @ApiOperation({ summary: 'Set how much advance is taken back this month' })
  setRecovery(@Param('entryId') entryId: string, @Body() dto: SetRecoveryDto, @CurrentUser() user: RequestUser) {
    return this.payroll.setRecovery(entryId, dto.amount, user.id);
  }

  @Get('records')
  @RequirePermissions('finance.payroll.read')
  @ApiOperation({ summary: 'Employee pay records (one per employee per month) with filters and totals' })
  records(@Query() query: ListPayrollRecordsQueryDto) {
    return this.payroll.listRecords(query);
  }

  @Get('records/filter-options')
  @RequirePermissions('finance.payroll.read')
  recordFilterOptions() {
    return this.payroll.recordFilterOptions();
  }

  @Get('employees/:employeeId/history')
  @RequirePermissions('finance.payroll.read')
  @ApiOperation({ summary: 'Salary terms, payroll months, payments and advances for one employee' })
  employeeHistory(@Param('employeeId') employeeId: string) {
    return this.payroll.employeeHistory(employeeId);
  }

  @Get('payslips/:entryId')
  @RequirePermissions('finance.payroll.read')
  payslip(@Param('entryId') entryId: string) {
    return this.payroll.payslip(entryId);
  }
}
