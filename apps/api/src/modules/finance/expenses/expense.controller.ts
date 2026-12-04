import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, RequestUser } from '../../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../../common/rbac/require-permissions.decorator';

import {
  CreateExpenseDto,
  ListExpensesQueryDto,
  PayExpenseDto,
  ReasonDto,
  ReviewExpenseDto,
  UpdateExpenseDto,
  VerifyExpenseDto,
} from './dto/expenses.dto';
import { ExpenseService } from './expense.service';

/**
 * Expense create, update, list and get have no single static permission: Finance (finance.expense.create /
 * read) and departments (finance.expense.submit) all use them with different scope. ExpenseService decides
 * what each caller may record and see (departments see only what they submitted).
 */
@ApiTags('finance-expenses')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('finance/expenses')
export class ExpenseController {
  constructor(private readonly expenses: ExpenseService) {}

  @Get('summary')
  @RequirePermissions('finance.expense.read')
  @ApiOperation({ summary: 'What needs verifying, approving and paying, per currency' })
  summary(@CurrentUser() user: RequestUser) {
    return this.expenses.summary(user.id);
  }

  @Get()
  @ApiOperation({ summary: 'Expenses you may see, with calculated payment status' })
  list(@Query() query: ListExpensesQueryDto, @CurrentUser() user: RequestUser) {
    return this.expenses.list(query, user.id);
  }

  @Post()
  @ApiOperation({ summary: 'Record an expense (Finance), or submit one for your department' })
  create(@Body() dto: CreateExpenseDto, @CurrentUser() user: RequestUser) {
    return this.expenses.create(dto, user.id);
  }

  @Get(':id')
  detail(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.expenses.get(id, user.id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Correct an expense that is waiting or was sent back' })
  update(@Param('id') id: string, @Body() dto: UpdateExpenseDto, @CurrentUser() user: RequestUser) {
    return this.expenses.update(id, dto, user.id);
  }

  @Post(':id/verify')
  @RequirePermissions('finance.expense.verify')
  @ApiOperation({ summary: 'Verify an expense (not the person who recorded it)' })
  verify(@Param('id') id: string, @Body() dto: VerifyExpenseDto, @CurrentUser() user: RequestUser) {
    return this.expenses.verify(id, dto.note, user.id);
  }

  @Post(':id/return')
  @RequirePermissions('finance.expense.verify')
  returnExpense(@Param('id') id: string, @Body() dto: ReviewExpenseDto, @CurrentUser() user: RequestUser) {
    return this.expenses.returnToSubmitter(id, dto.note, user.id);
  }

  @Post(':id/reject')
  @RequirePermissions('finance.expense.verify')
  reject(@Param('id') id: string, @Body() dto: ReviewExpenseDto, @CurrentUser() user: RequestUser) {
    return this.expenses.reject(id, dto.note, user.id);
  }

  @Post(':id/approve')
  @RequirePermissions('finance.expense.approve')
  @ApiOperation({ summary: 'Approve an expense over the approval limit' })
  approve(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.expenses.approve(id, user.id);
  }

  @Post(':id/cancel')
  @RequirePermissions('finance.expense.cancel')
  cancel(@Param('id') id: string, @Body() dto: ReasonDto, @CurrentUser() user: RequestUser) {
    return this.expenses.cancel(id, dto.reason, user.id);
  }

  @Post(':id/payments')
  @RequirePermissions('finance.expense.pay')
  @ApiOperation({ summary: 'Pay all or part of a verified expense from an account' })
  pay(@Param('id') id: string, @Body() dto: PayExpenseDto, @CurrentUser() user: RequestUser) {
    return this.expenses.pay(id, dto, user.id);
  }

  @Post('payments/:paymentId/reverse')
  @RequirePermissions('finance.expense.reverse-payment')
  reversePayment(@Param('paymentId') paymentId: string, @Body() dto: ReasonDto, @CurrentUser() user: RequestUser) {
    return this.expenses.reversePayment(paymentId, dto.reason, user.id);
  }
}
